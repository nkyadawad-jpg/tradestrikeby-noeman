// IndexStrike Intraday engine: 15M direction + 5M trigger on completed candles only. Analysis, not order execution.
import { ema, rsiSeries, macd, type Candle } from "./indicators";

export type IsState = "WATCH" | "DEVELOPING" | "TRIGGERED" | "INVALIDATED" | "NO TRADE";
export type IsOption = { symbol: string; strike: number; type: "CE" | "PE"; tag: string; ltp: number; oi: number | null; oiChg: number | null; volume: number; spreadPct: number | null; liquid: boolean };
export type IsSignal = {
  index: string; bias: "BULLISH" | "BEARISH" | "SIDEWAYS"; regime: string; action: "BUY CALL" | "BUY PUT" | "NO TRADE";
  setup: string; state: IsState; grade: "A+" | "A" | "WATCH" | "NO TRADE"; score: number;
  price: number; ltp: number | null; ltpChg: number | null; entry: number; stop: number; t1: number; t2: number; t3: number | null; rr3: number | null;
  vwap: number; orh: number | null; orl: number | null; pdh: number | null; pdl: number | null;
  rsi5: number; rsi15: number; e: { e5: number; e13: number; e26: number; e20: number; e50: number };
  checks: { label: string; ok: boolean; pts: number }[]; notes: string[]; warnings: string[];
  options: IsOption[]; asOf: number; chart: Candle[];
};

const r2 = (x: number) => +x.toFixed(2);
const istDay = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);

function div(price: number[], osc: number[], bull: boolean) {
  const p = price.slice(-30), o = osc.slice(-30), h = 15; if (p.length < 30) return false;
  const pick = (a: number[], f: (...x: number[]) => number) => a.indexOf(f(...a));
  if (bull) { const i1 = pick(p.slice(0, h), Math.min), i2 = h + pick(p.slice(h), Math.min); return p[i2]! < p[i1]! && o[i2]! > o[i1]!; }
  const i1 = pick(p.slice(0, h), Math.max), i2 = h + pick(p.slice(h), Math.max); return p[i2]! > p[i1]! && o[i2]! < o[i1]!;
}

