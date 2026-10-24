/**
 * ASK ANALYST — pure single-stock research engine. Completed candles only; every number is derived from
 * supplied FYERS data. Nothing here is a forecast guarantee — scenarios are conditional on stated levels.
 */
import { ema, macd, rsiSeries, stochastic, type Candle } from "./indicators";
import { optionBuildupSummary, type OptionBuildupInput } from "./aa-buildup";

export type Bias = "BULLISH" | "BEARISH" | "NEUTRAL";
export type Fut = { symbol: string; ltp: number | null; chp: number | null; oi: number | null; pdoi: number | null; volume: number | null; basis: number | null; basisPct: number | null; oiChgPct: number | null; buildup: string; read: string } | null;
export type Opt = { expiry: string; pcr: number | null; callWall: number | null; putWall: number | null; callWriting: number | null; putWriting: number | null; read: string; rows: { strike: number; ceOi: number; peOi: number; ceChg: number; peChg: number }[]; buildup: ReturnType<typeof optionBuildupSummary>; expiryTs?: string | null; premiums?: { strike: number; type: "CE" | "PE"; ltp: number }[] } | null;
export type Level = { label: string; price: number; kind: "support" | "resistance" | "trigger" | "invalidation" | "target" };

export type AaReport = {
  coverage?: { exchange: string; fy: string; kind: "Index" | "F&O" | "Non-F&O"; asOf: string; dailyBars: number; weeklyBars: number; futures: string; options: string };
  symbol: string; name: string; asOf: number; price: number; ltp: number | null; chgPct: number | null;
  regime: string; bias: Bias; riskLevel: "LOW" | "MODERATE" | "HIGH";
  daily: { trend: string; structure: string; supports: number[]; resistances: number[]; notes: string[] };
  weekly: { trend: string; structure: string; regime: string; notes: string[] };
  tech: { score: number; bias: Bias; rows: { name: string; value: string; signal: Bias }[] };
  futures: Fut; options: Opt;
  relative: { r20: number; nifty20: number | null; label: string };
  bull: { case: string[]; confirm: number; targets: number[]; invalidation: number };
  bear: { case: string[]; confirm: number; targets: number[]; invalidation: number };
  levels: Level[];
  conflicts: string[];
  confidence: { score: number; parts: { label: string; pts: number; max: number }[] };
  tradeability: { intraday: string; positional: string; options: string; investment: string };
  watch: string[];
  chart: { daily: Candle[]; weekly: Candle[] };
  indicators: { rsiD: number; rsiW: number; macdHist: number; stochK: number; atr: number; atrPct: number; volRatio: number; e20: number; e50: number; e200: number; bbWidth: number };
};

const r2 = (v: number) => +v.toFixed(2);
const last = <T,>(a: T[]) => a[a.length - 1]!;
function atr(c: Candle[], n = 14) {
  const s = c.slice(-n - 1); let t = 0;
  for (let i = 1; i < s.length; i++) t += Math.max(s[i]!.h - s[i]!.l, Math.abs(s[i]!.h - s[i - 1]!.c), Math.abs(s[i]!.l - s[i - 1]!.c));
  return t / Math.max(1, s.length - 1);
}
/** Confirmed swing pivots (k bars each side) — no look-ahead beyond confirmed bars. */
function pivots(c: Candle[], k = 3) {
  const hi: { i: number; p: number }[] = [], lo: { i: number; p: number }[] = [];
  for (let i = k; i < c.length - k; i++) {
    const w = c.slice(i - k, i + k + 1);
    if (c[i]!.h === Math.max(...w.map(x => x.h))) hi.push({ i, p: c[i]!.h });
    if (c[i]!.l === Math.min(...w.map(x => x.l))) lo.push({ i, p: c[i]!.l });
  }
  return { hi, lo };
}
function structure(c: Candle[], k: number) {
  const { hi, lo } = pivots(c, k);
  const h = hi.slice(-2), l = lo.slice(-2);
  if (h.length < 2 || l.length < 2) return { label: "Insufficient swings", hi, lo };
  const hh = h[1]!.p > h[0]!.p, hl = l[1]!.p > l[0]!.p;
  const label = hh && hl ? "Higher highs & higher lows" : !hh && !hl ? "Lower highs & lower lows" : hh ? "Higher high but lower low (expanding)" : "Lower high but higher low (contracting)";
  return { label, hi, lo };
}
function trendOf(close: number, e20: number, e50: number, e200: number) {
  if (close > e20 && e20 > e50 && e50 > e200) return { t: "Strong uptrend", b: "BULLISH" as Bias };
  if (close > e50 && e50 > e200) return { t: "Uptrend", b: "BULLISH" as Bias };
  if (close < e20 && e20 < e50 && e50 < e200) return { t: "Strong downtrend", b: "BEARISH" as Bias };
  if (close < e50 && e50 < e200) return { t: "Downtrend", b: "BEARISH" as Bias };
  return { t: "Sideways / transition", b: "NEUTRAL" as Bias };
}

