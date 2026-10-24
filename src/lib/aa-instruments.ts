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
const norm = (s: string) => s.toUpperCase().replace(/[.,()&'-]/g, " ").replace(/\b(LIMITED|LTD|THE|INDIA|CO|COMPANY)\b/g, " ").replace(/\s+/g, " ").trim();
export function matchAaInstruments(rows: AaInstrument[], query: string, limit = 12) {
  const q = query.trim().toUpperCase();
  if (!q) return [];
  const words = norm(q).split(" ").filter(Boolean);
  const rank = (r: AaInstrument) => r.fy === q || `${r.exchange}:${r.symbol}` === q ? 0 : r.symbol === q || r.code === q || r.symbol === q.replace(/\s+/g, "") ? 1 : r.symbol.startsWith(q) ? 2 : 3;
  const hit = (r: AaInstrument) => [r.fy, r.symbol, r.name.toUpperCase(), r.code].some(v => v.includes(q)) || (!!words.length && words.every(w => `${r.symbol} ${norm(r.name)}`.includes(w)));
  return rows.filter(hit).sort((a, b) => rank(a) - rank(b) || (a.exchange === "NSE" ? 0 : 1) - (b.exchange === "NSE" ? 0 : 1) || a.symbol.localeCompare(b.symbol)).slice(0, limit);
}
export function aaFutures(rows: AaInstrument[], equity: AaInstrument, now: number) {
  return rows.filter(r => r.fy.endsWith("FUT") && (r.expiry ?? 0) > now && (r.underlying === equity.underlying || r.symbol === equity.symbol)).sort((a, b) => (a.expiry ?? 0) - (b.expiry ?? 0));
}
/** Session/login failures must surface; every other older-chunk failure is a history gap. */
export const isAaAuthError = (msg: string) => /token|auth|expired|unauthori[sz]ed|login|-16\b|-15\b|-8\b|\b401\b|\b403\b/i.test(msg);
/** Newly listed stocks (e.g. SWIGGY, Nov 2024) have no history before listing. Keep valid recent chunks. */
export async function loadAaHistory(fetchChunk: (offset: number) => Promise<Candle[]>) {
  const out: Candle[] = [];
  for (let offset = 0; offset < 1440; offset += 360) {
    let chunk: Candle[];
    try { chunk = await fetchChunk(offset); } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (out.length && !isAaAuthError(msg)) break;
      throw e;
    }
    if (!chunk.length) break;
    out.push(...chunk);
  }
  return [...new Map(out.map(c => [c.t, c])).values()].sort((a, b) => a.t - b.t);
}