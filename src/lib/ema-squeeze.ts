// EMA Squeeze engine: 5/13/26 EMAs compressed + Bollinger Band squeeze → breakout. Completed candles only.
import { ema, type Candle } from "./indicators";

export type SqueezeSignal = {
  symbol: string; fno: boolean; timeframe: string;
  direction: "BULL" | "BEAR"; status: "BREAKOUT" | "ABOUT TO BREAK";
  score: number; price: number; entry: number; stop: number; t1: number; t2: number;
  emaSpreadPct: number; bbWidthPct: number; bbRank: number; volRatio: number;
  bbUpper: number; bbLower: number; e5: number; e13: number; e26: number;
  squeezeBars: number; reasons: string[]; asOf: number;
  ltp?: number | null; ltpChg?: number | null;
};

const r2 = (x: number) => +x.toFixed(2);

function bb(cl: number[], p = 20, k = 2) {
  const up: number[] = [], lo: number[] = [], mid: number[] = [], w: number[] = [];
  for (let i = 0; i < cl.length; i++) {
    if (i < p - 1) { up.push(NaN); lo.push(NaN); mid.push(NaN); w.push(NaN); continue; }
    const s = cl.slice(i - p + 1, i + 1), m = s.reduce((a, b) => a + b, 0) / p;
    const sd = Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / p);
    mid.push(m); up.push(m + k * sd); lo.push(m - k * sd); w.push(m ? (2 * k * sd) / m : 0);
  }
  return { up, lo, mid, w };
}

function atr(c: Candle[], p = 14) {
  let s = 0; const n = c.length;
  for (let i = n - p; i < n; i++) { const a = c[i]!, b = c[i - 1]!; s += Math.max(a.h - a.l, Math.abs(a.h - b.c), Math.abs(a.l - b.c)); }
  return s / p;
}

export function analyzeSqueeze(symbol: string, fno: boolean, tf: string, c: Candle[]): SqueezeSignal | null {
  if (c.length < 80) return null;
  const cl = c.map(x => x.c), n = cl.length - 1, last = c[n]!;
  const e5 = ema(cl, 5), e13 = ema(cl, 13), e26 = ema(cl, 26), B = bb(cl), A = atr(c);
  const spread = (i: number) => (Math.max(e5[i]!, e13[i]!, e26[i]!) - Math.min(e5[i]!, e13[i]!, e26[i]!)) / cl[i]!;
  const tight = (i: number) => spread(i) * cl[i]! <= 0.6 * A;
  const look = Math.min(120, n - 25), ws = B.w.slice(n - look, n + 1).filter(Number.isFinite).sort((a, b) => a - b);
  const rankOf = (i: number) => ws.filter(x => x <= B.w[i]!).length / ws.length; // 0 = tightest
  const bbSq = (i: number) => rankOf(i) <= 0.25;

  // count consecutive squeezed bars ending at n-1 (for breakout) or n (pre-break)
  const run = (end: number) => { let k = 0; for (let i = end; i > end - 30 && tight(i); i--) k++; return k; };
  const vols = c.slice(-21, -1).map(x => x.v), avgV = vols.reduce((a, b) => a + b, 0) / (vols.length || 1);
  const volRatio = avgV ? last.v / avgV : 0;

  let status: SqueezeSignal["status"] | null = null, bull = true, sqBars = 0;
  const upBreak = last.c > B.up[n]! && last.c > Math.max(e5[n]!, e13[n]!, e26[n]!);
  const dnBreak = last.c < B.lo[n]! && last.c < Math.min(e5[n]!, e13[n]!, e26[n]!);
  const prior = run(n - 1);
  if ((upBreak || dnBreak) && prior >= 3 && (bbSq(n - 1) || bbSq(n - 2))) { status = "BREAKOUT"; bull = upBreak; sqBars = prior; }
  else if (tight(n) && bbSq(n) && run(n) >= 3) {
    status = "ABOUT TO BREAK"; sqBars = run(n);
    const slope = e5[n]! - e5[n - 3]!;
    bull = cl[n]! >= B.mid[n]! ? slope >= 0 || cl[n]! > e26[n]! : !(slope < 0 || cl[n]! < e26[n]!);
  }
  if (!status) return null;

  const reasons: string[] = [`5/13/26 EMAs squeezed for ${sqBars} candles (within 0.6× ATR)`, `Bollinger width in tightest ${Math.round(rankOf(status === "BREAKOUT" ? n - 1 : n) * 100)}% of last ${look} candles`];
  let score = 40 + Math.min(20, sqBars * 2) + Math.round((0.25 - Math.min(0.25, rankOf(status === "BREAKOUT" ? n - 1 : n))) * 60);
  const strongCandle = bull ? last.c > last.o && (last.c - last.l) / (last.h - last.l || 1) > 0.6 : last.c < last.o && (last.h - last.c) / (last.h - last.l || 1) > 0.6;
  if (status === "BREAKOUT") { score += 10; reasons.push(`Close ${bull ? "above upper" : "below lower"} Bollinger Band — breakout confirmed`); }
  else reasons.push(`Price coiling ${bull ? "above" : "below"} BB middle — ${bull ? "bullish" : "bearish"} bias, wait for close ${bull ? "above" : "below"} ${r2(bull ? B.up[n]! : B.lo[n]!)}`);
  if (volRatio >= 1.5) { score += 8; reasons.push(`Volume ${volRatio.toFixed(1)}× average`); }
  if (strongCandle) { score += 5; reasons.push("Strong candle close in direction"); }
  score = Math.min(100, score);

  const entry = status === "BREAKOUT" ? last.c : bull ? B.up[n]! : B.lo[n]!;
  const box = c.slice(-Math.max(3, sqBars) - 1);
  let stop = bull ? Math.min(...box.map(x => x.l), e26[n]!) : Math.max(...box.map(x => x.h), e26[n]!);
  if (Math.abs(entry - stop) < 0.5 * A) stop = entry + (bull ? -A : A);
  const risk = Math.abs(entry - stop), sg = bull ? 1 : -1;
  return {
    symbol, fno, timeframe: tf, direction: bull ? "BULL" : "BEAR", status, score,
    price: r2(last.c), entry: r2(entry), stop: r2(stop), t1: r2(entry + sg * 2 * risk), t2: r2(entry + sg * 3 * risk),
    emaSpreadPct: +(spread(n) * 100).toFixed(2), bbWidthPct: +(B.w[n]! * 100).toFixed(2), bbRank: Math.round(rankOf(n) * 100),
    volRatio: +volRatio.toFixed(2), bbUpper: r2(B.up[n]!), bbLower: r2(B.lo[n]!), e5: r2(e5[n]!), e13: r2(e13[n]!), e26: r2(e26[n]!),
    squeezeBars: sqBars, reasons, asOf: last.t,
  };
}
