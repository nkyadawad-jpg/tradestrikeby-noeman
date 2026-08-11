/** Parse an option-chain CSV export into the same ChainRead shape the OCR path produces.
 *  Client-safe: no browser or node APIs. */

import type { ChainRead, Buildup, StrikeRow } from "./chain-scoring";

function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "", inQ = false;
  for (const ch of line) {
    if (ch === '"') { inQ = !inQ; continue; }
    if (ch === sep && !inQ) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

function num(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[,%₹\s]/g, "").replace(/[()]/g, "");
  if (!cleaned || cleaned === "-" || /^[a-z]+$/i.test(cleaned)) return null;
  const v = Number(cleaned);
  return Number.isFinite(v) ? v : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** Find the index of the first header cell matching any of the given patterns. */
function findCol(headers: string[], side: "call" | "put" | "none", keys: string[], strikeIdx: number): number {
  const scored = headers.map((h, i) => ({ i, h: norm(h) }));
  const candidates = scored.filter(({ h }) => keys.some(k => h.includes(k)));
  if (candidates.length === 0) return -1;
  const tagged = candidates.filter(({ h }) =>
    side === "call" ? h.includes("call") || h.includes("ce") : side === "put" ? h.includes("put") || h.includes("pe") : true,
  );
  const pool = tagged.length > 0 ? tagged : candidates;
  if (side === "call") {
    const left = pool.filter(c => c.i < strikeIdx);
    return (left.length ? left[left.length - 1]! : pool[0]!).i;
  }
  if (side === "put") {
    const right = pool.filter(c => c.i > strikeIdx);
    return (right.length ? right[0]! : pool[pool.length - 1]!).i;
  }
  return pool[0]!.i;
}

export function parseChainCsv(text: string, fileName: string, hintSymbol?: string): ChainRead {
  const warnings: string[] = [];
  const rawLines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (rawLines.length < 2) throw new Error("CSV is empty");

  const sep = (rawLines[0]!.match(/;/g)?.length ?? 0) > (rawLines[0]!.match(/,/g)?.length ?? 0) ? ";" : ",";

  // Header = first row that mentions a strike column.
  let headerIdx = rawLines.findIndex(l => norm(l).includes("strike"));
  if (headerIdx === -1) { headerIdx = 0; warnings.push("No strike column header found — assumed the first row is the header"); }
  const headers = splitLine(rawLines[headerIdx]!, sep);
  const strikeIdx = headers.findIndex(h => norm(h).includes("strike"));
  if (strikeIdx === -1) throw new Error("Could not find a strike price column in the CSV");

  const cols = {
    callLtp: findCol(headers, "call", ["ltp", "lastprice", "last", "premium", "close"], strikeIdx),
    callIv: findCol(headers, "call", ["iv", "impliedvolatility"], strikeIdx),
    callOi: findCol(headers, "call", ["oi", "openinterest"], strikeIdx),
    callOiChg: findCol(headers, "call", ["chnginoi", "changeinoi", "oichange", "chgoi"], strikeIdx),
    putLtp: findCol(headers, "put", ["ltp", "lastprice", "last", "premium", "close"], strikeIdx),
    putIv: findCol(headers, "put", ["iv", "impliedvolatility"], strikeIdx),
    putOi: findCol(headers, "put", ["oi", "openinterest"], strikeIdx),
    putOiChg: findCol(headers, "put", ["chnginoi", "changeinoi", "oichange", "chgoi"], strikeIdx),
  };
  const get = (cells: string[], i: number) => (i >= 0 ? num(cells[i]) : null);

  const strikes: StrikeRow[] = [];
  for (const line of rawLines.slice(headerIdx + 1)) {
    const cells = splitLine(line, sep);
    const strike = num(cells[strikeIdx]);
    if (strike === null) continue;
    strikes.push({
      strike,
      callLtp: get(cells, cols.callLtp),
      callIv: get(cells, cols.callIv),
      callOi: get(cells, cols.callOi),
      callOiChg: get(cells, cols.callOiChg),
      putLtp: get(cells, cols.putLtp),
      putIv: get(cells, cols.putIv),
      putOi: get(cells, cols.putOi),
      putOiChg: get(cells, cols.putOiChg),
    });
  }
  if (strikes.length === 0) throw new Error("No strike rows could be read from the CSV");
  strikes.sort((a, b) => a.strike - b.strike);

  // Underlying + expiry from the file name or any preamble row.
  const preamble = rawLines.slice(0, headerIdx).join(" ") + " " + fileName.replace(/\.csv$/i, "");
  const symMatch = preamble.match(/\b([A-Z][A-Z&-]{2,19})\b/);
  const underlying = (hintSymbol || symMatch?.[1] || "UNKNOWN").toUpperCase().trim();
  if (underlying === "UNKNOWN") warnings.push("Underlying symbol not found — name the file after the stock, e.g. RELIANCE-jan.csv");

  const isoMatch = preamble.match(/(\d{4}-\d{2}-\d{2})/);
  const dmyMatch = preamble.match(/(\d{1,2}[-\s](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s]?\d{2,4})/i);
  const expiryLabel = isoMatch?.[1] ?? dmyMatch?.[1] ?? "—";
  if (expiryLabel === "—") warnings.push("Expiry not found in the CSV or file name");

  // Derived chain metrics — same definitions the image reader is asked for.
  const totCallOi = strikes.reduce((a, r) => a + (r.callOi ?? 0), 0);
  const totPutOi = strikes.reduce((a, r) => a + (r.putOi ?? 0), 0);
  const pcr = totCallOi ? +(totPutOi / totCallOi).toFixed(2) : null;

  let maxPain: number | null = null, lowestPain = Infinity;
  for (const target of strikes) {
    let pain = 0;
    for (const r of strikes) {
      if (r.strike < target.strike) pain += (r.callOi ?? 0) * (target.strike - r.strike);
      if (r.strike > target.strike) pain += (r.putOi ?? 0) * (r.strike - target.strike);
    }
    if (pain < lowestPain) { lowestPain = pain; maxPain = target.strike; }
  }

  // ATM = strike where call and put premiums are closest.
  let atm = strikes[Math.floor(strikes.length / 2)]!;
  let bestGap = Infinity;
  for (const r of strikes) {
    if (r.callLtp === null || r.putLtp === null) continue;
    const gap = Math.abs(r.callLtp - r.putLtp);
    if (gap < bestGap) { bestGap = gap; atm = r; }
  }
  const spot = bestGap === Infinity ? null : atm.strike;

  const heaviest = (pick: (r: StrikeRow) => number | null) =>
    strikes.reduce<{ s: number | null; v: number }>((acc, r) => {
      const v = pick(r) ?? 0;
      return v > acc.v ? { s: r.strike, v } : acc;
    }, { s: null, v: 0 }).s;

  const buildup = (oiChg: number, ltpSum: number): Buildup => {
    if (oiChg === 0) return "unclear";
    if (oiChg < 0) return "unwinding";
    return ltpSum >= 0 ? "long" : "short";
  };
  const callOiChgSum = strikes.reduce((a, r) => a + (r.callOiChg ?? 0), 0);
  const putOiChgSum = strikes.reduce((a, r) => a + (r.putOiChg ?? 0), 0);

  return {
    underlying,
    expiry: isoMatch?.[1] ?? expiryLabel,
    expiryLabel,
    spot,
    atmStrike: atm.strike,
    atmCallIv: atm.callIv,
    atmPutIv: atm.putIv,
    pcr,
    maxPain,
    lotSize: null,
    callBuildup: buildup(callOiChgSum, putOiChgSum - callOiChgSum),
    putBuildup: buildup(putOiChgSum, callOiChgSum - putOiChgSum),
    heaviestCallOiStrike: heaviest(r => r.callOi),
    heaviestPutOiStrike: heaviest(r => r.putOi),
    strikes: strikes.slice(0, 30),
    warnings,
  };
}

export const isCsvFile = (f: File) => f.type.includes("csv") || /\.csv$/i.test(f.name);
