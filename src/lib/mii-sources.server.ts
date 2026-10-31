import { miCsv, miNumber, parseMiCash, parseMiPositions, type MiConstituent, type MiDataset, type MiEvent, type MiFinancial, type MiQuote, type MiSource } from './mii-engine';

const NSE = 'https://www.nseindia.com';
const cache = new Map<string, { at: number; text: string }>();
export async function miFetch(url: string, ttl = 300000) {
  const old = cache.get(url); if (old && Date.now() - old.at < ttl) return old.text;
  const res = await fetch(url, { headers: { Accept: 'application/json,text/csv,*/*', 'User-Agent': 'TradeStrike market research/1.0' }, signal: AbortSignal.timeout(18000) });
  if (!res.ok) throw new Error(`Source returned HTTP ${res.status}; no data substituted.`);
  const text = await res.text(); if (text.trim().startsWith('<')) throw new Error('Source returned a page instead of market records.');
  if (text.length > 8000000) throw new Error('Source response exceeds the safe dataset limit.');
  if (cache.size > 80) cache.clear(); cache.set(url, { at: Date.now(), text }); return text;
}
export function miSource(name: string, url: string, frequency: MiSource['frequency'], reason: string | null = null, reportDate: string | null = null): MiSource {
  return { name, url, frequency, fetchedAt: new Date().toISOString(), reportDate, status: reason ? 'Unavailable' : 'Available', reason };
}
export async function miDataset<T>(name: string, url: string, frequency: MiSource['frequency'], parser: (text: string) => T[], ttl?: number): Promise<MiDataset<T>> {
  try { const rows = parser(await miFetch(url, ttl)); if (!rows.length) throw new Error('No usable records returned for this dataset.'); return { rows, source: miSource(name, url, frequency) }; }
  catch (e) { return { rows: [], source: miSource(name, url, frequency, e instanceof Error ? e.message : 'Source unavailable.') }; }
}
export async function miCashData() {
  const out = await miDataset('NSE cash market • provisional • ₹ crore', `${NSE}/api/fiidiiTradeReact`, 'End of day', text => parseMiCash(JSON.parse(text)), 3600000);
  out.source.reportDate = out.rows[0]?.date ?? null; return out;
}
export async function miPositionData(date: string) {
  const compact = date.slice(8, 10) + date.slice(5, 7) + date.slice(0, 4);
  const out = await miDataset('NSE participant open positions • contracts', `https://nsearchives.nseindia.com/content/nsccl/fao_participant_oi_${compact}.csv`, 'End of day', text => parseMiPositions(text, date), 3600000);
  out.source.reportDate = out.rows.length ? date : null; return out;
}
export async function miConstituents() {
  return miDataset<MiConstituent>('NSE official NIFTY 50 constituent list', 'https://nsearchives.nseindia.com/content/indices/ind_nifty50list.csv', 'Disclosure', text => miCsv(text).flatMap(r => r['Symbol'] ? [{ symbol: r['Symbol'], name: r['Company Name'] ?? r['Symbol'], sector: r['Industry'] ?? 'Not supplied', isin: r['ISIN Code'] ?? '' }] : []), 21600000);
}
const recordList = (text: string) => { const raw = JSON.parse(text); return (Array.isArray(raw) ? raw : Array.isArray(raw.data) ? raw.data : []) as Record<string, unknown>[]; };
function quote(r: Record<string, unknown>, kind: 'index' | 'stock'): MiQuote {
  const name = String(r['index'] ?? r['symbol'] ?? ''), meta = r['meta'] as Record<string, unknown> | undefined;
  const at = r['lastUpdateTime'] ?? r['lastUpdatedTime'] ?? null;
  return { symbol: kind === 'index' ? name : String(r['symbol']), name: String(meta?.['companyName'] ?? name), group: kind === 'index' ? 'Indian index' : 'NIFTY 50', price: miNumber(r['last'] ?? r['lastPrice']), previous: miNumber(r['previousClose']), change: miNumber(r['variation'] ?? r['change']), pct: miNumber(r['percentChange'] ?? r['pChange']), open: miNumber(r['open']), high: miNumber(r['high'] ?? r['dayHigh']), low: miNumber(r['low'] ?? r['dayLow']), volume: miNumber(r['totalTradedVolume']), at: at ? String(at) : null, currency: 'INR', status: 'Exchange snapshot — not streaming' };
}
export async function miIndexData() {
  const out = await miDataset('NSE all indices', `${NSE}/api/allIndices`, 'Quote snapshot', text => recordList(text).map(r => quote(r, 'index')).filter(r => r.symbol && r.price !== null), 60000);
  return out;
}
export async function miStockData() {
  return miDataset('NSE NIFTY 50 equity snapshot', `${NSE}/api/equity-stockIndices?index=NIFTY%2050`, 'Quote snapshot', text => recordList(text).filter(r => r['symbol'] !== 'NIFTY 50').map(r => quote(r, 'stock')).filter(r => r.price !== null), 60000);
}
export async function miEvents() {
  return miDataset<MiEvent>('NSE board meeting / event calendar', `${NSE}/api/event-calendar`, 'Disclosure', text => recordList(text).flatMap(r => {
    const symbol = String(r['symbol'] ?? ''), date = String(r['date'] ?? ''); if (!symbol || !date) return [];
    return [{ id: `${symbol}-${date}-${r['purpose']}`, symbol, company: String(r['company'] ?? symbol), date, category: String(r['purpose'] ?? 'Board meeting'), headline: String(r['bm_desc'] ?? r['purpose'] ?? ''), url: `${NSE}/companies-listing/corporate-filings-event-calendar` }];
  }), 3600000);
}
export async function miAnnouncements() {
  return miDataset<MiEvent>('NSE corporate disclosures', `${NSE}/api/corporate-announcements?index=equities`, 'Disclosure', text => recordList(text).flatMap(r => {
    const symbol = String(r['symbol'] ?? ''), date = String(r['an_dt'] ?? r['broadcastDate'] ?? r['date'] ?? ''); if (!symbol || !date) return [];
    const link = String(r['attchmntFile'] ?? '');
    return [{ id: `${symbol}-${date}-${r['seq_id']}`, symbol, company: String(r['sm_name'] ?? r['companyName'] ?? symbol), date, category: String(r['desc'] ?? 'Disclosure'), headline: String(r['attchmntText'] ?? r['desc'] ?? ''), url: link.startsWith('https://') ? link : `${NSE}/companies-listing/corporate-filings-announcements` }];
  }).slice(0, 500), 900000);
}
export async function miResults() {
  return miDataset<MiFinancial>('NSE quarterly financial filings • source units', `${NSE}/api/corporates-financial-results?index=equities&period=Quarterly`, 'Disclosure', text => recordList(text).flatMap(r => {
    const symbol = String(r['symbol'] ?? ''), period = String(r['toDate'] ?? r['periodEnded'] ?? ''); if (!symbol || !period) return [];
    const link = String(r['attachment'] ?? r['xbrl'] ?? '');
    // Listing endpoints often omit figures. Never guess or map total income to revenue.
    return [{ symbol, period, basis: String(r['consolidated'] ?? 'Not supplied'), revenue: miNumber(r['revenue']), profit: miNumber(r['netProfit']), eps: miNumber(r['eps']), audited: String(r['audited'] ?? ''), url: link.startsWith('https://') ? link : `${NSE}/companies-listing/corporate-filings-financial-results` }];
  }).slice(0, 1000), 3600000);
}
export function miUnavailableQuotes(names: { name: string; symbol: string; group: string; currency: string }[], sourceName: string, reason: string): MiDataset<MiQuote> {
  return { source: miSource(sourceName, 'https://www.fyers.in', 'Quote snapshot', reason), rows: names.map(n => ({ ...n, price: null, previous: null, change: null, pct: null, open: null, high: null, low: null, volume: null, at: null, status: reason })) };
}