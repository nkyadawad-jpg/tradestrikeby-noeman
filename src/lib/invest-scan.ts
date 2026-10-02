/** Investing Intelligence engine — bullish-only, multi-timeframe (Monthly / Weekly / Daily) investment scoring.
 *  Pure functions on real completed candles. No look-ahead: forming weekly/monthly bars are dropped. */
import { ema, rsiSeries, resample, stochastic, type Candle } from "./indicators";

export type Horizon = "3m" | "6m" | "1y" | "lt";
export const HORIZON_LABEL: Record<Horizon, string> = { "3m": "3 Month Momentum", "6m": "6 Month Momentum", "1y": "1 Year Investment", lt: "Long-Term Investment" };

export type IiClass =
  | "STRONG MOMENTUM" | "STRONG ACCUMULATION" | "BREAKOUT MOMENTUM" | "BULLISH PULLBACK"
  | "LONG-TERM TREND LEADER" | "MULTI-TIMEFRAME BULLISH" | "WATCHLIST — EARLY MOMENTUM" | "OVEREXTENDED — WAIT FOR PULLBACK";
export const II_CLASSES: IiClass[] = ["STRONG MOMENTUM", "STRONG ACCUMULATION", "BREAKOUT MOMENTUM", "BULLISH PULLBACK", "LONG-TERM TREND LEADER", "MULTI-TIMEFRAME BULLISH", "WATCHLIST — EARLY MOMENTUM", "OVEREXTENDED — WAIT FOR PULLBACK"];

export type Component = "rsi" | "trend" | "structure" | "rs" | "volume" | "breakout" | "persistence" | "volatility" | "wave";
export const COMPONENT_LABEL: Record<Component, string> = {
  rsi: "RSI Strength", trend: "Trend Alignment", structure: "Price Structure", rs: "Relative Strength", volume: "Volume / Accumulation",
  breakout: "Breakout Quality", persistence: "Momentum Persistence", volatility: "Volatility Quality", wave: "Elliott Wave",
};
/** Weights per horizon (each sums to 100). */
export const WEIGHTS: Record<Horizon, Record<Component, number>> = {
  "3m": { rsi: 18, trend: 12, structure: 12, rs: 15, volume: 13, breakout: 15, persistence: 8, volatility: 7, wave: 0 },
  "6m": { rsi: 15, trend: 17, structure: 13, rs: 15, volume: 13, breakout: 10, persistence: 10, volatility: 7, wave: 0 },
  "1y": { rsi: 12, trend: 20, structure: 13, rs: 15, volume: 12, breakout: 6, persistence: 14, volatility: 8, wave: 0 },
  lt: { rsi: 10, trend: 20, structure: 17, rs: 13, volume: 12, breakout: 3, persistence: 13, volatility: 12, wave: 0 },
};

export type TfSnap = { rsi: number | null; rsiPrev: number | null; e20: number | null; e50: number | null; trend: "Bullish" | "Neutral" | "Bearish"; hhhl: boolean; close: number };

