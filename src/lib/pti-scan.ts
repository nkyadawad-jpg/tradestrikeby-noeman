// Positional Trade Intelligence engine: TIDE (weekly MACD) → WAVE (daily Stoch 14,3,3 + RSI14)
// → ENTRY (4H/1H structure, candles, volume, divergence) → EMA 5/13/26 (4H) → context, score, action.
// Completed candles only; no look-ahead.
import { ema, macd, rsiSeries, stochastic, type Candle } from "./indicators";

import { buildPtiChartEvidence, type PtiChartEvidence } from "./pti-chart-evidence";

export type Dir = "BULL" | "BEAR";
export type PtiWeights = { tide: number; wave: number; rsi: number; entry: number; ema: number; volume: number; divergence: number; pattern: number };
export const DEFAULT_WEIGHTS: PtiWeights = { tide: 20, wave: 15, rsi: 10, entry: 15, ema: 20, volume: 10, divergence: 5, pattern: 5 };
export type PtiConfig = { squeezePct: number; volMult: number; weights: PtiWeights };
export const DEFAULT_PTI_CONFIG: PtiConfig = { squeezePct: 1, volMult: 1.5, weights: DEFAULT_WEIGHTS };

export type TideState = "TIDE STRONG BULLISH" | "TIDE BULLISH" | "TIDE BULLISH EARLY CHANGE" | "TIDE NEUTRAL" | "TIDE BEARISH EARLY CHANGE" | "TIDE BEARISH" | "TIDE STRONG BEARISH";
export type Action = "ENTER / CONFIRMED" | "WAIT FOR CONFIRMATION" | "DEVELOPING" | "WATCHLIST" | "INVALIDATED";
export const ACTIONS: Action[] = ["ENTER / CONFIRMED", "WAIT FOR CONFIRMATION", "DEVELOPING", "WATCHLIST", "INVALIDATED"];

export type PtiResult = {
  symbol: string; fno: boolean; direction: Dir; price: number; ltp?: number | null; ltpChg?: number | null;
  tide: { state: TideState; macd: number; signal: number; hist: number; histPrev: number; note: string; series: { m: number; s: number; h: number }[] };
  wave: { state: string; k: number; d: number; transition: string; rsi: number; rsiState: string; combo: string };
  entry: { type: string; tf: string; support: [number, number] | null; resistance: [number, number] | null; candle: string; volRatio: number; highVol: boolean };
  emaS: { state: string; e5: number; e13: number; e26: number; spreadPct: number; squeeze: boolean; stack: "BULL" | "BEAR" | "MIXED" };
  divergence: { type: "Bullish" | "Bearish" | "None"; indicator: string; points: string; status: string };
  pattern: { name: string; confidence: number } | null;
  context: string; conflict: string | null; action: Action; score: number; grade: string;
  breakdown: { label: string; pts: number; max: number; note: string }[];
  plan: { entryLo: number; entryHi: number; invalidation: number; target: number; t2: number; rr: number; confirmation: string };
  reasons: string[]; asOf: number;
  chartEvidence?: PtiChartEvidence;
};

const r2 = (x: number) => +x.toFixed(2);
const last = <T,>(a: T[], k = 1) => a[a.length - k]!;

function atr(c: Candle[], p = 14) {
  let s = 0; const n = c.length;
  for (let i = Math.max(1, n - p); i < n; i++) { const a = c[i]!, b = c[i - 1]!; s += Math.max(a.h - a.l, Math.abs(a.h - b.c), Math.abs(a.l - b.c)); }
  return s / Math.min(p, n - 1);
}
function pivots(c: Candle[], k = 3, end = c.length) {
  const hi: { i: number; p: number }[] = [], lo: { i: number; p: number }[] = [];
  for (let i = k; i < end - k; i++) {
    let H = true, L = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (c[j]!.h >= c[i]!.h) H = false; if (c[j]!.l <= c[i]!.l) L = false; }
    if (H) hi.push({ i, p: c[i]!.h }); if (L) lo.push({ i, p: c[i]!.l });
  }
  return { hi, lo };
}

