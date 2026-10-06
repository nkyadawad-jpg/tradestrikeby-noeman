/** Pure ADX Setup engine: Wilder ADX/+DI/−DI on completed Daily + 1-Hour candles. No data fetching here. */
import type { Candle } from "./indicators";

export type Slope = "Strongly Rising" | "Rising" | "Flat" | "Falling" | "Strongly Falling";
export type Regime = "Choppy" | "Transition" | "Trending" | "Extreme";
export type AdxState = "TREND STARTING" | "TREND CONTINUING" | "EXTREME TREND — DO NOT FADE" | "EXHAUSTION WATCH" | "POTENTIAL REVERSAL" | "TRANSITION" | "CHOPPY / NO TREND";
export type Setup = "Bullish Trend Buildup" | "Bearish Trend Buildup" | "Trend Continuation" | "Extreme Trend" | "Exhaustion Watch" | "Potential Reversal" | "Choppy / Sideways" | "Transition";

export type TfRead = {
  adx: number; plusDi: number; minusDi: number; adxPrev: number; adxHistory: number[];
  slope: Slope; regime: Regime; dir: "BULL" | "BEAR"; sep: number;
  plusRising: boolean; minusRising: boolean; cross: "BULL" | "BEAR" | null;
  peak50: boolean; price: "Bullish" | "Bearish" | "Mixed"; volume: "Expanding" | "Normal" | "Contracting";
  structureBreak: boolean; lastT: number;
};

export type AdxResult = {
  symbol: string; fno: boolean; isIndex?: boolean; ltp: number | null; ltpChg: number | null; close: number;
  daily: TfRead; h1: TfRead; direction: "BULL" | "BEAR" | "NEUTRAL";
  state: AdxState; setup: Setup; alignment: string; reversalStage: number; reversalLabel: string;
  alignmentScore: number; strengthScore: number; doNotFade: boolean; exhaustion: boolean;
  reasons: string[]; dataTime: number;
};

export function wilderAdx(c: Candle[], n = 14) {
  const len = c.length, adx = new Array<number>(len).fill(NaN), pdi = adx.slice(), mdi = adx.slice();
  if (len < n * 2 + 2) return { adx, pdi, mdi };
  let tr = 0, pd = 0, md = 0; const dx: number[] = new Array(len).fill(NaN);
  for (let i = 1; i < len; i++) {
    const up = c[i].h - c[i - 1].h, dn = c[i - 1].l - c[i].l;
    const p = up > dn && up > 0 ? up : 0, m = dn > up && dn > 0 ? dn : 0;
    const t = Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
    if (i <= n) { tr += t; pd += p; md += m; } else { tr = tr - tr / n + t; pd = pd - pd / n + p; md = md - md / n + m; }
    if (i >= n && tr > 0) {
      pdi[i] = (100 * pd) / tr; mdi[i] = (100 * md) / tr;
      const s = pdi[i] + mdi[i]; dx[i] = s ? (100 * Math.abs(pdi[i] - mdi[i])) / s : 0;
    }
  }
  let sum = 0;
  for (let i = n; i < len; i++) {
    if (i < 2 * n) { sum += dx[i]; if (i === 2 * n - 1) adx[i] = sum / n; }
    else adx[i] = (adx[i - 1] * (n - 1) + dx[i]) / n;
  }
  return { adx, pdi, mdi };
}

function slopeOf(a: number[], i: number): Slope {
  const s1 = a[i] - a[i - 1], s3 = (a[i] - a[i - 3]) / 3;
  const up3 = a[i] > a[i - 1] && a[i - 1] > a[i - 2] && a[i - 2] > a[i - 3];
  const dn3 = a[i] < a[i - 1] && a[i - 1] < a[i - 2] && a[i - 2] < a[i - 3];
  if (up3 && s3 >= 1) return "Strongly Rising";
  if (dn3 && s3 <= -1) return "Strongly Falling";
  if (s1 > 0.25 && s3 > 0) return "Rising";
  if (s1 < -0.25 && s3 < 0) return "Falling";
  return "Flat";
}
const regimeOf = (x: number): Regime => (x < 20 ? "Choppy" : x < 22 ? "Transition" : x <= 50 ? "Trending" : "Extreme");
export const rising = (s: Slope) => s === "Rising" || s === "Strongly Rising";
export const falling = (s: Slope) => s === "Falling" || s === "Strongly Falling";

