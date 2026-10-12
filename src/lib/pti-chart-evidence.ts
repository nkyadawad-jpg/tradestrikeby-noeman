import { macd, rsiSeries, stochastic, type Candle } from "./indicators";
import type { PtiResult } from "./pti-scan";

export type EvidencePoint = { label: string; time: number; price: number };
export type EvidenceLine = { label: string; from: EvidencePoint; to: EvidencePoint };
export type OscillatorBar = { time: number; rsi: number | null; k: number | null; d: number | null; hist: number | null };
export type PtiChartEvidence = {
  daily: Candle[]; h4: Candle[]; dailyOsc: OscillatorBar[]; h4Osc: OscillatorBar[];
  pattern: { name: string; points: EvidencePoint[]; lines: EvidenceLine[]; status: string; trigger: number | null } | null;
  divergence: { points: EvidencePoint[]; indicator: string; status: string; trigger: number | null };
};
const finite = (v: number | undefined) => v != null && Number.isFinite(v) ? v : null;
// Same strict, confirmed pivots and windows as PTI; this helper only presents evidence.
function pivots(c: Candle[], k: number, end: number) {
  const hi: number[] = [], lo: number[] = [];
  for (let i = k; i < end - k; i++) {
    const bar = c[i]; if (!bar) continue;
    const peers = c.slice(i - k, i + k + 1).filter((_, j) => j !== k);
    if (peers.every(x => x.h < bar.h)) hi.push(i);
    if (peers.every(x => x.l > bar.l)) lo.push(i);
  }
  return { hi, lo };
}
export function oscillatorEvidence(c: Candle[], count: number): OscillatorBar[] {
  const r = rsiSeries(c.map(x => x.c)), s = stochastic(c), m = macd(c.map(x => x.c)).hist;
  return c.map((x, i) => ({ time: x.t, rsi: finite(r[i]), k: i >= 17 ? finite(s.k[i]) : null, d: i >= 19 ? finite(s.d[i]) : null, hist: finite(m[i]) })).slice(-count);
}
export function buildPtiChartEvidence(daily: Candle[], h4: Candle[], pattern: PtiResult["pattern"], divergence: PtiResult["divergence"]): PtiChartEvidence {
  const points: EvidencePoint[] = [], lines: EvidenceLine[] = [];
  let trigger: number | null = null;
  const n = daily.length - 1, pv = pivots(daily, 4, n - 1);
  const H = pv.hi.filter(i => i > n - 120), L = pv.lo.filter(i => i > n - 120);
  const mark = (i: number | undefined, high: boolean, label: string) => {
    const c = i == null ? undefined : daily[i]; if (!c) return;
    const point = { label, time: c.t, price: high ? c.h : c.l }; points.push(point); return point;
  };
  const boundary = (start: number, end: number, price: number, label: string) => {
    const a = daily[start], b = daily[end]; if (!a || !b) return;
    lines.push({ label, from: { label, time: a.t, price }, to: { label, time: b.t, price } });
  };
  const trend = (a: EvidencePoint | undefined, b: EvidencePoint | undefined, label: string) => { if (a && b) lines.push({ label, from: a, to: b }); };
  const name = pattern?.name ?? "";
  if (name.startsWith("Double")) {
    const top = name.startsWith("Double Top"), arr = top ? H : L, a = arr.at(-2), b = arr.at(-1);
    mark(a, top, top ? "Top 1" : "Bottom 1"); mark(b, top, top ? "Top 2" : "Bottom 2");
    if (a != null && b != null) { const neck = daily.slice(a, b + 1); trigger = top ? Math.min(...neck.map(c => c.l)) : Math.max(...neck.map(c => c.h)); boundary(a, n, trigger, "Neckline"); }
  } else if (name.startsWith("Head &")) {
    const a = H.at(-3), b = H.at(-2), c = H.at(-1);
    mark(a, true, "Left shoulder"); mark(b, true, "Head"); mark(c, true, "Right shoulder");
    if (a != null && c != null) { trigger = Math.min(...daily.slice(a, c + 1).map(x => x.l)); boundary(a, n, trigger, "PTI neckline threshold"); }
  } else if (name.includes("Triangle")) {
    const up = name.startsWith("Ascending"), a = H.at(-2), b = H.at(-1), c = L.at(-2), e = L.at(-1);
    const h1 = mark(a, true, "High 1"), h2 = mark(b, true, "High 2"), l1 = mark(c, false, "Low 1"), l2 = mark(e, false, "Low 2");
    trend(up ? l1 : h1, up ? l2 : h2, up ? "Rising support" : "Falling resistance");
    if (h1 && h2 && l1 && l2) { trigger = up ? Math.max(h1.price, h2.price) : Math.min(l1.price, l2.price); boundary(Math.min(a ?? n, c ?? n), n, trigger, up ? "Resistance / trigger" : "Support / trigger"); }
  } else if (name.includes("Rectangle")) {
    const box = daily.slice(-30, -1), high = Math.max(...box.map(c => c.h)), low = Math.min(...box.map(c => c.l));
    boundary(Math.max(0, n - 29), n, high, "Box resistance"); boundary(Math.max(0, n - 29), n, low, "Box support"); trigger = name.includes("breakdown") ? low : high;
  } else if (name.includes("Flag")) {
    const pole = daily.slice(-25, -8), flag = daily.slice(-8, -1);
    const a = daily[daily.length - 25], b = daily[daily.length - 9];
    if (a && b) trend({ label: "Pole start", time: a.t, price: a.c }, { label: "Pole end", time: b.t, price: b.c }, "Pole (close to close)");
    trigger = Math.max(...flag.map(c => c.h)); boundary(daily.length - 8, n, trigger, "Flag resistance / trigger"); boundary(daily.length - 8, n, Math.min(...flag.map(c => c.l)), "Flag support");
  } else if (name.includes("Higher-low")) {
    const a = mark(L.at(-3), false, "Low 1"), b = mark(L.at(-2), false, "Low 2"), c = mark(L.at(-1), false, "Low 3"); trend(a, b, "Higher lows"); trend(b, c, "Higher lows");
  }
  const dp: EvidencePoint[] = [];
  let divTrigger: number | null = null;
  if (divergence.type !== "None") {
    const v = pivots(h4, 3, h4.length), indexes = (divergence.type === "Bullish" ? v.lo : v.hi).filter(i => i > h4.length - 1 - 60).slice(-2);
    indexes.forEach((i, j) => { const c = h4[i]; if (c) { dp.push({ label: `P${j + 1}`, time: c.t, price: divergence.type === "Bullish" ? c.l : c.h }); divTrigger = divergence.type === "Bullish" ? c.h : c.l; } });
  }
  return { daily: daily.slice(-125), h4: h4.slice(-65), dailyOsc: oscillatorEvidence(daily, 65), h4Osc: oscillatorEvidence(h4, 65),
    pattern: pattern ? { name, points, lines, trigger, status: name.includes("forming") ? "FORMING — trigger not confirmed" : name.includes("breakout") || name.includes("breakdown") ? "Completed Daily close crossed pattern threshold" : "Continuation structure — not a breakout signal" } : null,
    divergence: { points: dp, indicator: divergence.indicator, status: divergence.status, trigger: divTrigger } };
}
