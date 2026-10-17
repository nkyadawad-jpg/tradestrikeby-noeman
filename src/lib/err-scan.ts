// Early Reversal Radar — pure, non-repainting engine.
// Every evaluation at bar i uses only candles 0..i; swing pivots count only once confirmed (p + k <= i).
// Causal indicator series (EMA/RSI/MACD/Wilder ADX/rolling BB/ATR) are computed once and read at index i.
import { ema, rsiSeries, macd, type Candle } from "./indicators";
import { wilderAdx } from "./adx-scan";
import { errCandleEnd } from "./err-candles";
import { armErrTrigger, emptyErrTrigger, stepErrTrigger } from "./err-trigger";

export type Dir = "BULL" | "BEAR";
export type Stage = "NONE" | "EARLY WARNING" | "REVERSAL WATCH" | "STRUCTURE TRIGGERED" | "TRIGGER HELD" | "INVALIDATED" | "EXPIRED";
export type Component = { key: string; label: string; points: number; max: number; available: boolean; evidence: string[]; missing: string[] };
export type DirRead = { dir: Dir; score: number; components: Component[]; trigger: number; invalidation: number; mtf: string; countertrend: boolean; divergence: boolean; weakening: boolean; exhaustion: boolean; emaPending: boolean; ema20: number; ema50: number };
export type ErrEvent = { t: number; stage: Stage; score: number; note: string };
export type ErrSetup = {
  dir: Dir; stage: Stage; score: number; band: string; components: Component[];
  trigger: number | null; invalidation: number; firstSeen: number | null; updated: number;
  events: ErrEvent[]; mtf: string; countertrend: boolean; divergence: boolean; weakening: boolean; exhaustion: boolean; emaPending: boolean; ema20: number; ema50: number; triggerTf: string; triggerTime: number | null; triggerPivotTime: number | null; triggerBeforeEma: boolean | null;
};
export type ReplayStats = { signals: number; hits: number; avgRet: number; avgMfe: number; avgMae: number; triggeredPct: number; ciLow: number; ciHigh: number; horizon: number };
export type ErrResult = {
  symbol: string; kind: "F&O" | "Non-F&O" | "Index"; tf: string; htfTf: string;
  close: number; ltp?: number | null; ltpChg?: number | null; dataTime: number; stale: boolean;
  trend: "Up" | "Down" | "Sideways"; completeness: number; volumeAvailable: boolean;
  adx: number; pdi: number; mdi: number; rsi: number; relVol: number | null;
  supports: number[]; resistances: number[]; elliott: string[];
  bull: ErrSetup; bear: ErrSetup; replay: { bull: ReplayStats; bear: ReplayStats };
  pivots: { i: number; t: number; p: number; hi: boolean }[];
  chart: Candle[]; lowerChart: Candle[];
};

export type ErrConfig = {
  rsiLen: number; volLen: number; pivotK: number; validity: number;
  weights: { div: number; struct: number; exh: number; vol: number; stretch: number; mtf: number; key: number };
  bands: { warn: number; watch: number; high: number };
  replayHorizon: number; costPct: number;
};
export const ERR_DEFAULTS: ErrConfig = {
  rsiLen: 14, volLen: 20, pivotK: 3, validity: 20,
  weights: { div: 20, struct: 25, exh: 10, vol: 15, stretch: 10, mtf: 10, key: 10 },
  bands: { warn: 40, watch: 60, high: 75 },
  replayHorizon: 10, costPct: 0.1,
};

export const bandOf = (s: number, b = ERR_DEFAULTS.bands) =>
  s >= b.high ? "High-Conviction Candidate" : s >= b.watch ? "Reversal Watch" : s >= b.warn ? "Early Warning" : "No meaningful setup";

const r2 = (x: number) => +x.toFixed(2);
const fin = (x: number | undefined): x is number => typeof x === "number" && Number.isFinite(x);

type Ctx = {
  c: Candle[]; cl: number[]; rsi: number[]; ml: number[]; mh: number[]; e20: number[]; e50: number[];
  adx: number[]; pdi: number[]; mdi: number[]; atr: number[]; bbMid: number[]; bbSd: number[];
  hasVol: boolean; piv: { i: number; p: number; hi: boolean }[]; htf: Candle[]; htfE20: number[]; htfE50: number[]; htfRsi: number[];
  htfDur: number; ltfDur: number; cfg: ErrConfig; lower: Candle[]; lowerDur: number; lowerTf: string;
};

