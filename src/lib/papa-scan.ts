/** PAPA setup detection: Bollinger Band challenge, ADX/DI, RSI, trendline break, BKT/BKP.
 *  Pure math — client-safe, no browser or node APIs. */

import { rsiSeries, type Candle } from "./indicators";

export type PapaPattern = "AAA" | "TLBO" | "TLBD" | "BKT" | "BKP";
export type PapaBias = "bull" | "bear";
export type SetupKind = "Momentum Setup" | "Swing Setup";

export type PapaHit = {
  symbol: string;
  name: string;
  price: number;
  changePct: number;
  bias: PapaBias;
  setup: SetupKind;
  patterns: PapaPattern[];
  rsi: number;
  adx: number;
  plusDi: number;
  minusDi: number;
  bb: "BBC-U" | "BBC-D" | "inside";
  bbUpper: number;
  bbLower: number;
  volRatio: number;
  triggers: string[];
  asOf: number;
};

function sma(v: number[], p: number): number[] {
  const out: number[] = new Array(v.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    sum += v[i]!;
    if (i >= p) sum -= v[i - p]!;
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

/** Bollinger Bands (20, 2). */
export function bollinger(closes: number[], period = 20, mult = 2) {
  const mid = sma(closes, period);
  const upper: number[] = new Array(closes.length).fill(NaN);
  const lower: number[] = new Array(closes.length).fill(NaN);
  for (let i = period - 1; i < closes.length; i++) {
    const slice = closes.slice(i - period + 1, i + 1);
    const m = mid[i]!;
    const varc = slice.reduce((a, b) => a + (b - m) ** 2, 0) / period;
    const sd = Math.sqrt(varc);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { mid, upper, lower };
}

/** Wilder ADX with +DI / -DI. */
export function adxDi(candles: Candle[], period = 14) {
  const n = candles.length;
  const tr: number[] = [0], plusDm: number[] = [0], minusDm: number[] = [0];
  for (let i = 1; i < n; i++) {
    const c = candles[i]!, p = candles[i - 1]!;
    tr.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
    const up = c.h - p.h, dn = p.l - c.l;
    plusDm.push(up > dn && up > 0 ? up : 0);
    minusDm.push(dn > up && dn > 0 ? dn : 0);
  }
  const wilder = (v: number[]) => {
    const out: number[] = new Array(n).fill(NaN);
    let acc = v.slice(1, period + 1).reduce((a, b) => a + b, 0);
    out[period] = acc;
    for (let i = period + 1; i < n; i++) {
      acc = acc - acc / period + v[i]!;
      out[i] = acc;
    }
    return out;
  };
  const atr = wilder(tr), pdm = wilder(plusDm), mdm = wilder(minusDm);
  const pdi: number[] = new Array(n).fill(NaN), mdi: number[] = new Array(n).fill(NaN), dx: number[] = new Array(n).fill(NaN);
  for (let i = period; i < n; i++) {
    if (!atr[i]) continue;
    pdi[i] = (pdm[i]! / atr[i]!) * 100;
    mdi[i] = (mdm[i]! / atr[i]!) * 100;
    const sum = pdi[i]! + mdi[i]!;
    dx[i] = sum ? (Math.abs(pdi[i]! - mdi[i]!) / sum) * 100 : 0;
  }
  const adx: number[] = new Array(n).fill(NaN);
  const start = period * 2;
  if (n > start) {
    let a = dx.slice(period, start).filter(Number.isFinite).reduce((x, y) => x + y, 0) / period;
    adx[start - 1] = a;
    for (let i = start; i < n; i++) {
      if (!Number.isFinite(dx[i]!)) continue;
      a = (a * (period - 1) + dx[i]!) / period;
      adx[i] = a;
    }
  }
  return { adx, plusDi: pdi, minusDi: mdi };
}

/** Pivot highs/lows over a lookback, then a straight line through the last two pivots. */
function trendlineValue(candles: Candle[], mode: "high" | "low", look = 45, left = 2) {
  const n = candles.length;
  const from = Math.max(left, n - look);
  const pivots: { i: number; v: number }[] = [];
  for (let i = from; i < n - left; i++) {
    const c = candles[i]!;
    let ok = true;
    for (let k = 1; k <= left; k++) {
      const a = candles[i - k]!, b = candles[i + k]!;
      if (mode === "high" ? c.h < a.h || c.h < b.h : c.l > a.l || c.l > b.l) { ok = false; break; }
    }
    if (ok) pivots.push({ i, v: mode === "high" ? c.h : c.l });
  }
  if (pivots.length < 2) return null;
  const p1 = pivots[pivots.length - 2]!, p2 = pivots[pivots.length - 1]!;
  if (p2.i === p1.i) return null;
  const slope = (p2.v - p1.v) / (p2.i - p1.i);
  const at = (i: number) => p2.v + slope * (i - p2.i);
  return { at, slope };
}

/** Detect PAPA setups on the latest daily candle. Returns null when nothing qualifies. */
export function detectPapa(
  symbol: string,
  name: string,
  candles: Candle[],
  asOf: number,
): PapaHit | null {
  const n = candles.length;
  if (n < 60) return null;
  const c = candles[n - 1]!, p = candles[n - 2]!;
  const closes = candles.map(x => x.c);

  const bb = bollinger(closes);
  const upper = bb.upper[n - 1]!, lower = bb.lower[n - 1]!;
  const { adx, plusDi, minusDi } = adxDi(candles);
  const adxV = +(adx[n - 1] ?? 0).toFixed(1);
  const pdi = +(plusDi[n - 1] ?? 0).toFixed(1);
  const mdi = +(minusDi[n - 1] ?? 0).toFixed(1);
  const rsiArr = rsiSeries(closes);
  const rsi = +(rsiArr[n - 1] ?? 50).toFixed(1);

  const vols = candles.map(x => x.v).filter(v => v > 0).slice(-20);
  const avgVol = vols.reduce((a, b) => a + b, 0) / (vols.length || 1);
  const volRatio = avgVol ? +(c.v / avgVol).toFixed(2) : 0;

  const bbcU = Number.isFinite(upper) && c.h >= upper;
  const bbcD = Number.isFinite(lower) && c.l <= lower;
  const bbStatus: PapaHit["bb"] = bbcU ? "BBC-U" : bbcD ? "BBC-D" : "inside";

  const weakTrend = adxV < 15;
  const adxBull = weakTrend || pdi > mdi;
  const adxBear = weakTrend || pdi < mdi;

  const patterns: PapaPattern[] = [];
  const triggers: string[] = [];
  let bias: PapaBias | null = null;
  let momentum = false, swing = false;

  // AAA / Ungali — BB challenge + ADX DI alignment + RSI zone
  if (bbcU && adxBull && rsi > 40) {
    patterns.push("AAA");
    bias = "bull";
    momentum = true;
    triggers.push(`BBC-U at ${upper.toFixed(2)} + ${weakTrend ? `ADX ${adxV} weak (skipped)` : `+DI ${pdi} > -DI ${mdi}`} + RSI ${rsi}${rsi > 60 ? " (strong)" : ""}`);
  } else if (bbcD && adxBear && rsi < 60) {
    patterns.push("AAA");
    bias = "bear";
    momentum = true;
    triggers.push(`BBC-D at ${lower.toFixed(2)} + ${weakTrend ? `ADX ${adxV} weak (skipped)` : `-DI ${mdi} > +DI ${pdi}`} + RSI ${rsi}${rsi < 40 ? " (strong)" : ""}`);
  }

  // Trendline breakout / breakdown, confirmed by BB challenge + AAA alignment
  const tlHigh = trendlineValue(candles, "high");
  const tlLow = trendlineValue(candles, "low");
  if (tlHigh) {
    const now = tlHigh.at(n - 1), prev = tlHigh.at(n - 2);
    if (c.c > now && p.c <= prev && adxBull && rsi > 40) {
      patterns.push("TLBO");
      bias = "bull";
      momentum = true;
      triggers.push(`Close ${c.c.toFixed(2)} broke falling trendline ${now.toFixed(2)}${bbcU ? " with BBC-U" : ""}`);
    }
  }
  if (tlLow) {
    const now = tlLow.at(n - 1), prev = tlLow.at(n - 2);
    if (c.c < now && p.c >= prev && adxBear && rsi < 60) {
      patterns.push("TLBD");
      bias = "bear";
      momentum = true;
      triggers.push(`Close ${c.c.toFixed(2)} broke rising trendline ${now.toFixed(2)}${bbcD ? " with BBC-D" : ""}`);
    }
  }

  // BKP — bullish counter-attack / double bottom: gap-down filled, high-volume shakeout, RSI > 40
  const gapDown = c.o < p.l;
  const gapUp = c.o > p.h;
  const heavy = volRatio >= 1.5;
  if (gapDown && c.c >= p.l && heavy && rsi > 40) {
    patterns.push("BKP");
    bias = "bull";
    swing = true;
    triggers.push(`Gap-down filled, shakeout on ${volRatio}× volume, RSI ${rsi} → double-bottom counter-attack`);
  }
  if (gapUp && c.c <= p.h && heavy && rsi < 60) {
    patterns.push("BKT");
    bias = "bear";
    swing = true;
    triggers.push(`Gap-up filled, distribution on ${volRatio}× volume, RSI ${rsi} → double-top counter-attack`);
  }

  // BB challenge failure = reversal swing (candle pokes the band and closes back inside)
  if (bbcU && c.c < upper && c.c < c.o && rsi < 60) {
    if (!patterns.includes("BKT")) patterns.push("BKT");
    bias = bias === "bull" ? bias : "bear";
    swing = true;
    triggers.push(`Upper band challenge failed — closed back inside ${upper.toFixed(2)} at resistance`);
  }
  if (bbcD && c.c > lower && c.c > c.o && rsi > 40) {
    if (!patterns.includes("BKP")) patterns.push("BKP");
    bias = bias === "bear" ? bias : "bull";
    swing = true;
    triggers.push(`Lower band challenge failed — closed back inside ${lower.toFixed(2)} at support`);
  }

  if (patterns.length === 0 || !bias) return null;

  const changePct = p.c ? +(((c.c - p.c) / p.c) * 100).toFixed(2) : 0;
  return {
    symbol,
    name,
    price: +c.c.toFixed(2),
    changePct,
    bias,
    setup: momentum && !swing ? "Momentum Setup" : swing && !momentum ? "Swing Setup" : momentum ? "Momentum Setup" : "Swing Setup",
    patterns: Array.from(new Set(patterns)),
    rsi,
    adx: adxV,
    plusDi: pdi,
    minusDi: mdi,
    bb: bbStatus,
    bbUpper: +upper.toFixed(2),
    bbLower: +lower.toFixed(2),
    volRatio,
    triggers,
    asOf,
  };
}
