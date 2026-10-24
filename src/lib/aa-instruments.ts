import type { Candle } from "./indicators";

export type AaInstrument = { symbol: string; name: string; fy: string; exchange: "NSE" | "BSE"; code: string; isin: string; expiry: number | null; underlying: string };
/** Fyers CSV fields can contain quoted company names and commas. */
export function parseAaMaster(csv: string): AaInstrument[] {
  return csv.split(/\r?\n/).flatMap(line => {
    const fields = (line.match(/(?:"(?:[^"]|"")*"|[^,]*)(?:,|$)/g) ?? []).filter(Boolean).map(x => x.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"'));
    const fy = fields[9] ?? "", exchange = fy.startsWith("NSE:") ? "NSE" : fy.startsWith("BSE:") ? "BSE" : null;
    if (!exchange || !fy) return [];
    const expiry = Number(fields[8]);
    return [{ symbol: fields[13] || fy.slice(4).replace(/-[^-]+$/, ""), name: (fields[1] ?? "").trim(), fy, exchange, code: fields[12] ?? "", isin: fields[5] ?? "", expiry: expiry > 0 ? expiry * 1000 : null, underlying: fields[17] ?? "" }];
  });
}
export function matchAaInstruments(rows: AaInstrument[], query: string, limit = 12) {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const rank = (r: AaInstrument) => r.fy === q || `${r.exchange}:${r.symbol}` === q ? 0 : r.symbol === q || r.code === q ? 1 : r.symbol.startsWith(q) ? 2 : 3;
  return rows.filter(r => [r.fy, r.symbol, r.name.toUpperCase(), r.code].some(v => v.includes(q))).sort((a, b) => rank(a) - rank(b) || (a.exchange === "NSE" ? 0 : 1) - (b.exchange === "NSE" ? 0 : 1) || a.symbol.localeCompare(b.symbol)).slice(0, limit);
}
export function aaFutures(rows: AaInstrument[], equity: AaInstrument, now: number) {
  return rows.filter(r => r.fy.endsWith("FUT") && (r.expiry ?? 0) > now && (r.underlying === equity.underlying || r.symbol === equity.symbol)).sort((a, b) => (a.expiry ?? 0) - (b.expiry ?? 0));
}
/** Newly listed stocks may have no history before their listing date. Keep valid recent chunks. */
export async function loadAaHistory(fetchChunk: (offset: number) => Promise<Candle[]>) {
  const out: Candle[] = [];
  for (let offset = 0; offset < 1440; offset += 360) {
    let chunk: Candle[];
    try { chunk = await fetchChunk(offset); } catch (e) {
      if (out.length && /no data|no candles|data not available/i.test(e instanceof Error ? e.message : String(e))) break;
      throw e;
    }
    if (!chunk.length) break;
    out.push(...chunk);
  }
  return [...new Map(out.map(c => [c.t, c])).values()].sort((a, b) => a.t - b.t);
}