// ---------- Stage 1: TIDE ----------
export function tideOf(w: Candle[]) {
  const m = macd(w.map(x => x.c)); const n = w.length - 1;
  const L = m.line, S = m.signal, H = m.hist;
  const rising = L[n]! > L[n - 1]!, falling = L[n]! < L[n - 1]!;
  const histUp = H[n]! > H[n - 1]!, histDn = H[n]! < H[n - 1]!;
  const crossUp = [0, 1, 2].some(k => L[n - k]! > S[n - k]! && L[n - k - 1]! <= S[n - k - 1]!);
  const crossDn = [0, 1, 2].some(k => L[n - k]! < S[n - k]! && L[n - k - 1]! >= S[n - k - 1]!);
  let state: TideState = "TIDE NEUTRAL", note = "Weekly MACD direction unclear";
  if (crossUp && histUp && rising) { state = "TIDE STRONG BULLISH"; note = "Weekly MACD bullish crossover + rising histogram + rising MACD"; }
  else if (crossDn && histDn && falling) { state = "TIDE STRONG BEARISH"; note = "Weekly MACD bearish crossover + falling histogram + falling MACD"; }
  else if (L[n]! > S[n]! && rising) { state = "TIDE BULLISH"; note = "Weekly MACD above signal and rising"; }
  else if (L[n]! < S[n]! && falling) { state = "TIDE BEARISH"; note = "Weekly MACD below signal and declining"; }
  else if (rising && histUp) { state = "TIDE BULLISH EARLY CHANGE"; note = "Bullish uptick — MACD and histogram improving before a crossover"; }
  else if (falling && histDn) { state = "TIDE BEARISH EARLY CHANGE"; note = "Bearish downtick — MACD and histogram deteriorating"; }
  const series = L.slice(-40).map((v, i) => ({ m: v, s: S[S.length - 40 + i]!, h: H[H.length - 40 + i]! }));
  return { state, macd: r2(L[n]!), signal: r2(S[n]!), hist: r2(H[n]!), histPrev: r2(H[n - 1]!), note, series };
}
const tideDir = (s: TideState): 1 | -1 | 0 => (s.includes("BULLISH") ? 1 : s.includes("BEARISH") ? -1 : 0);

// ---------- Stage 2: WAVE ----------
export function waveOf(d: Candle[]) {
  const st = stochastic(d, 14, 3, 3), n = d.length - 1;
  const k = st.k[n]!, kp = st.k[n - 1]!, dd = st.d[n]!;
  let state = "SIDEWAYS / TRANSITION", transition = "—";
  if (k >= 70) state = k > dd && k > kp ? "STRONG BULLISH" : "BULLISH";
  else if (k <= 30) state = k < dd && k < kp ? "STRONG BEARISH" : "BEARISH";
  const recentUp = [0, 1, 2].some(j => st.k[n - j]! > 30 && st.k[n - j - 1]! <= 30);
  const recentDn = [0, 1, 2].some(j => st.k[n - j]! < 70 && st.k[n - j - 1]! >= 70);
  if (recentUp) transition = "BULLISH WAVE TURN";
  else if (recentDn) transition = "BEARISH WAVE TURN";
  else if (k >= 70 && k > kp) transition = "BULLISH MOMENTUM CONTINUATION";
  else if (k <= 30 && k < kp) transition = "BEARISH MOMENTUM CONTINUATION";
  const R = rsiSeries(d.map(x => x.c), 14), r = R[n]!, rp = R[n - 1]!;
  let rsiState = "NEUTRAL";
  if (r >= 60) rsiState = r > rp ? "STRONG BULLISH RSI" : "BULLISH RSI";
  else if (r <= 40) rsiState = r < rp ? "STRONG BEARISH RSI" : "BEARISH RSI";
  else if (r > 50 && [0, 1, 2].some(j => R[n - j]! > 50 && R[n - j - 1]! <= 50) && r > rp) rsiState = "EARLY BULLISH TURN";
  else if (r < 50 && [0, 1, 2].some(j => R[n - j]! < 50 && R[n - j - 1]! >= 50)) rsiState = "EARLY BEARISH TURN";
  let combo = "—";
  if (k >= 70 && r >= 60) combo = "HIGH-CONVICTION BULLISH MOMENTUM";
  else if (k <= 30 && r <= 40) combo = "HIGH-CONVICTION BEARISH MOMENTUM";
  else if (recentUp && r > rp && r >= 45) combo = "BULLISH TRANSITION";
  else if (recentDn && r < rp && r <= 55) combo = "BEARISH TRANSITION";
  return { state, k: r2(k), d: r2(dd), transition, rsi: r2(r), rsiState, combo, rsiRising: r > rp };
}