function rolling(cl: number[], n: number) {
  const mid = cl.map(() => NaN), sd = cl.map(() => NaN);
  for (let i = n - 1; i < cl.length; i++) {
    let s = 0; for (let j = i - n + 1; j <= i; j++) s += cl[j]!;
    const m = s / n; let v = 0; for (let j = i - n + 1; j <= i; j++) v += (cl[j]! - m) ** 2;
    mid[i] = m; sd[i] = Math.sqrt(v / n);
  }
  return { mid, sd };
}
function atrSeries(c: Candle[], n = 14) {
  const out = c.map(() => NaN); let a = NaN;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(c[i]!.h - c[i]!.l, Math.abs(c[i]!.h - c[i - 1]!.c), Math.abs(c[i]!.l - c[i - 1]!.c));
    a = i < n ? NaN : i === n ? tr : (a * (n - 1) + tr) / n;
    if (i === n) { let s = 0; for (let j = 1; j <= n; j++) s += Math.max(c[j]!.h - c[j]!.l, Math.abs(c[j]!.h - c[j - 1]!.c), Math.abs(c[j]!.l - c[j - 1]!.c)); a = s / n; }
    out[i] = a;
  }
  return out;
}
/** Fractal pivots; the pivot at p is only usable from bar p + k onward. */
export function pivots(c: Candle[], k: number) {
  const out: { i: number; p: number; hi: boolean }[] = [];
  for (let p = k; p < c.length - k; p++) {
    let H = true, L = true;
    for (let j = p - k; j <= p + k; j++) { if (j === p) continue; if (c[j]!.h >= c[p]!.h) H = false; if (c[j]!.l <= c[p]!.l) L = false; }
    if (H) out.push({ i: p, p: c[p]!.h, hi: true });
    if (L) out.push({ i: p, p: c[p]!.l, hi: false });
  }
  return out;
}

export function buildCtx(c: Candle[], htf: Candle[], ltfDur: number, htfDur: number, cfg: ErrConfig = ERR_DEFAULTS, lower: Candle[] = [], lowerDur = 0, lowerTf = "Unavailable"): Ctx {
  const cl = c.map(x => x.c), m = macd(cl), w = wilderAdx(c, 14), bb = rolling(cl, 20), hcl = htf.map(x => x.c);
  return {
    c, cl, rsi: rsiSeries(cl, cfg.rsiLen), ml: m.line, mh: m.hist, e20: ema(cl, 20), e50: ema(cl, 50),
    adx: w.adx, pdi: w.pdi, mdi: w.mdi, atr: atrSeries(c), bbMid: bb.mid, bbSd: bb.sd,
    hasVol: c.some(x => x.v > 0), piv: pivots(c, cfg.pivotK),
    htf, htfE20: ema(hcl, 20), htfE50: ema(hcl, 50), htfRsi: rsiSeries(hcl, 14), htfDur, ltfDur, cfg, lower, lowerDur, lowerTf,
  };
}

