/** On-device ADX Setup memory: stocks whose alignment score OR trend strength score reached 70, re-checked on every scan until removed manually. */
import type { AdxResult } from "./adx-scan";

export type AdxCheck = { at: number; price: number; direction: AdxResult["direction"]; state: string; score: number; strength: number; adx: number; plusDi: number; minusDi: number };
export type AdxMemo = { symbol: string; fno: boolean; isIndex?: boolean; addedAt: number; first: AdxCheck; checks: AdxCheck[] };

const KEY = "adx_memory_v1";
export const ADX_MEMORY_MIN = 70;

export function readAdxMemory(): AdxMemo[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as AdxMemo[]; } catch { return []; }
}
function write(m: AdxMemo[]) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch {} }

const checkOf = (r: AdxResult, at: number): AdxCheck => ({
  at, price: r.ltp ?? r.close, direction: r.direction, state: r.state, score: r.alignmentScore, strength: r.strengthScore,
  adx: r.daily.adx, plusDi: r.daily.plusDi, minusDi: r.daily.minusDi,
});

/** Adds new qualifiers (alignment score >= 70 OR strength score >= 70) and appends a fresh check to every remembered stock seen in this scan batch. */
export function updateAdxMemory(results: AdxResult[], at = Date.now()): AdxMemo[] {
  const mem = readAdxMemory();
  const bySym = new Map(mem.map(m => [m.symbol, m]));
  for (const r of results) {
    const c = checkOf(r, at), m = bySym.get(r.symbol);
    if (m) {
      const last = m.checks[m.checks.length - 1];
      if (last && at - last.at < 60_000) m.checks[m.checks.length - 1] = c; else m.checks.push(c);
      m.checks = m.checks.slice(-30);
    } else if (r.alignmentScore >= ADX_MEMORY_MIN || r.strengthScore >= ADX_MEMORY_MIN) {
      const n: AdxMemo = { symbol: r.symbol, fno: r.fno, isIndex: r.isIndex, addedAt: at, first: c, checks: [c] };
      mem.unshift(n); bySym.set(r.symbol, n);
    }
  }
  write(mem);
  return mem;
}

export function deleteAdxMemory(symbol: string) { const m = readAdxMemory().filter(x => x.symbol !== symbol); write(m); return m; }
export function clearAdxMemory() { write([]); return [] as AdxMemo[]; }

/** Plain-language tracking verdict comparing the latest check to the first and previous ones. */
export function trackOf(m: AdxMemo) {
  const last = m.checks[m.checks.length - 1], prev = m.checks[m.checks.length - 2] ?? m.first;
  const bull = m.first.direction === "BULL";
  const move = m.first.price ? ((last.price - m.first.price) / m.first.price) * 100 : 0;
  const favour = m.first.direction === "NEUTRAL" ? 0 : bull ? move : -move;
  const sameDir = last.direction === m.first.direction;
  const adxTrend = last.adx > prev.adx ? "rising" : last.adx < prev.adx ? "falling" : "flat";
  const verdict = !sameDir ? "Direction changed" : favour > 0 && adxTrend !== "falling" ? "Moving in same direction" : favour > 0 ? "Same direction — strength fading" : "Same DI direction, price not following";
  const tone = !sameDir ? "bear" : favour > 0 && adxTrend !== "falling" ? "bull" : "warn";
  return { last, prev, move: +move.toFixed(2), favour: +favour.toFixed(2), sameDir, adxTrend, verdict, tone };
}