export function analyzeIndex(index: string, c5: Candle[], c15: Candle[]): IsSignal | null {
  if (c5.length < 60 || c15.length < 60) return null;
  const n5 = c5.length - 1, n15 = c15.length - 1, last = c5[n5]!;
  const cl5 = c5.map(x => x.c), cl15 = c15.map(x => x.c);
  const E = (a: number[], p: number) => ema(a, p);
  const f = { e5: E(cl5, 5), e13: E(cl5, 13), e26: E(cl5, 26), e20: E(cl5, 20), e50: E(cl5, 50) };
  const h20 = E(cl15, 20)[n15]!, h50 = E(cl15, 50)[n15]!, h5 = E(cl15, 5)[n15]!, h13 = E(cl15, 13)[n15]!, h26 = E(cl15, 26)[n15]!;
  const rsi5 = rsiSeries(cl5), rsi15 = rsiSeries(cl15), m5 = macd(cl5);
  const hc = cl15[n15]!;
  const bias = hc > h20 && h20 > h50 && h5 > h13 ? "BULLISH" : hc < h20 && h20 < h50 && h5 < h13 ? "BEARISH" : "SIDEWAYS";
  const regime = bias !== "SIDEWAYS" ? bias : (h5 > h13) !== (h13 > h26) ? "TRANSITION" : "SIDEWAYS";

  // Session levels
  const today = istDay(last.t), sess = c5.filter(x => istDay(x.t) === today);
  const prevDays = [...new Set(c5.map(x => istDay(x.t)))].filter(d => d < today);
  const prev = prevDays.length ? c5.filter(x => istDay(x.t) === prevDays[prevDays.length - 1]) : [];
  const pdh = prev.length ? Math.max(...prev.map(x => x.h)) : null, pdl = prev.length ? Math.min(...prev.map(x => x.l)) : null;
  const or = sess.slice(0, 3), orh = or.length === 3 ? Math.max(...or.map(x => x.h)) : null, orl = or.length === 3 ? Math.min(...or.map(x => x.l)) : null;
  const hasVol = sess.some(x => x.v > 0);
  let pv = 0, vv = 0; for (const x of sess) { const w = hasVol ? x.v : 1; pv += ((x.h + x.l + x.c) / 3) * w; vv += w; }
  const vwap = vv ? pv / vv : last.c;
  const vols = c5.slice(-21, -1).map(x => x.v), avgV = vols.reduce((a, b) => a + b, 0) / (vols.length || 1);

  const bull = bias === "BULLISH" || (bias === "SIDEWAYS" && last.c > vwap);
  const sg = bull ? 1 : -1, gt = (a: number, b: number) => (bull ? a > b : a < b);
  const at = (s: number[]) => s[n5]!;
  const structure = gt(at(f.e20), at(f.e50)) && gt(last.c, at(f.e20));
  const momentum = gt(at(f.e5), at(f.e13)) && gt(at(f.e13), at(f.e26));
  let retest = false, cross = false;
  for (let i = n5 - 4; i <= n5; i++) {
    const touched = bull ? c5[i]!.l <= f.e20[i]! * 1.0008 : c5[i]!.h >= f.e20[i]! * 0.9992;
    if (touched && gt(last.c, at(f.e20))) retest = true;
    if (!gt(f.e5[i - 1]!, f.e13[i - 1]!) && gt(f.e5[i]!, f.e13[i]!)) cross = true;
  }
  const swing = bull ? Math.max(...c5.slice(-13, -1).map(x => x.h)) : Math.min(...c5.slice(-13, -1).map(x => x.l));
  const breakout = gt(last.c, swing);
  const rsiOk = bull ? rsi5[n5]! >= 52 && rsi5[n5]! <= 75 : rsi5[n5]! <= 48 && rsi5[n5]! >= 25;
  const rsiDiv = div(cl5, rsi5, bull), macdDiv = div(cl5, m5.hist, bull);
  const macdOk = gt(m5.macd[n5]!, m5.signal[n5]!) && gt(m5.hist[n5]!, m5.hist[n5 - 1]!);
  const vwapOk = gt(last.c, vwap);
  const volOk = hasVol && avgV > 0 && last.v >= 1.2 * avgV;
  const paOk = bull ? last.c > last.o && last.c >= last.l + 0.6 * (last.h - last.l) : last.c < last.o && last.c <= last.h - 0.6 * (last.h - last.l);

  // Stop from 5M structure, targets 1R/2R/3R; T3 only if not blocked by opposing level
  const lows = c5.slice(-7).map(x => x.l), highs = c5.slice(-7).map(x => x.h);
  const entry = last.c;
  let stop = bull ? Math.min(...lows) : Math.max(...highs);
  const minRisk = entry * 0.0006; if (Math.abs(entry - stop) < minRisk) stop = entry - sg * minRisk;
  const risk = Math.abs(entry - stop);
  const t1 = entry + sg * risk, t2 = entry + sg * 2 * risk;
  const opp = [pdh, pdl, orh, orl].filter((x): x is number => x != null).filter(x => gt(x, entry));
  const block = opp.length ? (bull ? Math.min(...opp) : Math.max(...opp)) : null;
  const room = block != null ? Math.abs(block - entry) / risk : Infinity;
  const t3 = room >= 3 || block == null ? entry + sg * 3 * risk : null;
  const rrOk = room >= 1;

  const checks = [
    { label: `15M trend structure (${bias.toLowerCase()})`, ok: bias !== "SIDEWAYS", pts: 15 },
    { label: "5M 20/50 EMA structure", ok: structure, pts: 15 },
    { label: "5M 5/13/26 EMA momentum", ok: momentum, pts: 15 },
    { label: retest ? "20 EMA retest" : breakout ? "EMA momentum breakout" : cross ? "Fresh 5/13 crossover" : "EMA retest / breakout", ok: retest || breakout || cross, pts: 10 },
    { label: `RSI confirmation${rsiDiv ? " + divergence" : ""}`, ok: rsiOk || rsiDiv, pts: 10 },
    { label: `MACD confirmation${macdDiv ? " + divergence" : ""}`, ok: macdOk || macdDiv, pts: 10 },
    { label: `Price ${bull ? "above" : "below"} VWAP`, ok: vwapOk, pts: 5 },
    { label: hasVol ? "Volume ≥ 1.2× avg" : "Volume (not published for index)", ok: volOk, pts: 10 },
    { label: "Strong confirming candle", ok: paOk, pts: 5 },
    { label: "Room for ≥ 1:1 before next level", ok: rrOk, pts: 5 },
  ];
  const maxPts = hasVol ? 100 : 90;
  const score = Math.round((checks.reduce((s, x) => s + (x.ok ? x.pts : 0), 0) / maxPts) * 100);
  const grade = score >= 85 ? "A+" : score >= 75 ? "A" : score >= 65 ? "WATCH" : "NO TRADE";

  const warnings: string[] = [];
  if (!hasVol) warnings.push("Index volume is not published by the exchange — score rescaled without volume.");
  if (bias === "SIDEWAYS") warnings.push("15M trend is sideways — no clear higher-timeframe direction.");
  if (!rrOk) warnings.push(`Next ${bull ? "resistance" : "support"} ${block?.toFixed(2)} is closer than 1R — poor risk/reward.`);
  if (!t3) warnings.push("Target 3 omitted — next level blocks a 1:3 move.");
  const notrade = bias === "SIDEWAYS" || !rrOk || grade === "NO TRADE";
  const triggered = (retest || breakout || cross) && momentum && structure;
  const invalid = bull ? last.c < at(f.e50) : last.c > at(f.e50);
  const state: IsState = notrade ? "NO TRADE" : invalid ? "INVALIDATED" : triggered ? "TRIGGERED" : momentum || structure ? "DEVELOPING" : "WATCH";
  const setup = retest ? "EMA Retest Continuation" : breakout ? "EMA Momentum Breakout" : cross ? "EMA Crossover" : rsiDiv || macdDiv ? "Divergence" : "Trend watch";
  const notes = checks.filter(x => x.ok).map(x => x.label);
  if (orh != null && orl != null) notes.push(last.c > orh ? "Above opening range high" : last.c < orl ? "Below opening range low" : "Inside opening range");

  return {
    index, bias, regime, action: notrade ? "NO TRADE" : bull ? "BUY CALL" : "BUY PUT", setup, state, grade: notrade ? "NO TRADE" : grade, score,
    price: r2(last.c), ltp: null, ltpChg: null, entry: r2(entry), stop: r2(stop), t1: r2(t1), t2: r2(t2), t3: t3 == null ? null : r2(t3),
    rr3: t3 == null ? null : 3, vwap: r2(vwap), orh, orl, pdh, pdl, rsi5: +rsi5[n5]!.toFixed(1), rsi15: +rsi15[n15]!.toFixed(1),
    e: { e5: r2(at(f.e5)), e13: r2(at(f.e13)), e26: r2(at(f.e26)), e20: r2(at(f.e20)), e50: r2(at(f.e50)) },
    checks, notes, warnings, options: [], asOf: last.t, chart: c5.slice(-60),
  };
}