// ---------- Candles ----------
function candleName(c: Candle[], i: number, A: number, bull: boolean): string | null {
  const x = c[i]!, p = c[i - 1]!, pp = c[i - 2]!;
  const body = Math.abs(x.c - x.o), rng = x.h - x.l || 1e-9, up = x.h - Math.max(x.c, x.o), dn = Math.min(x.c, x.o) - x.l;
  if (bull) {
    if (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c) return "Bullish engulfing";
    if (pp.c < pp.o && Math.abs(p.c - p.o) < 0.35 * (p.h - p.l || 1) && x.c > x.o && x.c > (pp.o + pp.c) / 2) return "Morning-star structure";
    if (dn >= 2 * body && up <= body && dn >= 0.5 * rng) return x.c >= x.o ? "Hammer" : "Pin bar rejection";
    if (x.c > x.o && body >= 0.6 * rng && rng >= 0.9 * A) return "Strong bullish body";
  } else {
    if (x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c) return "Bearish engulfing";
    if (pp.c > pp.o && Math.abs(p.c - p.o) < 0.35 * (p.h - p.l || 1) && x.c < x.o && x.c < (pp.o + pp.c) / 2) return "Evening-star structure";
    if (up >= 2 * body && dn <= body && up >= 0.5 * rng) return "Shooting star";
    if (x.c < x.o && body >= 0.6 * rng && rng >= 0.9 * A) return "Strong bearish body";
  }
  return null;
}

// ---------- Stage 3: Entry ----------
function entryOf(h4: Candle[], dirB: boolean, cfg: PtiConfig) {
  const n = h4.length - 1, A = atr(h4), px = h4[n]!.c;
  const pv = pivots(h4, 3, n - 2);
  const zoneW = 0.3 * A;
  const sups = pv.lo.filter(p => p.i > n - 150).map(p => p.p).filter(p => p < px).sort((a, b) => b - a);
  const ress = pv.hi.filter(p => p.i > n - 150).map(p => p.p).filter(p => p > px).sort((a, b) => a - b);
  const support: [number, number] | null = sups.length ? [r2(sups[0]! - zoneW), r2(sups[0]! + zoneW)] : null;
  const resistance: [number, number] | null = ress.length ? [r2(ress[0]! - zoneW), r2(ress[0]! + zoneW)] : null;
  const vols = h4.slice(-21, -1).map(x => x.v), av = vols.reduce((a, b) => a + b, 0) / (vols.length || 1);
  let best: { type: string; candle: string; vr: number; level: number } | null = null;
  const allHi = pv.hi.filter(p => p.i > n - 150), allLo = pv.lo.filter(p => p.i > n - 150);
  for (let i = n; i >= n - 2 && !best; i--) {
    const x = h4[i]!, cn = candleName(h4, i, A, dirB), vr = av ? x.v / av : 0;
    if (!cn) continue;
    if (dirB) {
      const broke = allHi.find(p => x.c > p.p && h4[i - 1]!.c <= p.p);
      if (broke) { best = { type: "BREAKOUT", candle: cn, vr, level: broke.p }; break; }
      const retest = allHi.find(p => p.i < i - 3 && h4.slice(Math.max(p.i + 1, i - 20), i - 1).some(z => z.c > p.p) && x.l <= p.p + zoneW && x.c > p.p);
      if (retest) { best = { type: "BREAKOUT RETEST", candle: cn, vr, level: retest.p }; break; }
      const sup = allLo.find(p => Math.abs(x.l - p.p) <= zoneW * 1.5 && x.c > p.p);
      if (sup) { best = { type: "SUPPORT REVERSAL", candle: cn, vr, level: sup.p }; break; }
    } else {
      const broke = allLo.find(p => x.c < p.p && h4[i - 1]!.c >= p.p);
      if (broke) { best = { type: "BREAKDOWN", candle: cn, vr, level: broke.p }; break; }
      const retest = allLo.find(p => p.i < i - 3 && h4.slice(Math.max(p.i + 1, i - 20), i - 1).some(z => z.c < p.p) && x.h >= p.p - zoneW && x.c < p.p);
      if (retest) { best = { type: "BREAKDOWN RETEST", candle: cn, vr, level: retest.p }; break; }
      const res = allHi.find(p => Math.abs(x.h - p.p) <= zoneW * 1.5 && x.c < p.p);
      if (res) { best = { type: "RESISTANCE REJECTION", candle: cn, vr, level: res.p }; break; }
    }
  }
  const lastCandle = candleName(h4, n, A, dirB);
  return { support, resistance, best, lastCandle, lastVr: av ? h4[n]!.v / av : 0, A, highVol: !!best && best.vr >= cfg.volMult };
}