export type IiResult = {
  symbol: string; group: "fno" | "other" | "listed"; horizon: Horizon; price: number; changePct: number; asOf: number;
  monthly: TfSnap; weekly: TfSnap; daily: TfSnap;
  ema: { e20: number; e50: number; e100: number | null; e200: number | null };
  rsiCategory: string; classes: IiClass[]; primary: IiClass;
  returns: { d15: number | null; m1: number | null; m3: number | null; m6: number | null; y1: number | null };
  rs: { m3: number | null; m6: number | null; y1: number | null };
  high52: number; low52: number; distHighPct: number; atrPct: number; maxDd1y: number;
  volRatio: number; accumRatio: number; breakouts: string[];
  score: number; grade: string; breakdown: { k: string; pts: number; max: number; note: string }[];
  why: string[]; risks: string[]; invalidation: number; invalidationNote: string;
  targets: { label: string; value: number }[]; entry: number; entryType: string; entryNote: string;
  closes: number[]; wRsi: number[];
  stochK: number; tradeType: TradeType;
  rsiTrendW: "Rising" | "Falling" | "Flat"; status: IiStatus;
};
export type IiStatus = "NEW MOMENTUM" | "CONTINUING MOMENTUM" | "BULLISH PULLBACK" | "BREAKOUT" | "ACCUMULATION" | "OVEREXTENDED" | "TREND WEAKENING";
export const II_STATUSES: IiStatus[] = ["NEW MOMENTUM", "CONTINUING MOMENTUM", "BULLISH PULLBACK", "BREAKOUT", "ACCUMULATION", "OVEREXTENDED", "TREND WEAKENING"];
export type TradeType = "MOMENTUM BULLISH" | "MOMENTUM BEARISH" | "SWING";
/** Momentum bullish: daily Stoch %K ≥ 70 and RSI ≥ 60; bearish: RSI ≤ 40 and Stoch ≤ 30; otherwise swing. */
export function tradeTypeOf(rsi: number, k: number): TradeType {
  return k >= 70 && rsi >= 60 ? "MOMENTUM BULLISH" : rsi <= 40 && k <= 30 ? "MOMENTUM BEARISH" : "SWING";
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const last = (a: number[]) => { for (let i = a.length - 1; i >= 0; i--) if (Number.isFinite(a[i]!)) return a[i]!; return null; };
const prev = (a: number[]) => { let seen = false; for (let i = a.length - 1; i >= 0; i--) if (Number.isFinite(a[i]!)) { if (seen) return a[i]!; seen = true; } return null; };
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ret = (c: number[], n: number) => (c.length > n ? (c[c.length - 1]! / c[c.length - 1 - n]! - 1) * 100 : null);
const IST = 5.5 * 3600_000;

/** Resample in IST calendar so monthly/weekly buckets align with NSE dates; drop the still-forming bar. */
function htf(daily: Candle[], tf: "weekly" | "monthly", now: number): Candle[] {
  const shifted = daily.map(c => ({ ...c, t: c.t + IST }));
  const out = resample(shifted, tf).map(c => ({ ...c, t: c.t - IST }));
  const nowI = new Date(now + IST), lastC = out[out.length - 1];
  if (lastC) {
    const d = new Date(lastC.t + IST);
    const forming = tf === "monthly"
      ? d.getUTCFullYear() === nowI.getUTCFullYear() && d.getUTCMonth() === nowI.getUTCMonth()
      : sameWeek(d, nowI);
    if (forming) out.pop();
  }
  return out;
}
function sameWeek(a: Date, b: Date) {
  const mon = (d: Date) => { const x = new Date(d); x.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  return mon(a) === mon(b);
}

function hhhl(c: Candle[], k = 3): boolean {
  const hs: number[] = [], ls: number[] = [];
  for (let i = k; i < c.length - k; i++) {
    const w = c.slice(i - k, i + k + 1);
    if (c[i]!.h === Math.max(...w.map(x => x.h))) hs.push(c[i]!.h);
    if (c[i]!.l === Math.min(...w.map(x => x.l))) ls.push(c[i]!.l);
  }
  const H = hs.slice(-2), L = ls.slice(-2);
  return H.length === 2 && L.length === 2 && H[1]! > H[0]! && L[1]! > L[0]!;
}

function snap(c: Candle[]): TfSnap {
  const cl = c.map(x => x.c), rs = rsiSeries(cl, 14);
  const e20 = cl.length >= 20 ? last(ema(cl, 20)) : null, e50 = cl.length >= 50 ? last(ema(cl, 50)) : null;
  const close = cl[cl.length - 1] ?? 0;
  const trend = e20 != null && close > e20 && (e50 == null || e20 > e50) ? "Bullish" : e20 != null && close < e20 && (e50 == null || e20 < e50) ? "Bearish" : "Neutral";
  return { rsi: cl.length > 15 ? r2(last(rs)!) : null, rsiPrev: cl.length > 16 ? r2(prev(rs)!) : null, e20: e20 != null ? r2(e20) : null, e50: e50 != null ? r2(e50) : null, trend, hhhl: hhhl(c, c.length > 60 ? 3 : 2), close };
}

export function analyzeInvest(symbol: string, group: "fno" | "other" | "listed", horizon: Horizon, dailyAll: Candle[], bench: Candle[] | null, now = Date.now()): IiResult | null {
  // Drop today's forming daily bar before 15:30 IST.
  const lc = dailyAll[dailyAll.length - 1];
  let d = dailyAll;
  if (lc) {
    const a = new Date(lc.t + IST), n = new Date(now + IST);
    if (a.toISOString().slice(0, 10) === n.toISOString().slice(0, 10) && n.getUTCHours() * 60 + n.getUTCMinutes() < 15 * 60 + 30) d = dailyAll.slice(0, -1);
  }
  if (d.length < 200) return null;
  const w = htf(d, "weekly", now), m = htf(d, "monthly", now);
  const D = snap(d), W = snap(w), M = snap(m);
  const cl = d.map(x => x.c), price = cl[cl.length - 1]!;
  const e20 = last(ema(cl, 20))!, e50 = last(ema(cl, 50))!, e100 = cl.length >= 100 ? last(ema(cl, 100)) : null, e200 = cl.length >= 200 ? last(ema(cl, 200)) : null;
  const y = d.slice(-252), high52 = Math.max(...y.map(x => x.h)), low52 = Math.min(...y.map(x => x.l));
  const distHighPct = r2((1 - price / high52) * 100);

  // ATR% and drawdown
  let tr = 0; for (let i = d.length - 14; i < d.length; i++) { const c = d[i]!, p = d[i - 1]!; tr += Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)); }
  const atrPct = r2((tr / 14 / price) * 100);
  let peak = 0, maxDd = 0; for (const c of y) { peak = Math.max(peak, c.h); maxDd = Math.max(maxDd, (1 - c.l / peak) * 100); }

  // Volume / accumulation
  const v20 = d.slice(-20).reduce((s, x) => s + x.v, 0) / 20, v50 = d.slice(-50).reduce((s, x) => s + x.v, 0) / 50;
  const volRatio = r2(v20 / (v50 || 1));
  let up = 0, dn = 0; for (let i = d.length - 50; i < d.length; i++) { const c = d[i]!, p = d[i - 1]!; if (c.c > p.c) up += c.v; else if (c.c < p.c) dn += c.v; }
  const accumRatio = r2(up / (dn || 1));

  // Breakouts (close above prior N-bar high within last 5 sessions)
  const breakouts: string[] = [];
  for (const [n, l] of [[20, "20-day"], [50, "50-day"], [100, "100-day"], [250, "52-week high"]] as const) {
    for (let i = d.length - 5; i < d.length; i++) {
      if (i - n < 0) continue;
      const hi = Math.max(...d.slice(i - n, i).map(x => x.h));
      if (d[i]!.c > hi) { breakouts.push(`${l} breakout`); break; }
    }
  }

  const returns = { d15: ret(cl, 15), m1: ret(cl, 21), m3: ret(cl, 63), m6: ret(cl, 126), y1: ret(cl, 250) };
  const bcl = bench?.map(x => x.c) ?? [];
  const rsd = (n: number) => { const a = ret(cl, n), b = ret(bcl, n); return a != null && b != null ? r2(a - b) : null; };
  const rs = { m3: rsd(63), m6: rsd(126), y1: rsd(250) };

  // Bullish-only gate
  const ltBull = e200 != null && price > e200;
  const pullback = ltBull && M.rsi != null && M.rsi > 55 && (D.rsi ?? 0) < 50 && (W.rsi ?? 0) > 50;
  if (!ltBull && !(M.trend === "Bullish" && W.trend !== "Bearish")) return null;

  // RSI category
  const mR = M.rsi ?? 0, wR = W.rsi ?? 0, dR = D.rsi ?? 0;
  let rsiCategory = "No RSI category";
  if (mR > 60 && wR > 60 && dR > 60) rsiCategory = "EXTREME MULTI-TIMEFRAME MOMENTUM";
  else if (mR > 60 && wR > 60 && dR >= 50) rsiCategory = "STRONG ACCUMULATION / EARLY MOMENTUM";
  else if (mR > 55 && wR > 60 && (W.rsiPrev ?? 99) <= 60 && dR > 50) rsiCategory = "WEEKLY MOMENTUM REACCELERATION";
  else if (mR > 60 && wR > 55 && dR >= 40 && dR <= 50) rsiCategory = "RSI PULLBACK SUPPORT";
  else if (dR > 60 && (D.rsiPrev ?? 99) <= 60 && wR > 50) rsiCategory = "RSI BREAKOUT";

  const over = price > e50 * 1.18 || dR > 80 || price > e20 * 1.1;
  const maAlign = e200 != null && e100 != null && price > e20 && e20 > e50 && e50 > e100 && e100 > e200;

  // Component qualities (0..1)
  const q: Record<Component, { v: number; note: string }> = {
    rsi: { v: clamp01(((mR - 50) / 20) * 0.4 + ((wR - 50) / 20) * 0.35 + ((Math.min(dR, 70) - 45) / 20) * 0.25), note: `M ${mR} · W ${wR} · D ${dR}` },
    trend: { v: (maAlign ? 0.5 : price > e50 && e50 > (e200 ?? 0) ? 0.3 : ltBull ? 0.15 : 0) + (W.trend === "Bullish" ? 0.25 : 0) + (M.trend === "Bullish" ? 0.25 : 0), note: `${maAlign ? "Full MA alignment" : "Partial MA alignment"} · W ${W.trend} · M ${M.trend}` },
    structure: { v: (D.hhhl ? 0.3 : 0) + (W.hhhl ? 0.4 : 0) + (M.hhhl ? 0.3 : 0), note: `HH/HL — D ${D.hhhl ? "yes" : "no"} · W ${W.hhhl ? "yes" : "no"} · M ${M.hhhl ? "yes" : "no"}` },
    rs: { v: clamp01(((rs.m3 ?? 0) / 15) * 0.35 + ((rs.m6 ?? 0) / 25) * 0.35 + ((rs.y1 ?? 0) / 40) * 0.3), note: bench ? `vs NIFTY 3M ${rs.m3 ?? "—"}% · 6M ${rs.m6 ?? "—"}% · 1Y ${rs.y1 ?? "—"}%` : "NIFTY benchmark unavailable" },
    volume: { v: clamp01((accumRatio - 0.9) / 0.8) * 0.7 + clamp01((volRatio - 0.9) / 0.6) * 0.3, note: `Up/down volume ${accumRatio} · 20/50 vol ${volRatio}` },
    breakout: { v: clamp01(breakouts.length / 3) * 0.7 + clamp01(1 - distHighPct / 15) * 0.3, note: breakouts.length ? breakouts.join(", ") : `${distHighPct}% below 52-week high` },
    persistence: { v: clamp01(((returns.m3 ?? 0) > 0 ? 0.3 : 0) + ((returns.m6 ?? 0) > 0 ? 0.3 : 0) + ((returns.y1 ?? 0) > 0 ? 0.2 : 0) + (m.slice(-12).filter((x, i, a) => i > 0 && x.c > a[i - 1]!.c).length / 11) * 0.2), note: `Returns 15D ${returns.d15?.toFixed(1) ?? "—"}% · 1M ${returns.m1?.toFixed(1) ?? "—"}% · 3M ${returns.m3?.toFixed(1) ?? "—"}% · 6M ${returns.m6?.toFixed(1) ?? "—"}% · 1Y ${returns.y1?.toFixed(1) ?? "—"}%` },
    volatility: { v: clamp01(1 - (atrPct - 1.5) / 3) * 0.5 + clamp01(1 - (maxDd - 10) / 30) * 0.5, note: `ATR ${atrPct}% · max 1Y drawdown ${maxDd.toFixed(1)}%` },
    wave: { v: 0, note: "Elliott Wave not evaluated in this module (0 weight)" },
  };
  const Wt = WEIGHTS[horizon];
  const breakdown = (Object.keys(q) as Component[]).filter(k => Wt[k] > 0).map(k => ({ k: COMPONENT_LABEL[k], pts: Math.round(q[k].v * Wt[k]), max: Wt[k], note: q[k].note }));
  let score = breakdown.reduce((s, b) => s + b.pts, 0);
  if (over) score = Math.max(0, score - 8);
  const grade = score >= 85 ? "Exceptional" : score >= 75 ? "High-Quality" : score >= 65 ? "Developing" : score >= 50 ? "Watchlist" : "Below threshold";

  const classes: IiClass[] = [];
  if (over) classes.push("OVEREXTENDED — WAIT FOR PULLBACK");
  if (rsiCategory === "EXTREME MULTI-TIMEFRAME MOMENTUM" && !over) classes.push("STRONG MOMENTUM");
  if (breakouts.length && volRatio >= 1.2) classes.push("BREAKOUT MOMENTUM");
  if (accumRatio >= 1.3 && rsiCategory.startsWith("STRONG ACCUMULATION")) classes.push("STRONG ACCUMULATION");
  if (pullback || rsiCategory === "RSI PULLBACK SUPPORT") classes.push("BULLISH PULLBACK");
  if (M.trend === "Bullish" && W.trend === "Bullish" && maAlign && (rs.y1 ?? 0) > 0) classes.push("LONG-TERM TREND LEADER");
  if (M.trend === "Bullish" && W.trend === "Bullish" && D.trend === "Bullish") classes.push("MULTI-TIMEFRAME BULLISH");
  if ((classes as string[]).every(c => c === "OVEREXTENDED — WAIT FOR PULLBACK")) classes.push("WATCHLIST — EARLY MOMENTUM");
  const primary = classes.find(c => c !== "OVEREXTENDED — WAIT FOR PULLBACK") ?? classes[0]!;

  // Invalidation by horizon
  const swingLow = (n: number) => Math.min(...d.slice(-n).map(x => x.l));
  const inv = horizon === "3m" ? { v: Math.min(e50, swingLow(20)), n: "Daily close below 50 EMA / 20-day swing low" }
    : horizon === "6m" ? { v: e100 ?? e50, n: "Daily close below 100 EMA" }
    : horizon === "1y" ? { v: e200 ?? e100 ?? e50, n: "Weekly close below the 200-day EMA" }
    : { v: Math.min(e200 ?? low52, swingLow(126)), n: "Monthly close below 200-day EMA / 6-month swing low" };
  const invalidation = r2(Math.min(inv.v, price * 0.995));

  // Upside reference levels (Fibonacci extensions of the 52-week range)
  const rng = high52 - low52;
  const targets = [
    ...(price < high52 * 0.995 ? [{ label: "52-week high", value: r2(high52) }] : []),
    { label: "Fib 1.272 ext.", value: r2(low52 + rng * 1.272) },
    { label: "Fib 1.618 ext.", value: r2(low52 + rng * 1.618) },
  ].filter(t => t.value > price);

  // Suggested entry
  let entry = price, entryType = "Accumulate near current price", entryNote = "Structure is healthy and price is not stretched.";
  if (over) { entry = r2(e20); entryType = "Wait — buy limit on pullback"; entryNote = `Price is stretched above its averages; wait for a pullback toward the 20 EMA (₹${r2(e20)}).`; }
  else if (breakouts.length) { entryType = "Buy on breakout hold"; entryNote = "Fresh breakout — enter while price holds above the breakout zone."; }
  else if (classes.includes("BULLISH PULLBACK")) { entry = r2(Math.max(price, e50)); entryType = "Accumulate on pullback support"; entryNote = "Pullback within a bullish long-term trend — staggered buying near support."; }

  const why: string[] = [];
  const risks0: string[] = [];
  if (mR > 60) why.push(`Monthly RSI ${mR} is above 60 — long-term momentum is strong.`);
  if (wR > 60) why.push(`Weekly RSI ${wR} is above 60.`);
  if (dR > 50) why.push(`Daily RSI ${dR} is above 50.`);
  if (maAlign) why.push("Price > 20 > 50 > 100 > 200 EMA — full bullish moving-average alignment.");
  if (W.hhhl) why.push("Weekly chart is making higher highs and higher lows.");
  if ((rs.m6 ?? 0) > 0) why.push(`Outperforming NIFTY by ${rs.m6}% over 6 months.`);
  if ((returns.d15 ?? 0) > 0) why.push(`15-day momentum is positive at ${returns.d15!.toFixed(1)}%.`);
  else if (returns.d15 != null) risks0.push(`15-day momentum is negative at ${returns.d15.toFixed(1)}%.`);
  if ((returns.m1 ?? 0) > 0) why.push(`1-month momentum is positive at ${returns.m1!.toFixed(1)}%.`);
  else if (returns.m1 != null) risks0.push(`1-month momentum is negative at ${returns.m1.toFixed(1)}%.`);
  if (accumRatio >= 1.3) why.push(`Up-day volume is ${accumRatio}× down-day volume (accumulation).`);
  breakouts.forEach(b => why.push(`${b} on the daily chart.`));
  const risks: string[] = [...risks0];
  if (over) risks.push("Overextended versus moving averages — risk of a sharp pullback.");
  if (atrPct > 3.5) risks.push(`High volatility (ATR ${atrPct}%).`);
  if (maxDd > 30) risks.push(`Deep drawdown in the last year (${maxDd.toFixed(1)}%).`);
  if (dR > 75) risks.push(`Daily RSI ${dR} is very high.`);
  if ((rs.m3 ?? 0) < 0) risks.push("Underperforming NIFTY over the last 3 months.");
  if (!bench) risks.push("Benchmark unavailable — relative strength not scored.");

  const sk = stochastic(d).k, stochK = r2(sk[sk.length - 1] ?? 50);
  const tradeType = tradeTypeOf(dR, stochK);
  const wRsiFull = rsiSeries(w.map(x => x.c), 14).filter(v => Number.isFinite(v));
  const wRsi = wRsiFull.slice(-60).map(r2);
  // RSI trend quality: direction of weekly RSI over the last 4 completed weeks.
  const w4 = wRsiFull.slice(-4);
  const rsiTrendW: IiResult["rsiTrendW"] = w4.length < 4 ? "Flat" : w4[3]! - w4[0]! >= 2 ? "Rising" : w4[3]! - w4[0]! <= -2 ? "Falling" : "Flat";
  if (rsiTrendW === "Rising") why.push(`Weekly RSI is accelerating (${w4.map(v => Math.round(v)).join(" → ")}).`);
  if (rsiTrendW === "Falling" && wR > 60) risks.push(`Weekly RSI is cooling off (${w4.map(v => Math.round(v)).join(" → ")}) even though still above 60 — not fresh momentum.`);
  const status: IiStatus = over ? "OVEREXTENDED"
    : breakouts.length ? "BREAKOUT"
    : classes.includes("BULLISH PULLBACK") ? "BULLISH PULLBACK"
    : rsiCategory.startsWith("STRONG ACCUMULATION") ? "ACCUMULATION"
    : (rsiCategory === "WEEKLY MOMENTUM REACCELERATION" || rsiCategory === "RSI BREAKOUT" || (rsiTrendW === "Rising" && (W.rsiPrev ?? 99) <= 60)) ? "NEW MOMENTUM"
    : rsiTrendW === "Falling" ? "TREND WEAKENING"
    : "CONTINUING MOMENTUM";
  return {
    symbol, group, horizon, price: r2(price), changePct: r2((price / cl[cl.length - 2]! - 1) * 100), asOf: d[d.length - 1]!.t,
    monthly: M, weekly: W, daily: D, ema: { e20: r2(e20), e50: r2(e50), e100: e100 != null ? r2(e100) : null, e200: e200 != null ? r2(e200) : null },
    rsiCategory, classes, primary, returns, rs, high52: r2(high52), low52: r2(low52), distHighPct, atrPct, maxDd1y: r2(maxDd),
    volRatio, accumRatio, breakouts, score, grade, breakdown, why, risks, invalidation, invalidationNote: inv.n, targets,
    entry: r2(entry), entryType, entryNote, closes: cl.slice(-250).map(r2), wRsi, stochK, tradeType, rsiTrendW, status,
  };
}