export function readTf(c: Candle[], n = 14): TfRead | null {
  const { adx, pdi, mdi } = wilderAdx(c, n), i = c.length - 1;
  if (i < 25 || !Number.isFinite(adx[i]) || !Number.isFinite(adx[i - 4])) return null;
  const r = (v: number) => +v.toFixed(1);
  const dir = pdi[i] >= mdi[i] ? "BULL" : "BEAR";
  let cross: TfRead["cross"] = null;
  for (let k = i - 2; k <= i; k++) if (Number.isFinite(pdi[k - 1])) {
    if (pdi[k - 1] <= mdi[k - 1] && pdi[k] > mdi[k]) cross = "BULL";
    if (pdi[k - 1] >= mdi[k - 1] && pdi[k] < mdi[k]) cross = "BEAR";
  }
  const peak50 = adx.slice(Math.max(0, i - 15), i + 1).some(v => v > 50);
  // price structure: last 10 vs prior 10 bars
  const a = c.slice(-10), b = c.slice(-20, -10);
  const hh = Math.max(...a.map(x => x.h)) > Math.max(...b.map(x => x.h)), hl = Math.min(...a.map(x => x.l)) > Math.min(...b.map(x => x.l));
  const lh = !hh && Math.max(...a.map(x => x.h)) < Math.max(...b.map(x => x.h)), ll = Math.min(...a.map(x => x.l)) < Math.min(...b.map(x => x.l));
  const price = hh && hl ? "Bullish" : lh && ll ? "Bearish" : "Mixed";
  const v5 = c.slice(-5).reduce((s, x) => s + x.v, 0) / 5, v20 = c.slice(-25, -5).reduce((s, x) => s + x.v, 0) / 20;
  const volume = !v20 ? "Normal" : v5 > v20 * 1.3 ? "Expanding" : v5 < v20 * 0.75 ? "Contracting" : "Normal";
  const prior = c.slice(-11, -1), last = c[i];
  const structureBreak = dir === "BULL" ? last.c < Math.min(...prior.map(x => x.l)) : last.c > Math.max(...prior.map(x => x.h));
  return {
    adx: r(adx[i]), plusDi: r(pdi[i]), minusDi: r(mdi[i]), adxPrev: r(adx[i - 1]), adxHistory: [adx[i - 3], adx[i - 2], adx[i - 1], adx[i]].map(r),
    slope: slopeOf(adx, i), regime: regimeOf(adx[i]), dir, sep: r(Math.abs(pdi[i] - mdi[i])),
    plusRising: pdi[i] > pdi[i - 2], minusRising: mdi[i] > mdi[i - 2], cross, peak50, price, volume, structureBreak, lastT: last.t,
  };
}

/** Reversal ladder: 1 ADX>50 → 2 ADX declining → 3 DI dominance weakens → 4 opposite DI strengthens/crosses → 5 price structure break. */
function reversalStage(d: TfRead, dPrevSep: number) {
  if (!d.peak50) return 0;
  let s = 1;
  if (!falling(d.slope) && d.adx < d.adxPrev === false) return s;
  s = 2;
  if (!(d.sep < dPrevSep || d.cross)) return s;
  s = 3;
  const oppStrong = d.cross != null || (d.dir === "BULL" ? d.minusRising && !d.plusRising : d.plusRising && !d.minusRising);
  if (!oppStrong) return s;
  s = 4;
  if (d.structureBreak || (d.dir === "BULL" ? d.price === "Bearish" : d.price === "Bullish")) s = 5;
  return s;
}
const STAGE_LABEL = ["—", "Stage 1 — Extreme trend strength", "Stage 2 — Exhaustion watch", "Stage 3 — DI dominance weakening", "Stage 4 — Potential reversal", "Stage 5 — Structure break, reversal confirmation improving"];

function alignmentOf(d: TfRead, h: TfRead) {
  const dt = d.regime === "Trending" || d.regime === "Extreme", ht = h.regime === "Trending" || h.regime === "Extreme";
  if (!dt && ht) return "SHORTER-TF TREND INSIDE WEAK HTF";
  if (dt && h.regime === "Choppy") return "HTF TREND / LTF CONSOLIDATION";
  if (!dt) return "BOTH WEAK / NO TREND";
  if (d.dir === "BULL") return h.dir === "BULL" ? "STRONG ALIGNMENT" : "DAILY BULLISH / 1H CORRECTION";
  return h.dir === "BEAR" ? "STRONG BEARISH ALIGNMENT" : "DAILY BEARISH / 1H COUNTER-TREND";
}