// ---------- Stage 4: EMA 5/13/26 on 4H ----------
function emaOf(h4: Candle[], dirB: boolean, cfg: PtiConfig) {
  const cl = h4.map(x => x.c), n = cl.length - 1, A = atr(h4);
  const e5 = ema(cl, 5), e13 = ema(cl, 13), e26 = ema(cl, 26);
  const sp = (i: number) => ((Math.max(e5[i]!, e13[i]!, e26[i]!) - Math.min(e5[i]!, e13[i]!, e26[i]!)) / cl[i]!) * 100;
  const stack = e5[n]! > e13[n]! && e13[n]! > e26[n]! ? "BULL" : e5[n]! < e13[n]! && e13[n]! < e26[n]! ? "BEAR" : "MIXED";
  const squeezeNow = sp(n) < cfg.squeezePct;
  let sqIdx = -1; for (let i = n; i >= n - 12; i--) if (sp(i) < cfg.squeezePct) { sqIdx = i; break; }
  let crossIdx = -1;
  for (let i = n; i >= n - 8; i--) {
    const up = e5[i]! > e13[i]! && e5[i - 1]! <= e13[i - 1]!, dn = e5[i]! < e13[i]! && e5[i - 1]! >= e13[i - 1]!;
    if ((dirB && up) || (!dirB && dn)) { crossIdx = i; break; }
  }
  const want = dirB ? "BULL" : "BEAR";
  const vols = h4.slice(-21, -1).map(x => x.v), av = vols.reduce((a, b) => a + b, 0) / (vols.length || 1);
  let candleOk = false, volOk = false;
  const from = crossIdx >= 0 ? crossIdx : sqIdx >= 0 ? sqIdx : n - 2;
  for (let i = Math.max(from, n - 4); i <= n; i++) {
    const x = h4[i]!, hiE = Math.max(e5[i]!, e13[i]!, e26[i]!), loE = Math.min(e5[i]!, e13[i]!, e26[i]!);
    const strong = dirB ? x.c > x.o && x.c > hiE && (x.c - x.o) >= 0.5 * (x.h - x.l) : x.c < x.o && x.c < loE && (x.o - x.c) >= 0.5 * (x.h - x.l);
    if (strong) { candleOk = true; if (av && x.v / av >= cfg.volMult) volOk = true; }
  }
  const expanding = sqIdx >= 0 && !squeezeNow && sp(n) > sp(n - 1) && stack === want && Math.abs(cl[n]! - e26[n]!) > 0.5 * A;
  const S = dirB ? "BULLISH" : "BEARISH";
  let state = "NO EMA CONFIRMATION", pts = 0;
  if (expanding && candleOk && volOk) { state = `${S} EMA EXPANSION (post-squeeze) + CANDLE + VOLUME`; pts = 1; }
  else if (stack === want && (crossIdx >= 0 || sqIdx >= 0) && candleOk && volOk) { state = `EMA ${S} CROSS + CANDLE + VOLUME`; pts = 0.95; }
  else if (expanding && candleOk) { state = `${S} EMA EXPANSION + CANDLE`; pts = 0.85; }
  else if (stack === want && (crossIdx >= 0 || sqIdx >= 0) && candleOk) { state = `EMA ${S} CROSS + CANDLE`; pts = 0.75; }
  else if (stack === want && (crossIdx >= 0 || sqIdx >= 0)) { state = `EMA ${S} CROSS`; pts = 0.55; }
  else if (squeezeNow) { state = "EMA SQUEEZE"; pts = 0.4; }
  else if (stack === want) { state = `EMA ${dirB ? "5 > 13 > 26" : "5 < 13 < 26"} (trend aligned)`; pts = 0.45; }
  return { state, pts, e5: r2(e5[n]!), e13: r2(e13[n]!), e26: r2(e26[n]!), spreadPct: +sp(n).toFixed(2), squeeze: squeezeNow, stack: stack as "BULL" | "BEAR" | "MIXED", candleOk, volOk };
}

