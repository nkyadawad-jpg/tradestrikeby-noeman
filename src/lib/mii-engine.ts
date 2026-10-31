import { ema, macd, rsiSeries, type Candle } from './indicators';

export type MiSource = { name: string; url: string; fetchedAt: string; reportDate: string | null; frequency: 'Quote snapshot' | 'End of day' | 'Disclosure' | 'Historical'; status: 'Available' | 'Unavailable'; reason: string | null };
export type MiDataset<T> = { rows: T[]; source: MiSource };
export type MiCash = { date: string; participant: 'FII' | 'DII'; purchases: number; sales: number; net: number; provisional: boolean };
export type MiPosition = { date: string; participant: string; instrument: string; long: number; short: number; net: number; ratio: number | null };
export type MiQuote = { symbol: string; name: string; group: string; price: number | null; previous: number | null; change: number | null; pct: number | null; open: number | null; high: number | null; low: number | null; volume: number | null; at: string | null; currency: string; status: string };
export type MiConstituent = { symbol: string; name: string; sector: string; isin: string };
export type MiEvent = { id: string; symbol: string; company: string; date: string; category: string; headline: string; url: string };
export type MiFinancial = { symbol: string; period: string; basis: string; revenue: number | null; profit: number | null; eps: number | null; audited: string; url: string };
export type MiSnapshot = { at: string; cash: MiDataset<MiCash>; positions: MiDataset<MiPosition>; indices: MiDataset<MiQuote>; constituents: MiDataset<MiConstituent>; stocks: MiDataset<MiQuote>; events: MiDataset<MiEvent>; results: MiDataset<MiFinancial>; global: MiDataset<MiQuote>; commodities: MiDataset<MiQuote>; errors: string[] };
export const miNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '' || value === '-' || typeof value === 'boolean') return null;
  const text = String(value).replace(/,/g, '').trim(); if (!text) return null;
  const n = Number(text); return Number.isFinite(n) ? n : null;
};
export function miCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (ch === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  // Exchange participant files sometimes have a reporting-title row before the header.
  const headerIndex = rows.findIndex(r => r.length > 2 && r.some(c => /symbol|client type|company name/i.test(c)));
  const header = rows[headerIndex >= 0 ? headerIndex : 0]; if (!header) return [];
  return rows.slice((headerIndex >= 0 ? headerIndex : 0) + 1).map(r => Object.fromEntries(header.map((h, i) => [h.replace(/^\uFEFF/, ''), r[i] ?? ''])));
}
export function parseMiCash(raw: unknown): MiCash[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r: Record<string, unknown>) => {
    const participant = /FII|FPI/i.test(String(r['category'])) ? 'FII' : /DII/i.test(String(r['category'])) ? 'DII' : null;
    const purchases = miNumber(r['buyValue']), sales = miNumber(r['sellValue']), net = miNumber(r['netValue']);
    if (!participant || purchases === null || sales === null || net === null || !r['date']) return [];
    return [{ date: String(r['date']), participant, purchases, sales, net, provisional: true }];
  });
}
export function parseMiPositions(csv: string, date: string): MiPosition[] {
  const fields = [ ['Index Futures', 'Future Index Long', 'Future Index Short'], ['Stock Futures', 'Future Stock Long', 'Future Stock Short'], ['Index Calls', 'Option Index Call Long', 'Option Index Call Short'], ['Index Puts', 'Option Index Put Long', 'Option Index Put Short'], ['Stock Calls', 'Option Stock Call Long', 'Option Stock Call Short'], ['Stock Puts', 'Option Stock Put Long', 'Option Stock Put Short'] ];
  return miCsv(csv).flatMap(r => {
    const participant = r['Client Type']; if (!participant || !/^(FII|DII|Client|Pro)$/i.test(participant)) return [];
    return fields.flatMap(([instrument, a, b]) => {
      const long = miNumber(r[a ?? '']), short = miNumber(r[b ?? '']); if (long === null || short === null) return [];
      return [{ date, participant: participant === 'Pro' ? 'Proprietary' : participant, instrument: instrument ?? '', long, short, net: long - short, ratio: short > 0 ? long / short : null }];
    });
  });
}
export function miBreadth(rows: MiQuote[]) {
  const known = rows.filter(r => r.pct !== null); const advances = known.filter(r => (r.pct ?? 0) > 0).length, declines = known.filter(r => (r.pct ?? 0) < 0).length;
  return { advances, declines, unchanged: known.length - advances - declines, covered: known.length, total: rows.length, ratio: declines ? advances / declines : null };
}
export function miRank(rows: MiQuote[], direction: 'gainers' | 'losers') { return rows.filter(r => r.pct !== null).sort((a, b) => direction === 'gainers' ? (b.pct ?? 0) - (a.pct ?? 0) : (a.pct ?? 0) - (b.pct ?? 0)); }
export function miBuildup(priceChange: number | null, oiChange: number | null) {
  if (priceChange === null || oiChange === null) return 'Unavailable';
  if (priceChange === 0 || oiChange === 0) return 'Unchanged';
  return priceChange > 0 ? oiChange > 0 ? 'Long buildup' : 'Short covering' : oiChange > 0 ? 'Short buildup' : 'Long unwinding';
}
export function miContribution(indexPrevious: number | null, weightPct: number | null, stockPct: number | null) {
  // Approximation only: true index contribution requires shares, free float, divisor and corporate-action adjustments.
  if (indexPrevious === null || weightPct === null || stockPct === null) return null;
  return indexPrevious * weightPct / 100 * stockPct / 100;
}
export function miGrowth(current: number | null, prior: number | null) { return current === null || prior === null || prior <= 0 ? null : (current - prior) / prior * 100; }
export function miCorrelation(pairs: { x: number; y: number }[]) {
  if (pairs.length < 5) return null;
  const n = pairs.length, mx = pairs.reduce((s, p) => s + p.x, 0) / n, my = pairs.reduce((s, p) => s + p.y, 0) / n;
  const cov = pairs.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0), vx = pairs.reduce((s, p) => s + (p.x - mx) ** 2, 0), vy = pairs.reduce((s, p) => s + (p.y - my) ** 2, 0);
  return vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : null;
}
export function miCashInsight(rows: MiCash[]) {
  const fii = rows.find(r => r.participant === 'FII'), dii = rows.find(r => r.participant === 'DII');
  if (!fii || !dii || fii.date !== dii.date) return 'Same-session FII and DII reports are required; institutional sentiment is unavailable.';
  if (fii.net < 0 && dii.net > 0) return 'DII buying offsets FII selling. Absorption versus distribution requires price, breadth and derivatives confirmation.';
  if (fii.net > 0 && dii.net > 0) return 'Both participants are net buyers. Broad accumulation requires breadth and futures confirmation; cash flows alone are not a buy signal.';
  if (fii.net < 0 && dii.net < 0) return 'Both participants are net sellers. Distribution risk merits checking against price and derivatives.';
  if (fii.net > 0 && dii.net < 0) return 'FII buying offsets DII selling. Check whether buying is broad-based.';
  return 'One or both cash flows are unchanged; no directional institutional reading.';
}
export function miTechnicals(candles: Candle[]) {
  const c = candles.map(x => x.c), latest = c.at(-1), e20 = ema(c, 20).at(-1), e50 = ema(c, 50).at(-1), e200 = ema(c, 200).at(-1), m = macd(c), rs = c.length >= 15 ? rsiSeries(c).at(-1) : null;
  const clean = (n: number | null | undefined) => n !== null && n !== undefined && Number.isFinite(n) ? n : null;
  const last20 = c.slice(-20), mean = last20.reduce((s, v) => s + v, 0) / last20.length, dev = Math.sqrt(last20.reduce((s, v) => s + (v - mean) ** 2, 0) / last20.length);
  const returns = Object.fromEntries([1, 5, 21, 63, 126, 252].map(n => [String(n), miGrowth(latest ?? null, c.at(-1 - n) ?? null)]));
  const avgVolume = candles.slice(-21, -1).reduce((s, x) => s + x.v, 0) / Math.min(20, Math.max(1, candles.length - 1));
  return { rsi: clean(rs), ema20: clean(e20), ema50: clean(e50), ema200: clean(e200), macd: clean(m.line.at(-1)), macdSignal: clean(m.signal.at(-1)), bbUpper: c.length >= 20 ? mean + dev * 2 : null, bbLower: c.length >= 20 ? mean - dev * 2 : null, relativeVolume: avgVolume > 0 ? (candles.at(-1)?.v ?? 0) / avgVolume : null, high52: candles.length >= 252 ? Math.max(...candles.slice(-252).map(x => x.h)) : null, low52: candles.length >= 252 ? Math.min(...candles.slice(-252).map(x => x.l)) : null, support: candles.length >= 20 ? Math.min(...candles.slice(-20).map(x => x.l)) : null, resistance: candles.length >= 20 ? Math.max(...candles.slice(-20).map(x => x.h)) : null, trend: latest !== undefined && clean(e50) !== null ? latest > (e50 ?? 0) ? 'Above EMA 50' : 'Below EMA 50' : 'Insufficient history', returns };
}
export type MiAlert = { id: string; metric: 'FII net' | 'DII net' | 'Price change %'; symbol: string; operator: 'above' | 'below'; threshold: number; enabled: boolean; notify: boolean };
export function miAlertHit(rule: MiAlert, snapshot: MiSnapshot) {
  if (!rule.enabled) return false;
  const value = rule.metric === 'Price change %' ? [...snapshot.indices.rows, ...snapshot.stocks.rows, ...snapshot.global.rows, ...snapshot.commodities.rows].find(r => r.symbol === rule.symbol)?.pct ?? null : snapshot.cash.rows.find(r => r.participant === (rule.metric === 'FII net' ? 'FII' : 'DII'))?.net ?? null;
  return value !== null && (rule.operator === 'above' ? value > rule.threshold : value < rule.threshold);
}