export function analyzeStock(input: {
  symbol: string; name: string; daily: Candle[]; weekly: Candle[]; nifty: Candle[];
  ltp: number | null; chgPct: number | null;
  fut: { symbol: string; ltp: number | null; chp: number | null; oi: number | null; pdoi: number | null; volume: number | null } | null;
  chain: { expiry: string; expiryTs?: string | null; rows: (OptionBuildupInput & { ltp?: number })[] } | null;
}): AaReport | null {
  const { daily: d, weekly: w } = input;
  if (d.length < 60 || w.length < 20) return null;
  const cl = d.map(x => x.c), close = last(cl), spot = input.ltp ?? close;
  const e20 = last(ema(cl, 20)), e50 = last(ema(cl, 50)), e200 = d.length >= 200 ? last(ema(cl, 200)) : last(ema(cl, Math.min(100, d.length - 1)));
  const rsiD = last(rsiSeries(cl, 14)), m = macd(cl), hist = last(m.hist), histPrev = m.hist[m.hist.length - 2] ?? hist;
  const st = stochastic(d), k = last(st.k);
  const a = atr(d), atrPct = (a / close) * 100;
  const avgV = d.slice(-21, -1).reduce((s, x) => s + x.v, 0) / 20, volRatio = avgV > 0 ? last(d).v / avgV : 1;
  const sl20 = cl.slice(-20), mean = sl20.reduce((s, v) => s + v, 0) / 20, sd = Math.sqrt(sl20.reduce((s, v) => s + (v - mean) ** 2, 0) / 20), bbWidth = (4 * sd / mean) * 100;
  const wc = w.map(x => x.c), we20 = last(ema(wc, 20)), we50 = last(ema(wc, Math.min(50, w.length - 1))), rsiW = last(rsiSeries(wc, 14)), wHist = last(macd(wc).hist);

  const dT = trendOf(close, e20, e50, e200), dS = structure(d.slice(-120), 3);
  const wT = close > we20 && we20 > we50 ? { t: "Weekly uptrend", b: "BULLISH" as Bias } : close < we20 && we20 < we50 ? { t: "Weekly downtrend", b: "BEARISH" as Bias } : { t: "Weekly range", b: "NEUTRAL" as Bias };
  const wS = structure(w.slice(-60), 2);
  const supports = [...new Set(dS.lo.map(x => r2(x.p)).filter(p => p < spot))].sort((x, y) => y - x).slice(0, 3);
  const resistances = [...new Set(dS.hi.map(x => r2(x.p)).filter(p => p > spot))].sort((x, y) => x - y).slice(0, 3);
  const s1 = supports[0] ?? r2(spot - 2 * a), r1 = resistances[0] ?? r2(spot + 2 * a);

  const sig = (cond: boolean | null, neg: boolean): Bias => (cond ? "BULLISH" : neg ? "BEARISH" : "NEUTRAL");
  const rows = [
    { name: "EMA 20/50/200 stack", value: `${r2(e20)} / ${r2(e50)} / ${r2(e200)}`, signal: dT.b },
    { name: "Price vs 200 EMA", value: `${(((close - e200) / e200) * 100).toFixed(1)}%`, signal: sig(close > e200, close < e200) },
    { name: "Daily RSI 14", value: rsiD.toFixed(1), signal: sig(rsiD >= 55, rsiD <= 45) },
    { name: "Weekly RSI 14", value: rsiW.toFixed(1), signal: sig(rsiW >= 55, rsiW <= 45) },
    { name: "Daily MACD histogram", value: `${hist.toFixed(2)} (${hist > histPrev ? "rising" : "falling"})`, signal: sig(hist > 0 && hist >= histPrev, hist < 0 && hist <= histPrev) },
    { name: "Weekly MACD histogram", value: wHist.toFixed(2), signal: sig(wHist > 0, wHist < 0) },
    { name: "Stochastic %K", value: k.toFixed(1), signal: sig(k >= 60 && k < 90, k <= 40 && k > 10) },
    { name: "Volume vs 20-day avg", value: `${volRatio.toFixed(2)}×`, signal: volRatio >= 1.3 ? (last(d).c >= last(d).o ? "BULLISH" : "BEARISH") : "NEUTRAL" as Bias },
    { name: "Bollinger width", value: `${bbWidth.toFixed(1)}%`, signal: "NEUTRAL" as Bias },
    { name: "ATR 14", value: `${r2(a)} (${atrPct.toFixed(1)}%)`, signal: "NEUTRAL" as Bias },
  ];
  const bullN = rows.filter(r => r.signal === "BULLISH").length, bearN = rows.filter(r => r.signal === "BEARISH").length;
  const score = Math.round(50 + ((bullN - bearN) / rows.length) * 50);
  const techBias: Bias = score >= 60 ? "BULLISH" : score <= 40 ? "BEARISH" : "NEUTRAL";

  // Futures
  let futures: Fut = null;
  if (input.fut && input.fut.ltp) {
    const f = input.fut, basis = r2(f.ltp! - spot), oiChgPct = f.oi != null && f.pdoi ? r2(((f.oi - f.pdoi) / f.pdoi) * 100) : null;
    const pUp = (f.chp ?? input.chgPct ?? 0) > 0, oiUp = oiChgPct != null ? oiChgPct > 0 : null;
    const buildup = oiUp == null ? "OI change unavailable" : pUp && oiUp ? "Long build-up" : !pUp && oiUp ? "Short build-up" : pUp && !oiUp ? "Short covering" : "Long unwinding";
    const read = ({ "Long build-up": "Fresh longs being added — supports the up-move.", "Short build-up": "Fresh shorts being added — supports the down-move.", "Short covering": "Shorts exiting — rally may be less durable than fresh buying.", "Long unwinding": "Longs exiting — weakness from profit-taking, not necessarily fresh shorts." } as Record<string, string>)[buildup] ?? "No OI change data from Fyers.";
    futures = { ...f, basis, basisPct: r2((basis / spot) * 100), oiChgPct, buildup, read };
  }
  // Options
  let options: Opt = null;
  if (input.chain && input.chain.rows.length) {
    const by = new Map<number, { strike: number; ceOi: number; peOi: number; ceChg: number; peChg: number }>();
    for (const r of input.chain.rows) {
      const x = by.get(r.strike) ?? { strike: r.strike, ceOi: 0, peOi: 0, ceChg: 0, peChg: 0 };
      if (r.type === "CE") { x.ceOi += r.oi ?? 0; x.ceChg += r.oiChg ?? 0; } else { x.peOi += r.oi ?? 0; x.peChg += r.oiChg ?? 0; }
      by.set(r.strike, x);
    }
    const rs = [...by.values()].sort((x, y) => x.strike - y.strike);
    const ce = rs.reduce((s, r) => s + r.ceOi, 0), pe = rs.reduce((s, r) => s + r.peOi, 0);
    const above = rs.filter(r => r.strike >= spot), below = rs.filter(r => r.strike <= spot);
    const callWall = above.length ? above.reduce((m, r) => (r.ceOi > m.ceOi ? r : m)).strike : null;
    const putWall = below.length ? below.reduce((m, r) => (r.peOi > m.peOi ? r : m)).strike : null;
    const callWriting = above.length ? above.reduce((m, r) => (r.ceChg > m.ceChg ? r : m)).strike : null;
    const putWriting = below.length ? below.reduce((m, r) => (r.peChg > m.peChg ? r : m)).strike : null;
    const pcr = ce > 0 ? r2(pe / ce) : null;
    const read = pcr == null ? "No OI data." : pcr >= 1.2 ? `Put writers dominate (PCR ${pcr}) — option sellers expect support near ${putWall}.` : pcr <= 0.7 ? `Call writers dominate (PCR ${pcr}) — option sellers expect a cap near ${callWall}.` : `Balanced positioning (PCR ${pcr}) — range between ${putWall} and ${callWall} likely respected by option sellers.`;
    options = { expiry: input.chain.expiry, pcr, callWall, putWall, callWriting, putWriting, read, rows: rs, buildup: optionBuildupSummary(input.chain.rows), expiryTs: input.chain.expiryTs ?? null, premiums: input.chain.rows.filter(r => (r.ltp ?? 0) > 0).map(r => ({ strike: r.strike, type: r.type, ltp: r.ltp! })) };
  }
  // Relative strength
  const r20 = r2(((close - cl[cl.length - 21]!) / cl[cl.length - 21]!) * 100);
  const nc = input.nifty.map(x => x.c), nifty20 = nc.length > 21 ? r2(((last(nc) - nc[nc.length - 21]!) / nc[nc.length - 21]!) * 100) : null;
  const relLabel = nifty20 == null ? "NIFTY data unavailable" : r20 - nifty20 > 2 ? `Outperforming NIFTY by ${(r20 - nifty20).toFixed(1)} pts (20 days)` : r20 - nifty20 < -2 ? `Underperforming NIFTY by ${(nifty20 - r20).toFixed(1)} pts (20 days)` : "In line with NIFTY (20 days)";

  // Regime & bias
  const votes = [dT.b, wT.b, techBias, futures?.buildup === "Long build-up" || futures?.buildup === "Short covering" ? "BULLISH" : futures?.buildup === "Short build-up" || futures?.buildup === "Long unwinding" ? "BEARISH" : "NEUTRAL"];
  const bv = votes.filter(v => v === "BULLISH").length, sv = votes.filter(v => v === "BEARISH").length;
  const bias: Bias = bv >= 3 ? "BULLISH" : sv >= 3 ? "BEARISH" : bv > sv && bv >= 2 ? "BULLISH" : sv > bv && sv >= 2 ? "BEARISH" : "NEUTRAL";
  const regime = bias === "BULLISH" ? (wT.b === "BULLISH" && dT.b === "BULLISH" ? "TRENDING BULLISH" : "BULLISH — MIXED TIMEFRAMES")
    : bias === "BEARISH" ? (wT.b === "BEARISH" && dT.b === "BEARISH" ? "TRENDING BEARISH" : "BEARISH — MIXED TIMEFRAMES")
    : bbWidth < 6 ? "COMPRESSION / RANGE — BREAKOUT PENDING" : "RANGE-BOUND / TRANSITION";
  const riskLevel = atrPct > 3.5 ? "HIGH" : atrPct > 2 ? "MODERATE" : "LOW";

  // Conflicts
  const conflicts: string[] = [];
  if (dT.b !== "NEUTRAL" && wT.b !== "NEUTRAL" && dT.b !== wT.b) conflicts.push(`Daily is ${dT.b.toLowerCase()} while weekly is ${wT.b.toLowerCase()} — counter-trend move on the lower timeframe.`);
  if (futures && techBias === "BULLISH" && futures.buildup === "Short build-up") conflicts.push("Technicals are positive but futures show short build-up.");
  if (futures && techBias === "BEARISH" && futures.buildup === "Long build-up") conflicts.push("Technicals are negative but futures show long build-up.");
  if (rsiD > 75) conflicts.push(`Daily RSI ${rsiD.toFixed(0)} is overbought — trend strong but extended.`);
  if (rsiD < 25) conflicts.push(`Daily RSI ${rsiD.toFixed(0)} is oversold — trend weak but stretched.`);
  if (options?.callWall && bias === "BULLISH" && options.callWall - spot < a) conflicts.push(`Heavy call OI at ${options.callWall} sits less than 1 ATR above price.`);

  // Scenarios
  const bullConfirm = r1, bearConfirm = s1;
  const bull = { confirm: bullConfirm, targets: [resistances[1] ?? r2(bullConfirm + 1.5 * a), resistances[2] ?? r2(bullConfirm + 3 * a)], invalidation: s1,
    case: [`Daily close above ₹${bullConfirm} (nearest resistance) confirms continuation.`, `Holding above the 20 EMA ₹${r2(e20)} keeps short-term momentum intact.`, options?.putWall ? `Put writers defending ${options.putWall} add a floor.` : "", futures?.buildup === "Long build-up" ? "Futures long build-up supports buyers." : ""].filter(Boolean) };
  const bear = { confirm: bearConfirm, targets: [supports[1] ?? r2(bearConfirm - 1.5 * a), supports[2] ?? r2(bearConfirm - 3 * a)], invalidation: r1,
    case: [`Daily close below ₹${bearConfirm} (nearest support) confirms weakness.`, `Losing the 50 EMA ₹${r2(e50)} would shift the medium-term structure.`, options?.callWall ? `Call writers capping ${options.callWall} limit upside.` : "", futures?.buildup === "Short build-up" ? "Futures short build-up supports sellers." : ""].filter(Boolean) };
  const levels: Level[] = [
    ...resistances.map((p, i) => ({ label: `R${i + 1}`, price: p, kind: "resistance" as const })),
    ...supports.map((p, i) => ({ label: `S${i + 1}`, price: p, kind: "support" as const })),
    { label: "Bull trigger", price: bullConfirm, kind: "trigger" }, { label: "Bear trigger", price: bearConfirm, kind: "trigger" },
    { label: "20 EMA", price: r2(e20), kind: "support" }, { label: "50 EMA", price: r2(e50), kind: "support" }, { label: "200 EMA", price: r2(e200), kind: "support" },
    ...(options?.callWall ? [{ label: "Call OI wall", price: options.callWall, kind: "resistance" as const }] : []),
    ...(options?.putWall ? [{ label: "Put OI wall", price: options.putWall, kind: "support" as const }] : []),
  ];

  const parts = [
    { label: "Price data completeness", pts: d.length >= 200 ? 25 : 15, max: 25 },
    { label: "Timeframe agreement", pts: dT.b === wT.b ? 25 : dT.b === "NEUTRAL" || wT.b === "NEUTRAL" ? 12 : 5, max: 25 },
    { label: "Indicator agreement", pts: Math.round((Math.max(bullN, bearN) / rows.length) * 20), max: 20 },
    { label: "Derivatives data", pts: (futures ? 8 : 0) + (options ? 7 : 0), max: 15 },
    { label: "Conflict-free", pts: Math.max(0, 15 - conflicts.length * 5), max: 15 },
  ];
  const conf = parts.reduce((s, p) => s + p.pts, 0);
  const tradeability = {
    intraday: atrPct < 1 ? "Low — daily range too narrow for intraday." : volRatio < 0.6 ? "Low — thin volume today." : `Adequate — ATR ${atrPct.toFixed(1)}% gives room; use levels ₹${s1}–₹${r1}.`,
    positional: bias === "NEUTRAL" ? "Wait — no directional edge; trade only a confirmed break of the range." : `${bias === "BULLISH" ? "Long" : "Short"} bias valid while ${bias === "BULLISH" ? `above ₹${s1}` : `below ₹${r1}`}; confirm with a daily close beyond the trigger.`,
    options: !options ? "No option chain (stock may not be in F&O)." : bias === "NEUTRAL" ? "Range-bound — option buying faces theta decay; wait for breakout." : `Directional ${bias === "BULLISH" ? "call" : "put"} buying only after trigger confirmation; ${bias === "BULLISH" ? `call wall ${options.callWall}` : `put wall ${options.putWall}`} is the first hurdle.`,
    investment: wT.b === "BULLISH" && close > e200 ? "Long-term structure healthy (above 200 EMA, weekly uptrend)." : close < e200 ? "Below 200 EMA — long-term structure weak; wait for recovery." : "Long-term structure neutral.",
  };
  const watch = [
    `Daily close above ₹${bullConfirm} or below ₹${bearConfirm}.`,
    `Daily RSI holding ${bias === "BEARISH" ? "below 50" : "above 50"} (now ${rsiD.toFixed(0)}).`,
    futures ? `Futures OI direction (now ${futures.buildup.toLowerCase()}).` : "Volume expansion on any breakout (≥1.5× average).",
    options?.callWall ? `Shift of the call wall (${options.callWall}) or put wall (${options.putWall}).` : `Weekly close relative to the 20-week EMA ₹${r2(we20)}.`,
  ];
  return {
    symbol: input.symbol, name: input.name, asOf: last(d).t, price: r2(close), ltp: input.ltp, chgPct: input.chgPct,
    regime, bias, riskLevel,
    daily: { trend: dT.t, structure: dS.label, supports, resistances, notes: [`Close ₹${r2(close)} vs 20 EMA ₹${r2(e20)}, 50 EMA ₹${r2(e50)}, 200 EMA ₹${r2(e200)}.`, `Last candle volume ${volRatio.toFixed(2)}× the 20-day average.`, `Daily range (ATR) ₹${r2(a)} ≈ ${atrPct.toFixed(1)}%.`] },
    weekly: { trend: wT.t, structure: wS.label, regime: wT.b, notes: [`Weekly RSI ${rsiW.toFixed(0)}, MACD histogram ${wHist > 0 ? "positive" : "negative"}.`, `20-week EMA ₹${r2(we20)}, 50-week EMA ₹${r2(we50)}.`] },
    tech: { score, bias: techBias, rows }, futures, options,
    relative: { r20, nifty20, label: relLabel }, bull, bear, levels, conflicts,
    confidence: { score: conf, parts }, tradeability, watch,
    chart: { daily: d.slice(-120), weekly: w.slice(-60) },
    indicators: { rsiD: r2(rsiD), rsiW: r2(rsiW), macdHist: r2(hist), stochK: r2(k), atr: r2(a), atrPct: r2(atrPct), volRatio: r2(volRatio), e20: r2(e20), e50: r2(e50), e200: r2(e200), bbWidth: r2(bbWidth) },
  };
}