// ---------- Divergence (4H, RSI + MACD hist) ----------
function divOf(h4: Candle[]) {
  const n = h4.length - 1, cl = h4.map(x => x.c), R = rsiSeries(cl, 14), M = macd(cl).hist;
  const pv = pivots(h4, 3, n + 1);
  const lows = pv.lo.filter(p => p.i > n - 60).slice(-2), highs = pv.hi.filter(p => p.i > n - 60).slice(-2);
  const fmtD = (i: number) => new Date(h4[i]!.t).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
  const res = { type: "None" as "Bullish" | "Bearish" | "None", indicator: "—", points: "—", status: "—" };
  if (lows.length === 2 && lows[1]!.p < lows[0]!.p) {
    const ind = R[lows[1]!.i]! > R[lows[0]!.i]! ? "RSI" : M[lows[1]!.i]! > M[lows[0]!.i]! ? "MACD" : null;
    if (ind) return { type: "Bullish" as const, indicator: ind, points: `Price LL ${r2(lows[0]!.p)} (${fmtD(lows[0]!.i)}) → ${r2(lows[1]!.p)} (${fmtD(lows[1]!.i)}); ${ind} higher low`, status: cl[n]! > h4[lows[1]!.i]!.h ? "Confirmed (price above divergence candle high)" : "Unconfirmed" };
  }
  if (highs.length === 2 && highs[1]!.p > highs[0]!.p) {
    const ind = R[highs[1]!.i]! < R[highs[0]!.i]! ? "RSI" : M[highs[1]!.i]! < M[highs[0]!.i]! ? "MACD" : null;
    if (ind) return { type: "Bearish" as const, indicator: ind, points: `Price HH ${r2(highs[0]!.p)} (${fmtD(highs[0]!.i)}) → ${r2(highs[1]!.p)} (${fmtD(highs[1]!.i)}); ${ind} lower high`, status: cl[n]! < h4[highs[1]!.i]!.l ? "Confirmed (price below divergence candle low)" : "Unconfirmed" };
  }
  return res;
}

// ---------- Chart patterns (daily) ----------
function patternOf(d: Candle[], dirB: boolean): { name: string; confidence: number } | null {
  const n = d.length - 1, px = d[n]!.c, pv = pivots(d, 4, n - 1);
  const H = pv.hi.filter(p => p.i > n - 120), L = pv.lo.filter(p => p.i > n - 120);
  if (dirB) {
    if (L.length >= 2) { const a = L[L.length - 2]!, b = L[L.length - 1]!; const neck = Math.max(...d.slice(a.i, b.i + 1).map(x => x.h));
      if (Math.abs(a.p - b.p) / a.p < 0.03 && b.i - a.i >= 8 && px > neck) return { name: "Double Bottom breakout", confidence: 70 }; }
    if (H.length >= 2 && L.length >= 2) { const h1 = H[H.length - 2]!, h2 = H[H.length - 1]!, l1 = L[L.length - 2]!, l2 = L[L.length - 1]!;
      if (Math.abs(h1.p - h2.p) / h1.p < 0.015 && l2.p > l1.p * 1.01) return { name: px > Math.max(h1.p, h2.p) ? "Ascending Triangle breakout" : "Ascending Triangle (forming)", confidence: px > h2.p ? 72 : 55 }; }
    const pole = d.slice(-25, -8), flag = d.slice(-8); if (pole.length && flag.length) {
      const pr = (Math.max(...pole.map(x => x.h)) - Math.min(...pole.map(x => x.l))) / Math.min(...pole.map(x => x.l));
      const fr = (Math.max(...flag.map(x => x.h)) - Math.min(...flag.map(x => x.l))) / px;
      if (pr > 0.12 && fr < pr * 0.45 && pole[pole.length - 1]!.c > pole[0]!.c && px >= Math.max(...flag.slice(0, -1).map(x => x.h))) return { name: "Bull Flag breakout", confidence: 68 }; }
    const box = d.slice(-30, -1), bh = Math.max(...box.map(x => x.h)), bl = Math.min(...box.map(x => x.l));
    if ((bh - bl) / bl < 0.1 && px > bh) return { name: "Rectangle breakout", confidence: 65 };
    if (L.length >= 3 && L[L.length - 1]!.p > L[L.length - 2]!.p && L[L.length - 2]!.p > L[L.length - 3]!.p) return { name: "Higher-low continuation", confidence: 58 };
  } else {
    if (H.length >= 2) { const a = H[H.length - 2]!, b = H[H.length - 1]!; const neck = Math.min(...d.slice(a.i, b.i + 1).map(x => x.l));
      if (Math.abs(a.p - b.p) / a.p < 0.03 && b.i - a.i >= 8 && px < neck) return { name: "Double Top breakdown", confidence: 70 }; }
    if (H.length >= 3) { const [l, h, r] = H.slice(-3) as [typeof H[0], typeof H[0], typeof H[0]];
      if (h.p > l.p * 1.02 && h.p > r.p * 1.02 && Math.abs(l.p - r.p) / l.p < 0.04) { const neck = Math.min(...d.slice(l.i, r.i + 1).map(x => x.l)); if (px < neck) return { name: "Head & Shoulders breakdown", confidence: 70 }; } }
    if (H.length >= 2 && L.length >= 2) { const l1 = L[L.length - 2]!, l2 = L[L.length - 1]!, h1 = H[H.length - 2]!, h2 = H[H.length - 1]!;
      if (Math.abs(l1.p - l2.p) / l1.p < 0.015 && h2.p < h1.p * 0.99) return { name: px < Math.min(l1.p, l2.p) ? "Descending Triangle breakdown" : "Descending Triangle (forming)", confidence: px < l2.p ? 72 : 55 }; }
    const box = d.slice(-30, -1), bh = Math.max(...box.map(x => x.h)), bl = Math.min(...box.map(x => x.l));
    if ((bh - bl) / bl < 0.1 && px < bl) return { name: "Rectangle breakdown", confidence: 65 };
  }
  return null;
}