/** Score one direction at bar i using only data available at i. */
export function evaluate(x: Ctx, i: number, dir: Dir): DirRead {
  const { c, cl, cfg } = x, W = cfg.weights, bull = dir === "BULL", s = bull ? 1 : -1;
  const conf = x.piv.filter(p => p.i + cfg.pivotK <= i && p.i >= i - 120);
  const lows = conf.filter(p => !p.hi), highs = conf.filter(p => p.hi);
  const ext = bull ? lows : highs, opp = bull ? highs : lows; // pivots at the reversal extreme / for the trigger
  const A = fin(x.atr[i]) ? x.atr[i]! : Math.abs(c[i]!.h - c[i]!.l) || 1;
  const comps: Component[] = [];
  const mk = (key: string, label: string, max: number) => { const o: Component = { key, label, points: 0, max, available: true, evidence: [], missing: [] }; comps.push(o); return o; };
  const better = (a: number, b: number) => (bull ? a > b : a < b), worse = (a: number, b: number) => (bull ? a < b : a > b);

  // A. Divergence — regular divergences score; hidden ones are continuation evidence and score nothing here.
  const dv = mk("div", "Momentum divergence", W.div);
  let oscPts = 0, divergence = false;
  if (ext.length >= 2) {
    const p1 = ext[ext.length - 2]!, p2 = ext[ext.length - 1]!, recent = i - p2.i <= 15;
    const fams: [string, number[], number][] = [["RSI", x.rsi, 0.5], ["MACD line", x.ml, 0.25], ["MACD histogram", x.mh, 0.25]];
    for (const [nm, o, share] of fams) {
      const a = o[p1.i], b = o[p2.i]; if (!fin(a) || !fin(b)) { dv.missing.push(`${nm} unavailable`); continue; }
      if (worse(p2.p, p1.p) && better(b, a)) {
        if (recent) divergence = true;
        const pts = W.div * share * (recent ? 1 : 0.5);
        dv.points += pts; dv.evidence.push(`Regular ${bull ? "bullish" : "bearish"} ${nm} divergence (price ${bull ? "lower low" : "higher high"} ${r2(p1.p)}→${r2(p2.p)}, ${nm} ${r2(a)}→${r2(b)})${recent ? "" : " — aged"}`);
      } else if (better(p2.p, p1.p) && worse(b, a)) dv.evidence.push(`Hidden ${bull ? "bullish" : "bearish"} ${nm} divergence (continuation evidence, 0 pts)`);
    }
  } else { dv.available = false; dv.missing.push("Fewer than two confirmed swing pivots"); }
  oscPts += dv.points;

  // B. Structure — CHOCH, failed breakdown/breakout, first higher-low / lower-high.
  const st = mk("struct", "Market structure", W.struct);
  const lastOpp = opp[opp.length - 1], lastExt = ext[ext.length - 1], prevExt = ext[ext.length - 2], prevOpp = opp[opp.length - 2];
  const priorAgainst = !!(lastOpp && prevOpp && worse(lastOpp.p, prevOpp.p)); // LH (for bull) / HL (for bear)
  if (lastOpp && better(cl[i]!, lastOpp.p) && priorAgainst) { st.points += W.struct * 0.5; st.evidence.push(`Change of character: close ${r2(cl[i]!)} through ${bull ? "lower high" : "higher low"} ${r2(lastOpp.p)}`); }
  else if (lastOpp && better(cl[i]!, lastOpp.p)) { st.points += W.struct * 0.3; st.evidence.push(`Break of structure through swing ${r2(lastOpp.p)}`); }
  if (lastExt) {
    for (let j = Math.max(lastExt.i + 1, i - 4); j <= i; j++) {
      const pierced = bull ? c[j]!.l < lastExt.p : c[j]!.h > lastExt.p;
      if (pierced && better(c[j]!.c, lastExt.p)) { st.points += W.struct * 0.3; st.evidence.push(`Failed ${bull ? "breakdown" : "breakout"} at swing ${r2(lastExt.p)}`); break; }
    }
  }
  if (lastExt && prevExt && better(lastExt.p, prevExt.p)) { st.points += W.struct * 0.2; st.evidence.push(`First ${bull ? "higher low" : "lower high"} ${r2(prevExt.p)}→${r2(lastExt.p)}`); }
  if (!lastOpp || !lastExt) { st.available = false; st.missing.push("Insufficient confirmed swings"); }

  // C. Exhaustion — ADX decline in the opposing DI trend; RSI ROC; MACD histogram turn.
  const ex = mk("exh", "Trend exhaustion", W.exh);
  const ad = x.adx[i], ad3 = x.adx[i - 3], opposingDi = bull ? x.mdi[i]! > x.pdi[i]! : x.pdi[i]! > x.mdi[i]!;
  if (fin(ad) && fin(ad3)) {
    if (opposingDi && ad3 > 25 && ad < ad3) { ex.points += W.exh * 0.4; ex.evidence.push(`ADX falling ${r2(ad3)}→${r2(ad)} while the ${bull ? "bearish" : "bullish"} DI still leads (weakening, not yet reversed)`); }
  } else { ex.available = false; ex.missing.push("ADX unavailable"); }
  const roc = x.rsi[i]! - x.rsi[i - 5]!;
  const adxFading = fin(ad) && fin(ad3) && opposingDi && ad3 > 25 && ad < ad3;
  let exOsc = 0;
  if (fin(roc) && s * roc > 5) { ex.points += W.exh * 0.3; exOsc += W.exh * 0.3; ex.evidence.push(`RSI rate of change ${r2(roc)} over 5 bars`); }
  const h0 = x.mh[i]!, h1 = x.mh[i - 1]!, h2 = x.mh[i - 2]!;
  if (fin(h0) && fin(h2) && worse(h0, 0) && better(h0, h1) && better(h1, h2)) { ex.points += W.exh * 0.3; exOsc += W.exh * 0.3; ex.evidence.push("MACD histogram contracting for 2 bars"); }
  // Correlated-signal cap: oscillator-derived points across A + C limited to the divergence weight + 30% of exhaustion.
  const oscC = exOsc;
  if (oscPts + oscC > W.div + W.exh * 0.3) { const cut = oscPts + oscC - (W.div + W.exh * 0.3); ex.points = Math.max(0, ex.points - cut); ex.evidence.push("Oscillator overlap capped (RSI/MACD family)"); }

  // D. Volume & candle pressure.
  const vc = mk("vol", "Volume & candle pressure", W.vol);
  const k = c[i]!, p = c[i - 1]!, rng = k.h - k.l || 1e-9, body = Math.abs(k.c - k.o);
  const lowW = Math.min(k.o, k.c) - k.l, upW = k.h - Math.max(k.o, k.c), closePos = (k.c - k.l) / rng;
  if (bull ? k.c > k.o && p.c < p.o && k.c >= p.o && k.o <= p.c : k.c < k.o && p.c > p.o && k.c <= p.o && k.o >= p.c) { vc.points += W.vol * 0.35; vc.evidence.push(`${bull ? "Bullish" : "Bearish"} engulfing candle`); }
  if (bull ? lowW >= 2 * body && closePos >= 0.6 : upW >= 2 * body && closePos <= 0.4) { vc.points += W.vol * 0.3; vc.evidence.push(`Rejection wick (${bull ? "lower" : "upper"} wick ${r2((bull ? lowW : upW) / (body || 1e-9))}× body)`); }
  let relVol: number | null = null;
  if (c.slice(Math.max(0, i - cfg.volLen), i + 1).some(z => z.v > 0)) {
    const vs = c.slice(Math.max(0, i - cfg.volLen), i).map(z => z.v), av = vs.reduce((a, b) => a + b, 0) / (vs.length || 1);
    relVol = av ? k.v / av : null;
    if (relVol !== null && relVol >= 1.5 && (bull ? k.c > k.o : k.c < k.o)) { vc.points += W.vol * 0.35; vc.evidence.push(`Volume ${r2(relVol)}× ${cfg.volLen}-bar average on a ${bull ? "bullish" : "bearish"} candle`); }
    else if (relVol !== null && relVol >= 2 && worse(k.c, p.c)) vc.evidence.push(`Exhaustion volume spike ${r2(relVol)}× (context)`);
  } else { vc.available = false; vc.missing.push("Volume not supplied (index) — volume evidence not scored"); }

  // E. Stretch — only counts when other evidence exists (never a standalone reversal).
  const sx = mk("stretch", "Volatility & price stretch", W.stretch);
  const d20 = (cl[i]! - x.e20[i]!) / A, pb = (cl[i]! - (x.bbMid[i]! - 2 * x.bbSd[i]!)) / (4 * x.bbSd[i]! || 1e-9);
  let stretch = 0;
  if (fin(d20) && -s * d20 >= 2) { stretch += 0.5; sx.evidence.push(`Price ${r2(Math.abs(d20))} ATR ${bull ? "below" : "above"} EMA 20`); }
  if (fin(pb)) {
    const pbPrev = (cl[i - 1]! - (x.bbMid[i - 1]! - 2 * x.bbSd[i - 1]!)) / (4 * x.bbSd[i - 1]! || 1e-9);
    if (bull ? pbPrev < 0 && pb >= 0 : pbPrev > 1 && pb <= 1) { stretch += 0.5; sx.evidence.push(`Back inside Bollinger band (%B ${r2(pbPrev)}→${r2(pb)})`); }
  } else { sx.available = false; sx.missing.push("Bollinger unavailable"); }

  // F. Multi-timeframe — only completed higher-timeframe candles.
  const mt = mk("mtf", "Multi-timeframe alignment", W.mtf);
  let hj = -1; for (let j = x.htf.length - 1; j >= 0; j--) if (errCandleEnd(x.htf[j]!.t, x.htfDur) <= errCandleEnd(k.t, x.ltfDur)) { hj = j; break; }
  let mtf = "HTF unavailable", countertrend = false;
  if (hj >= 50 && fin(x.htfE50[hj])) {
    const hc = x.htf[hj]!.c, up = hc > x.htfE20[hj]! && x.htfE20[hj]! > x.htfE50[hj]!, dn = hc < x.htfE20[hj]! && x.htfE20[hj]! < x.htfE50[hj]!;
    const htfDir = up ? "BULL" : dn ? "BEAR" : "FLAT", rRise = x.htfRsi[hj]! - x.htfRsi[hj - 1]!;
    if (htfDir === dir) { mt.points = W.mtf; mtf = `Higher TF ${bull ? "bullish" : "bearish"} — pullback ending in HTF direction`; }
    else if (htfDir === "FLAT") { mt.points = W.mtf * 0.5 + (s * rRise > 0 ? W.mtf * 0.2 : 0); mtf = "Higher TF sideways"; }
    else { countertrend = true; mt.points = s * rRise > 0 ? W.mtf * 0.2 : 0; mtf = `Higher TF still ${bull ? "bearish" : "bullish"} — countertrend warning only`; }
    mt.evidence.push(mtf);
  } else { mt.available = false; mt.missing.push("Not enough completed higher-timeframe candles"); }

  // G. Key levels, Fibonacci, Elliott context.
  const kl = mk("key", "Key level & Elliott context", W.key);
  const win = c.slice(Math.max(0, i - 60), i + 1), hi60 = Math.max(...win.map(z => z.h)), lo60 = Math.min(...win.map(z => z.l));
  const extreme = bull ? lo60 : hi60;
  if (Math.abs(cl[i]! - extreme) <= 1.5 * A) { kl.points += W.key * 0.4; kl.evidence.push(`Within 1.5 ATR of 60-bar ${bull ? "low" : "high"} ${r2(extreme)}`); }
  const ret = bull ? (hi60 - cl[i]!) / (hi60 - lo60 || 1) : (cl[i]! - lo60) / (hi60 - lo60 || 1);
  if (ret >= 0.5 && ret <= 0.786) { kl.points += W.key * 0.3; kl.evidence.push(`In 50–78.6% Fibonacci retracement of the 60-bar range (${r2(ret * 100)}%)`); }
  const seq = conf.slice(-6);
  const alt = seq.length >= 6 && seq.every((q, j) => j === 0 || q.hi !== seq[j - 1]!.hi);
  if (alt) {
    const ex3 = seq.filter(q => q.hi === !bull);
    if (ex3.length === 3 && worse(ex3[1]!.p, ex3[0]!.p) && worse(ex3[2]!.p, ex3[1]!.p)) {
      kl.points += W.key * 0.3; kl.evidence.push(`Three successive ${bull ? "lower lows" : "higher highs"}: possible Wave 5 / Wave C exhaustion (alternative: extended Wave 3 still running)`);
    }
  }

  // Stretch counts only alongside non-stretch evidence.
  const others = comps.filter(z => z.key !== "stretch" && z.key !== "mtf").reduce((a, z) => a + z.points, 0);
  sx.points = others > 0 ? stretch * W.stretch : 0;
  if (stretch && !others) sx.evidence.push("Stretch alone is not scored");
  for (const z of comps) z.points = r2(Math.min(z.max, z.points));

  const score = Math.round(comps.reduce((a, z) => a + z.points, 0));
  const trigger = lastOpp ? lastOpp.p : bull ? Math.max(...c.slice(i - 4, i + 1).map(z => z.h)) : Math.min(...c.slice(i - 4, i + 1).map(z => z.l));
  const recentExt = bull ? Math.min(...c.slice(i - 9, i + 1).map(z => z.l)) : Math.max(...c.slice(i - 9, i + 1).map(z => z.h));
  const weakening = adxFading || exOsc > 0;
  const exhaustion = adxFading || vc.evidence.some(e => /engulfing|Rejection wick/.test(e)) || st.evidence.some(e => e.startsWith("Failed"));
  return { dir, score, components: comps, trigger: r2(trigger), invalidation: r2(recentExt - s * 0.2 * A), mtf, countertrend,
    divergence, weakening, exhaustion, emaPending: bull ? x.e20[i]! <= x.e50[i]! : x.e20[i]! >= x.e50[i]!, ema20: r2(x.e20[i]!), ema50: r2(x.e50[i]!) };
}