export function analyzeAdx(symbol: string, fno: boolean, daily: Candle[], h1: Candle[], period = 14): AdxResult | null {
  const d = readTf(daily, period), h = readTf(h1, period);
  if (!d || !h) return null;
  const prevD = readTf(daily.slice(0, -2), period);
  const stage = reversalStage(d, prevD?.sep ?? d.sep);
  const trendingD = d.adx >= 22;
  const priceAgree = (d.dir === "BULL" && d.price === "Bullish") || (d.dir === "BEAR" && d.price === "Bearish");
  const doNotFade = d.adx > 50 && rising(d.slope) && !d.cross && priceAgree;
  const exhaustion = d.peak50 && stage >= 2;
  let state: AdxState, setup: Setup;
  if (exhaustion && stage >= 4) { state = "POTENTIAL REVERSAL"; setup = "Potential Reversal"; }
  else if (exhaustion) { state = "EXHAUSTION WATCH"; setup = "Exhaustion Watch"; }
  else if (d.adx > 50) { state = "EXTREME TREND — DO NOT FADE"; setup = "Extreme Trend"; }
  else if (d.adx < 20) { state = "CHOPPY / NO TREND"; setup = "Choppy / Sideways"; }
  else if (d.adx < 22) { state = "TRANSITION"; setup = "Transition"; }
  else if (rising(d.slope) && (d.adxHistory[0] < 25 || d.cross)) { state = "TREND STARTING"; setup = d.dir === "BULL" ? "Bullish Trend Buildup" : "Bearish Trend Buildup"; }
  else if (!falling(d.slope)) { state = "TREND CONTINUING"; setup = priceAgree ? "Trend Continuation" : d.dir === "BULL" ? "Bullish Trend Buildup" : "Bearish Trend Buildup"; }
  else { state = "TRANSITION"; setup = "Transition"; }
  const alignment = alignmentOf(d, h);

  // Alignment score (analytical, not probability)
  let as = 0;
  as += d.regime === "Trending" ? 15 : d.regime === "Extreme" ? 12 : d.regime === "Transition" ? 6 : 0;
  as += d.slope === "Strongly Rising" ? 12 : d.slope === "Rising" ? 9 : d.slope === "Flat" ? 4 : 0;
  as += Math.min(10, d.sep / 2);
  as += h.regime === "Trending" || h.regime === "Extreme" ? 10 : h.regime === "Transition" ? 4 : 0;
  as += rising(h.slope) ? 8 : h.slope === "Flat" ? 3 : 0;
  as += Math.min(8, h.sep / 2.5);
  as += d.dir === h.dir ? 17 : 0;
  as += priceAgree ? 10 : d.price === "Mixed" ? 3 : 0;
  as += d.volume === "Expanding" ? 10 : d.volume === "Normal" ? 5 : 0;
  if (exhaustion) as -= 8 + stage * 3;
  const alignmentScore = Math.max(0, Math.min(100, Math.round(as)));

  let ss = Math.min(30, (d.adx / 50) * 30);
  ss += d.slope === "Strongly Rising" ? 20 : d.slope === "Rising" ? 14 : d.slope === "Flat" ? 7 : d.slope === "Falling" ? 3 : 0;
  ss += Math.min(20, d.sep);
  ss += (d.dir === "BULL" ? d.plusRising : d.minusRising) ? 8 : 0;
  ss += d.dir === h.dir ? 12 : 0;
  ss += priceAgree ? 10 : 0;
  const strengthScore = Math.max(0, Math.min(100, Math.round(ss)));

  const reasons: string[] = [];
  reasons.push(`Daily ADX ${d.adxHistory.join(" → ")} (${d.slope}); ${d.regime} regime.`);
  reasons.push(`Daily ${d.dir === "BULL" ? "+DI" : "−DI"} dominant: +DI ${d.plusDi} / −DI ${d.minusDi}, separation ${d.sep}.`);
  reasons.push(`1H ADX ${h.adx} (${h.slope}), ${h.dir === "BULL" ? "+DI" : "−DI"} dominant — ${alignment}.`);
  if (d.cross) reasons.push(`Daily ${d.cross === "BULL" ? "+DI crossed above −DI" : "−DI crossed above +DI"} within the last 3 bars — a directional shift to confirm, not a signal by itself.`);
  reasons.push(`Price structure ${d.price}; volume ${d.volume.toLowerCase()}.`);
  if (doNotFade) reasons.push("ADX above 50 and still rising with DI and price agreeing — do not fade this trend.");
  if (exhaustion) reasons.push(`${STAGE_LABEL[stage]}. A reversal is a candidate only, never guaranteed.`);
  if (rising(d.slope) && !exhaustion) reasons.push("Never go against a rising ADX: respect the prevailing DI direction.");

  const direction = d.adx < 20 ? "NEUTRAL" : d.dir;
  return {
    symbol, fno, ltp: null, ltpChg: null, close: daily[daily.length - 1].c, daily: d, h1: h, direction, state, setup, alignment,
    reversalStage: stage, reversalLabel: STAGE_LABEL[stage], alignmentScore, strengthScore, doNotFade, exhaustion, reasons,
    dataTime: Math.max(d.lastT, h.lastT),
  };
  void trendingD;
}