export function gradeOf(s: number) { return s >= 80 ? "HIGH-CONVICTION SETUP" : s >= 70 ? "STRONG SETUP" : s >= 60 ? "DEVELOPING SETUP" : "WATCH / NO CONFIRMATION"; }

export function analyzePti(symbol: string, fno: boolean, daily: Candle[], weekly: Candle[], h4: Candle[], h1: Candle[], cfg: PtiConfig = DEFAULT_PTI_CONFIG): PtiResult | null {
  if (daily.length < 60 || weekly.length < 40 || h4.length < 60) return null;
  const W = cfg.weights;
  const tide = tideOf(weekly), wave = waveOf(daily);
  const td = tideDir(tide.state);
  const wd = wave.k >= 70 || wave.combo.includes("BULLISH") ? 1 : wave.k <= 30 || wave.combo.includes("BEARISH") ? -1 : 0;
  const dirB = td !== 0 ? td > 0 : wd !== 0 ? wd > 0 : last(daily).c >= ema(daily.map(x => x.c), 26).at(-1)!;
  const dir: Dir = dirB ? "BULL" : "BEAR", sg = dirB ? 1 : -1;

  let en = entryOf(h4, dirB, cfg), etf = "4H";
  if (!en.best && h1.length > 60) { const e1 = entryOf(h1, dirB, cfg); if (e1.best) { en = { ...en, best: e1.best, highVol: e1.highVol }; etf = "1H"; } }
  const em = emaOf(h4, dirB, cfg), dv = divOf(h4), pat = patternOf(daily, dirB);
  if (em.state.includes("CROSS") && !en.best && em.candleOk) en = { ...en, best: { type: "EMA MOMENTUM ENTRY", candle: en.lastCandle ?? "Strong close beyond EMA structure", vr: en.lastVr, level: em.e26 } };

  // score
  const tidePts = td * sg > 0 ? (tide.state.includes("STRONG") ? 1 : tide.state.includes("EARLY") ? 0.5 : 0.8) : td === 0 ? 0.2 : 0;
  const wavePts = wd * sg > 0 ? (wave.state.startsWith("STRONG") || wave.transition.includes("TURN") ? 1 : 0.8) : wd === 0 ? 0.35 : 0;
  const rsiPts = dirB ? (wave.rsi >= 60 ? (wave.rsiRising ? 1 : 0.85) : wave.rsiState === "EARLY BULLISH TURN" ? 0.6 : wave.rsi > 50 ? 0.4 : wave.rsi > 40 ? 0.2 : 0)
    : (wave.rsi <= 40 ? (!wave.rsiRising ? 1 : 0.85) : wave.rsiState === "EARLY BEARISH TURN" ? 0.6 : wave.rsi < 50 ? 0.4 : wave.rsi < 60 ? 0.2 : 0);
  const entPts = en.best ? (en.best.type.includes("RETEST") ? 1 : en.best.type.includes("BREAK") || en.best.type.includes("REVERSAL") || en.best.type.includes("REJECTION") ? 0.9 : 0.7) : 0;
  const vr = en.best?.vr ?? en.lastVr;
  const volPts = vr >= cfg.volMult ? 1 : vr >= 1.2 ? 0.6 : vr >= 1 ? 0.3 : 0;
  const divPts = (dv.type === "Bullish" && dirB) || (dv.type === "Bearish" && !dirB) ? (dv.status.startsWith("Confirmed") ? 1 : 0.6) : 0;
  const patPts = pat ? pat.confidence / 100 + (pat.name.includes("forming") ? -0.2 : 0.2) : 0;
  const breakdown = [
    { label: "TIDE (weekly MACD)", pts: tidePts * W.tide, max: W.tide, note: tide.state },
    { label: "WAVE (daily Stoch 14,3,3)", pts: wavePts * W.wave, max: W.wave, note: `${wave.state} · %K ${wave.k}` },
    { label: "Daily RSI 14", pts: rsiPts * W.rsi, max: W.rsi, note: `${wave.rsiState} · ${wave.rsi}` },
    { label: `${etf} entry structure`, pts: entPts * W.entry, max: W.entry, note: en.best ? `${en.best.type} · ${en.best.candle}` : "No structural entry yet" },
    { label: "4H EMA 5/13/26", pts: em.pts * W.ema, max: W.ema, note: em.state },
    { label: "Volume", pts: volPts * W.volume, max: W.volume, note: `${vr.toFixed(2)}× 20-bar avg` },
    { label: "4H divergence", pts: divPts * W.divergence, max: W.divergence, note: dv.type === "None" ? "None" : `${dv.type} (${dv.indicator})` },
    { label: "Chart pattern", pts: Math.min(1, Math.max(0, patPts)) * W.pattern, max: W.pattern, note: pat?.name ?? "None detected" },
  ].map(b => ({ ...b, pts: +b.pts.toFixed(1) }));
  const tot = Object.values(W).reduce((a, b) => a + b, 0) || 100;
  const score = Math.round((breakdown.reduce((a, b) => a + b.pts, 0) / tot) * 100);

  // conflict + context
  const emaDir = em.stack === "BULL" ? 1 : em.stack === "BEAR" ? -1 : 0;
  let conflict: string | null = null;
  if (td * sg > 0 && (wd * sg < 0 || emaDir * sg < 0)) conflict = `${dirB ? "BULLISH" : "BEARISH"} TREND — ENTRY NOT CONFIRMED`;
  if (td !== 0 && wd === -td && emaDir === -td) conflict = "COUNTER-TREND EARLY REVERSAL";

  // plan
  const px = last(h4).c, A = en.A;
  const lvl = en.best?.level ?? px;
  const entryLo = dirB ? Math.min(lvl, px) : Math.min(px, lvl), entryHi = dirB ? Math.max(lvl, px) : Math.max(px, lvl);
  let invalidation = dirB ? (en.support ? en.support[0] - 0.25 * A : Math.min(...h4.slice(-10).map(x => x.l)) - 0.25 * A)
    : (en.resistance ? en.resistance[1] + 0.25 * A : Math.max(...h4.slice(-10).map(x => x.h)) + 0.25 * A);
  if (en.best && (en.best.type.includes("BREAK") || en.best.type.includes("RETEST"))) invalidation = lvl - sg * A;
  if (Math.abs(px - invalidation) < 0.6 * A) invalidation = px - sg * A;
  // Targets are measured from the actionable edge of the entry zone, not the
  // latest candle close. T1 uses a nearby structural level only when it lies
  // before 2R; T2 is always the farther 2R objective.
  const entryRef = dirB ? entryHi : entryLo;
  const risk = Math.abs(entryRef - invalidation);
  const oneR = entryRef + sg * risk;
  const twoR = entryRef + sg * 2 * risk;
  const structural = dirB ? en.resistance?.[0] : en.support?.[1];
  const structuralR = structural == null ? 0 : (structural - entryRef) * sg / (risk || 1);
  const target = structural != null && structuralR >= 0.5 && structuralR < 2 ? structural : oneR;
  const rr = Math.abs(target - entryRef) / (risk || 1);

  const confirmedEma = em.candleOk && (em.state.includes("CROSS") || em.state.includes("EXPANSION"));
  const brokeInval = dirB ? last(daily).c < invalidation && em.stack === "BEAR" : last(daily).c > invalidation && em.stack === "BULL";
  let action: Action;
  if (brokeInval || (td * sg < 0 && wd * sg < 0 && emaDir * sg < 0)) action = "INVALIDATED";
  else if (!conflict && td * sg > 0 && confirmedEma && en.best && vr >= 1.2 && score >= 70) action = "ENTER / CONFIRMED";
  else if (conflict?.includes("ENTRY NOT CONFIRMED") || (td * sg > 0 && !confirmedEma)) action = "WAIT FOR CONFIRMATION";
  else if (score >= 60 || em.state === "EMA SQUEEZE") action = "DEVELOPING";
  else action = "WATCHLIST";

  const D = dirB ? "BULLISH" : "BEARISH";
  const context = conflict ?? (score >= 80 && action === "ENTER / CONFIRMED" ? `HIGH-CONVICTION ${D} POSITIONAL SETUP` : `${D} POSITIONAL SETUP`);
  const confirmation = [en.best ? `${etf} ${en.best.type.toLowerCase()} with ${en.best.candle.toLowerCase()}` : null, em.state !== "NO EMA CONFIRMATION" ? `4H ${em.state}` : null, vr >= cfg.volMult ? `volume ${vr.toFixed(1)}×` : null].filter(Boolean).join(" · ") || "Not yet confirmed";

  const reasons = [
    `TIDE: ${tide.note} (MACD ${tide.macd} vs signal ${tide.signal}, histogram ${tide.histPrev} → ${tide.hist}).`,
    `WAVE: Stochastic %K ${wave.k} / %D ${wave.d} — ${wave.state}${wave.transition !== "—" ? `, ${wave.transition}` : ""}. RSI ${wave.rsi} — ${wave.rsiState}.`,
    wave.combo !== "—" ? `WAVE + RSI: ${wave.combo}.` : "WAVE + RSI: no combined high-conviction reading.",
    en.best ? `ENTRY (${etf}): ${en.best.type} at ${r2(en.best.level)} with ${en.best.candle}, volume ${en.best.vr.toFixed(2)}×.` : "ENTRY: no significant candle at a structural level in the last 3 completed 4H/1H candles.",
    `EMA (4H): ${em.state}; 5/13/26 = ${em.e5} / ${em.e13} / ${em.e26}, spread ${em.spreadPct}% (squeeze < ${cfg.squeezePct}%).`,
    dv.type !== "None" ? `DIVERGENCE: ${dv.type} on ${dv.indicator} — ${dv.points}. ${dv.status}. Not an entry on its own.` : "DIVERGENCE: none on 4H RSI/MACD.",
    pat ? `PATTERN: ${pat.name} (confidence ${pat.confidence}).` : "PATTERN: none forced.",
    conflict ? `CONFLICT: ${conflict} — timeframes disagree; do not treat as normal continuation.` : "No timeframe conflict.",
  ];

  return {
    symbol, fno, direction: dir, price: r2(px),
    tide: { state: tide.state, macd: tide.macd, signal: tide.signal, hist: tide.hist, histPrev: tide.histPrev, note: tide.note, series: tide.series },
    wave: { state: wave.state, k: wave.k, d: wave.d, transition: wave.transition, rsi: wave.rsi, rsiState: wave.rsiState, combo: wave.combo },
    entry: { type: en.best?.type ?? "NONE", tf: etf, support: en.support, resistance: en.resistance, candle: en.best?.candle ?? en.lastCandle ?? "—", volRatio: +vr.toFixed(2), highVol: vr >= cfg.volMult && !!en.best },
    emaS: { state: em.state, e5: em.e5, e13: em.e13, e26: em.e26, spreadPct: em.spreadPct, squeeze: em.squeeze, stack: em.stack },
    divergence: dv, pattern: pat, context, conflict, action, score, grade: gradeOf(score), breakdown,
    plan: { entryLo: r2(entryLo), entryHi: r2(entryHi), invalidation: r2(invalidation), target: r2(target), t2: r2(twoR), rr: +rr.toFixed(2), confirmation },
    reasons, asOf: last(h4).t,
    chartEvidence: buildPtiChartEvidence(daily, h4, pat, dv),
  };
}