/** Evidence sequence uses a merged timeline of completed detection and lower-timeframe candles. */
export function lifecycle(x: Ctx, n: number, dir: Dir, asOf?: number): ErrSetup {
  const bull = dir === "BULL", start = Math.max(60, n - x.cfg.validity), cur = evaluate(x, n, dir);
  const end = errCandleEnd(x.c[n]?.t ?? 0, x.ltfDur);
  // The current completed lower-TF candles can occur after the most recent daily detection candle.
  const latestLower = x.lower.at(-1);
  const until = asOf === undefined ? end : Math.min(asOf, latestLower ? Math.max(end, errCandleEnd(latestLower.t, x.lowerDur)) : end);
  const times = [...new Set([
    ...x.c.slice(start, n + 1).map(z => errCandleEnd(z.t, x.ltfDur)),
    ...x.lower.map(z => errCandleEnd(z.t, x.lowerDur)).filter(t => t >= errCandleEnd(x.c[start]?.t ?? 0, x.ltfDur) && t <= until),
  ])].sort((a, b) => a - b);
  let first = -1, frozen: DirRead | null = null, stage: Stage = "NONE", watch = false;
  let trigger = emptyErrTrigger(), current = evaluate(x, start, dir), bi = start - 1;
  const events: ErrEvent[] = [];
  const event = (t: number, next: Stage, note: string) => { if (stage !== next) { stage = next; events.push({ t, stage, score: current.score, note }); } };
  for (const t of times) {
    while (bi < n && errCandleEnd(x.c[bi + 1]?.t ?? Infinity, x.ltfDur) <= t) bi++;
    if (bi < start) continue;
    current = bi === n ? cur : evaluate(x, bi, dir);
    if (first < 0) {
      if (!current.divergence || !current.weakening || !current.emaPending) continue;
      first = bi; frozen = current;
      event(t, "EARLY WARNING", "Regular divergence + weakening momentum; EMA 20/50 reversal crossover is still pending.");
    }
    if (!frozen) continue;
    const base = x.c[bi];
    if (base && (bull ? base.c < frozen.invalidation : base.c > frozen.invalidation)) {
      event(t, "INVALIDATED", `Detection close breached frozen invalidation ${frozen.invalidation}`); break;
    }
    if (!watch && current.exhaustion && current.divergence && current.weakening) {
      watch = true; event(t, "REVERSAL WATCH", "Exhaustion supports the divergence warning; await a relevant lower-timeframe swing break.");
    }
    if (watch) trigger = armErrTrigger(x.lower, x.lowerDur, t, bull, trigger);
    const lower = x.lower.find(z => errCandleEnd(z.t, x.lowerDur) === t);
    if (lower) trigger = stepErrTrigger(trigger, lower, x.lowerDur, bull, frozen.invalidation, current.emaPending);
    if (trigger.invalidatedAt !== null) { event(t, "INVALIDATED", `Lower-timeframe close breached frozen invalidation ${frozen.invalidation}`); break; }
    if (trigger.triggeredAt !== null) {
      event(t, trigger.held ? "TRIGGER HELD" : "STRUCTURE TRIGGERED", `${x.lowerTf} swing ${bull ? "high" : "low"} ${trigger.level} broken${trigger.beforeEma ? " before EMA crossover" : " after EMA crossover"}; not a confirmed trend reversal.`);
    } else if (bi - first >= x.cfg.validity) { event(t, "EXPIRED", `No structure trigger within ${x.cfg.validity} detection candles`); break; }
  }
  return {
    dir, stage, score: cur.score, band: bandOf(cur.score, x.cfg.bands), components: cur.components,
    trigger: trigger.level, invalidation: frozen?.invalidation ?? cur.invalidation,
    firstSeen: first >= 0 ? errCandleEnd(x.c[first]?.t ?? 0, x.ltfDur) : null, updated: until, events, mtf: cur.mtf, countertrend: cur.countertrend,
    divergence: cur.divergence, weakening: cur.weakening, exhaustion: cur.exhaustion, emaPending: cur.emaPending, ema20: cur.ema20, ema50: cur.ema50,
    triggerTf: x.lowerTf, triggerTime: trigger.triggeredAt, triggerPivotTime: trigger.pivotTime, triggerBeforeEma: trigger.beforeEma,
  };
}

/** Walk-forward replay: signal at bar i (divergence + weakening + exhaustion before EMA crossover, 10-bar cooldown), outcome measured on bars after i only. */
export function replay(x: Ctx, dir: Dir, from = 80): ReplayStats {
  const H = x.cfg.replayHorizon, c = x.c, bull = dir === "BULL", out = { rets: [] as number[], mfe: [] as number[], mae: [] as number[], trig: 0 };
  for (let i = Math.max(from, c.length - 220); i < c.length - H; i++) {
    const r = evaluate(x, i, dir); if (!r.divergence || !r.weakening || !r.exhaustion || !r.emaPending) continue;
    const e = c[i]!.c, fw = c.slice(i + 1, i + 1 + H);
    const ret = ((bull ? fw[H - 1]!.c - e : e - fw[H - 1]!.c) / e) * 100 - x.cfg.costPct;
    out.rets.push(ret);
    out.mfe.push((bull ? Math.max(...fw.map(z => z.h)) - e : e - Math.min(...fw.map(z => z.l))) / e * 100);
    out.mae.push((bull ? e - Math.min(...fw.map(z => z.l)) : Math.max(...fw.map(z => z.h)) - e) / e * 100);
    if (fw.some(z => (bull ? z.c > r.trigger : z.c < r.trigger))) out.trig++;
    i += 9;
  }
  return summarize(out.rets, out.mfe, out.mae, out.trig, H);
}
export function summarize(rets: number[], mfe: number[], mae: number[], trig: number, H: number): ReplayStats {
  const n = rets.length, hits = rets.filter(v => v > 0).length, avg = (a: number[]) => (a.length ? r2(a.reduce((s, v) => s + v, 0) / a.length) : 0);
  const [lo, hi] = wilson(hits, n);
  return { signals: n, hits, avgRet: avg(rets), avgMfe: avg(mfe), avgMae: avg(mae), triggeredPct: n ? Math.round((trig / n) * 100) : 0, ciLow: lo, ciHigh: hi, horizon: H };
}
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 0];
  const p = k / n, d = 1 + z * z / n, m = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.round((m - h) * 100), Math.round((m + h) * 100)];
}