/** Outcome tracking after a remembered signal, from daily candles. */
export function outcomeOf(daily: Candle[], at: number, price: number, dir: Dir, invalidation: number) {
  const after = daily.filter(c => c.t > at);
  const sg = dir === "BULL" ? 1 : -1;
  const ret = (k: number) => (after.length >= k ? +(((after[k - 1]!.c - price) / price) * 100 * sg).toFixed(2) : null);
  let hi = -Infinity, lo = Infinity, mfe = 0, mae = 0, tMfe = 0, inval = false;
  after.forEach((c, i) => {
    hi = Math.max(hi, c.h); lo = Math.min(lo, c.l);
    const fav = sg > 0 ? (c.h - price) / price : (price - c.l) / price, adv = sg > 0 ? (price - c.l) / price : (c.h - price) / price;
    if (fav > mfe) { mfe = fav; tMfe = i + 1; } mae = Math.max(mae, adv);
    if ((sg > 0 && c.c < invalidation) || (sg < 0 && c.c > invalidation)) inval = true;
  });
  return {
    r1: ret(1), r3: ret(3), r5: ret(5), r10: ret(10), r20: ret(20), r1m: ret(21), r3m: ret(63),
    now: after.length ? +(((last(after).c - price) / price) * 100 * sg).toFixed(2) : null,
    mfe: +(mfe * 100).toFixed(2), mae: +(mae * 100).toFixed(2), high: after.length ? r2(hi) : null, low: after.length ? r2(lo) : null,
    daysToMfe: tMfe, invalidated: inval, sessions: after.length,
  };
}
export type Outcome = ReturnType<typeof outcomeOf>;