export function analyzeErr(
  symbol: string, kind: ErrResult["kind"], tf: string, htfTf: string,
  c: Candle[], htf: Candle[], ltfDur: number, htfDur: number, now: number, cfg: ErrConfig = ERR_DEFAULTS, lower: Candle[] = [], lowerDur = 0, lowerTf = "Unavailable",
): ErrResult | null {
  if (c.length < 120) return null;
  const x = buildCtx(c, htf, ltfDur, htfDur, cfg, lower, lowerDur, lowerTf), n = c.length - 1, k = c[n]!;
  const bull = lifecycle(x, n, "BULL", now), bear = lifecycle(x, n, "BEAR", now);
  const comps = [...bull.components, ...bear.components];
  const completeness = Math.round((comps.filter(z => z.available).length / comps.length) * 100);
  const e20 = x.e20[n]!, e50 = x.e50[n]!;
  const conf = x.piv.filter(p => p.i + cfg.pivotK <= n);
  const vs = c.slice(n - cfg.volLen, n).map(z => z.v), av = vs.reduce((a, b) => a + b, 0) / (vs.length || 1);
  const elliott = [...bull.components, ...bear.components].filter(z => z.key === "key").flatMap(z => z.evidence.filter(e => e.includes("Wave")));
  return {
    symbol, kind, tf, htfTf, close: r2(k.c), dataTime: k.t, stale: now - (k.t + ltfDur) > Math.max(4 * ltfDur, 4 * 86400_000),
    trend: k.c > e20 && e20 > e50 ? "Up" : k.c < e20 && e20 < e50 ? "Down" : "Sideways", completeness, volumeAvailable: x.hasVol,
    adx: r2(x.adx[n] ?? 0), pdi: r2(x.pdi[n] ?? 0), mdi: r2(x.mdi[n] ?? 0), rsi: r2(x.rsi[n] ?? 0), relVol: x.hasVol && av ? r2(k.v / av) : null,
    supports: conf.filter(p => !p.hi && p.p < k.c).slice(-3).map(p => r2(p.p)).reverse(),
    resistances: conf.filter(p => p.hi && p.p > k.c).slice(-3).map(p => r2(p.p)).reverse(),
    elliott: elliott.length ? elliott : ["No clear 5-swing exhaustion — no wave count asserted"],
    bull, bear, replay: { bull: replay(x, "BULL"), bear: replay(x, "BEAR") },
    pivots: conf.filter(p => p.i >= n - 79).map(p => ({ i: p.i - (n - 79), t: c[p.i]!.t, p: r2(p.p), hi: p.hi })),
    chart: c.slice(-80), lowerChart: lower.slice(-80),
  };
}
