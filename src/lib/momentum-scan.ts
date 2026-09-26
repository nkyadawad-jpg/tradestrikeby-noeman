// Momentum Hunter engine — pure, client-safe. Uses COMPLETED candles only (caller drops the forming bar).
import { ema, rsiSeries, type Candle } from "./indicators";

export type MhStyle = "intraday" | "positional";
export type MhStage = "WATCH" | "APPROACHING" | "CONFIRMED" | "RETEST" | "CONTINUATION" | "EXTENDED" | "INVALIDATED";
export type MhGrade = "Exceptional" | "High-Quality" | "Developing" | "Watchlist" | "Below threshold";

export type MhSettings = { volMult: number; bufferPct: number; rsiBull: number; rsiBear: number; minBodyPct: number; lookback: number };
export const MH_DEFAULTS: MhSettings = { volMult: 1.5, bufferPct: 0.2, rsiBull: 55, rsiBear: 45, minBodyPct: 50, lookback: 20 };

export type MhSignal = {
  symbol: string; universe: "index" | "fno" | "other"; style: MhStyle; timeframe: string;
  direction: "bull" | "bear"; stage: MhStage; setup: string;
  price: number; changePct: number; rsi: number; rsiPrev: number; volRatio: number; atrPct: number;
  ema: { e20: number | null; e50: number | null; e200: number | null }; emaStructure: string;
  rs: number | null; level: number; trigger: number; invalidation: number;
  t1: number; t2: number; t3: number; targetMethod: string; rr: number;
  score: number; grade: MhGrade; breakdown: { k: string; pts: number; max: number; note: string }[];
  why: string[]; confirms: string[]; missing: string[]; invalidates: string;
  candleAt: number; htfAligned: boolean | null;
};

const r2 = (v: number) => +v.toFixed(2);
const at = (a: number[], i: number) => { const v = a[i]; return v === undefined || Number.isNaN(v) ? null : v; };

function atrSeries(c: Candle[], p = 14) {
  const out: number[] = new Array(c.length).fill(NaN);
  let a = 0;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(c[i]!.h - c[i]!.l, Math.abs(c[i]!.h - c[i - 1]!.c), Math.abs(c[i]!.l - c[i - 1]!.c));
    a = i <= p ? a + tr / p : (a * (p - 1) + tr) / p;
    if (i >= p) out[i] = a;
  }
  return out;
}
function bbWidth(closes: number[], i: number, p = 20) {
  if (i < p - 1) return null;
  const w = closes.slice(i - p + 1, i + 1); const m = w.reduce((s, x) => s + x, 0) / p;
  const sd = Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / p);
  return m ? (4 * sd) / m : null;
}
const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

export function gradeOf(s: number): MhGrade {
  return s >= 85 ? "Exceptional" : s >= 75 ? "High-Quality" : s >= 65 ? "Developing" : s >= 50 ? "Watchlist" : "Below threshold";
}

/** Analyse one symbol on its trigger timeframe, with an optional higher-timeframe series for trend alignment. */
export function analyzeMomentum(
  symbol: string, universe: MhSignal["universe"], style: MhStyle, c: Candle[], htf: Candle[] | null,
  bench: Candle[] | null, cfg: MhSettings = MH_DEFAULTS,
): MhSignal[] {
  const L = cfg.lookback, n = c.length;
  if (n < Math.max(60, L + 15)) return [];
  const closes = c.map(x => x.c);
  const e20 = ema(closes, 20), e50 = ema(closes, 50), e200 = n > 201 ? ema(closes, 200) : [];
  const rsi = rsiSeries(closes), atr = atrSeries(c);
  const i = n - 1, last = c[i]!, prev = c[i - 1]!;
  const A = at(atr, i) ?? (last.h - last.l);
  const vols = c.map(x => x.v);
  const vAvg = avg(vols.slice(i - 20, i)) || 1;
  const volRatio = r2(last.v / vAvg);
  const R = at(rsi, i) ?? 50, Rp = at(rsi, i - 3) ?? R;
  const E20 = at(e20, i), E50 = at(e50, i), E200 = at(e200, i);

  // Structure: level from the lookback window that ENDS before the latest bar (no look-ahead).
  const win = c.slice(i - L, i);
  const res = Math.max(...win.map(x => x.h)), sup = Math.min(...win.map(x => x.l));
  const range = res - sup || A;
  const body = Math.abs(last.c - last.o), rng = last.h - last.l || 1e-9, bodyPct = (body / rng) * 100;
  const atrAvg = avg(atr.slice(i - 30, i - 5).filter(Number.isFinite));
  const atrExpanding = atrAvg > 0 && A > atrAvg * 1.05, atrContract = atrAvg > 0 && A < atrAvg * 0.9;
  const bwNow = bbWidth(closes, i), bwHist = Array.from({ length: 40 }, (_, k) => bbWidth(closes, i - 5 - k)).filter((x): x is number => x != null);
  const bbContract = bwNow != null && bwHist.length > 10 && bwNow < avg(bwHist) * 0.85;
  const volContract = avg(vols.slice(i - 8, i)) < vAvg * 0.95;

  // Relative strength vs benchmark (20-bar % return difference, same timeframe).
  let rs: number | null = null;
  if (bench && bench.length > 21) {
    const b = bench, bn = b.length - 1;
    rs = r2(((last.c / c[i - 20]!.c - 1) - (b[bn]!.c / b[bn - 20]!.c - 1)) * 100);
  }
  // Higher-timeframe alignment: HTF close vs its EMA 20.
  let htfUp: boolean | null = null;
  if (htf && htf.length > 25) { const he = ema(htf.map(x => x.c), 20); htfUp = htf[htf.length - 1]!.c > he[he.length - 1]!; }

  const emaStructure = E20 && E50 ? (last.c > E20 && E20 > E50 ? (E200 && E50 > E200 ? "Bull stack 20>50>200" : "20>50 bullish") : last.c < E20 && E20 < E50 ? (E200 && E50 < E200 ? "Bear stack 20<50<200" : "20<50 bearish") : "Mixed") : "n/a";
  const changePct = r2((last.c / prev.c - 1) * 100);
  const tfLabel = style === "intraday" ? "15M (1H context)" : "Daily (Weekly context)";

  // Swing highs/lows over a longer history for target 1 (next structural objective).
  const hist = c.slice(Math.max(0, i - 150), i - L);
  const out: MhSignal[] = [];

  for (const dir of ["bull", "bear"] as const) {
    const bull = dir === "bull";
    const lvl = bull ? res : sup;
    const buf = lvl * (cfg.bufferPct / 100);
    const why: string[] = [], confirms: string[] = [], missing: string[] = [];
    let stage: MhStage | null = null, setup = "";

    // Find the most recent closed break of the level within the last 8 bars (for retest/continuation).
    const brokeNow = bull ? last.c > lvl + buf : last.c < lvl - buf;
    let brokeAgo = -1;
    for (let k = 1; k <= 8; k++) {
      const j = i - k; if (j < L + 1) break;
      const w2 = c.slice(j - L, j); const l2 = bull ? Math.max(...w2.map(x => x.h)) : Math.min(...w2.map(x => x.l));
      const b = c[j]!; if (bull ? b.c > l2 * (1 + cfg.bufferPct / 100) : b.c < l2 * (1 - cfg.bufferPct / 100)) { brokeAgo = k; break; }
    }
    const strongBody = bodyPct >= cfg.minBodyPct && (bull ? last.c > last.o : last.c < last.o);
    const rsiOk = bull ? R >= cfg.rsiBull : R <= cfg.rsiBear;
    const volOk = volRatio >= cfg.volMult;
    const dirCandle = bull ? last.c > last.o : last.c < last.o;

    let prior = 0; // prior breakout level (for retest/continuation)
    if (brokeAgo > 0) { const j = i - brokeAgo; const w2 = c.slice(j - L, j); prior = bull ? Math.max(...w2.map(x => x.h)) : Math.min(...w2.map(x => x.l)); }

    if (brokeNow && volOk && strongBody && rsiOk) {
      const ext = bull ? last.c - lvl : lvl - last.c;
      if (ext > 2.5 * A) { stage = "EXTENDED"; setup = bull ? "Breakout — extended, do not chase" : "Breakdown — extended, do not chase"; }
      else { stage = "CONFIRMED"; setup = bull ? "Breakout Hunter — bullish breakout" : "Breakdown Hunter — bearish breakdown"; }
    } else if (brokeAgo > 0 && prior) {
      const held = bull ? last.c > prior - 0.3 * A : last.c < prior + 0.3 * A;
      const nearLvl = Math.abs((bull ? last.l : last.h) - prior) <= 0.8 * A;
      if (!held) { stage = "INVALIDATED"; setup = bull ? "Failed breakout — closed back below level" : "Failed breakdown — closed back above level"; }
      else if (nearLvl && dirCandle && (bull ? R >= 50 : R <= 50)) { stage = "RETEST"; setup = bull ? "Breakout Retest — Bullish" : "Breakdown Retest — Bearish"; }
      else if (dirCandle && volRatio >= 1.2 && (bull ? last.c > prior : last.c < prior)) {
        const ext = bull ? last.c - prior : prior - last.c;
        stage = ext > 3 * A ? "EXTENDED" : "CONTINUATION"; setup = bull ? "Momentum Continuation — bullish" : "Momentum Continuation — bearish";
      }
    }
    // Next Move Radar — preparation before the break.
    let prep = 0;
    const prepChecks: [boolean, string][] = [];
    if (!stage) {
      const dist = bull ? (lvl - last.c) : (last.c - lvl);
      const lows = c.slice(i - 10, i + 1);
      const hl = bull ? lows[lows.length - 1]!.l >= Math.min(...lows.slice(0, 5).map(x => x.l)) : lows[lows.length - 1]!.h <= Math.max(...lows.slice(0, 5).map(x => x.h));
      prepChecks.push(
        [dist >= 0 && dist <= 1.2 * A, `Within ${r2(dist)} (${r2(dist / A)}× ATR) of ${bull ? "resistance" : "support"} ${r2(lvl)}`],
        [range <= 6 * A, `Consolidation ${L} bars, range ${r2(range)} ≈ ${r2(range / A)}× ATR`],
        [atrContract, "ATR contracting vs recent average"],
        [bbContract, "Bollinger width compressing"],
        [volContract, "Volume normalising during base"],
        [hl, bull ? "Holding higher lows / stable base" : "Lower highs / distribution"],
        [E20 != null && (bull ? last.c >= E20 : last.c <= E20), bull ? "Price above EMA 20" : "Price below EMA 20"],
        [E20 != null && E50 != null && (bull ? E20 >= E50 * 0.998 : E20 <= E50 * 1.002), bull ? "EMA 20 at/above EMA 50" : "EMA 20 at/below EMA 50"],
        [bull ? R >= 50 && R <= 65 && R > Rp : R >= 35 && R <= 50 && R < Rp, `RSI ${r2(R)} ${bull ? "improving in 50–65" : "weakening in 35–50"}`],
        [rs != null && (bull ? rs > 0 : rs < 0), rs == null ? "Relative strength n/a" : `RS vs NIFTY ${rs > 0 ? "+" : ""}${rs}%`],
      );
      prep = prepChecks.filter(p => p[0]).length;
      if (prepChecks[0]![0] && prep >= 7) { stage = "APPROACHING"; setup = bull ? "Next Move Radar — pre-breakout" : "Next Move Radar — pre-breakdown"; }
      else if (prepChecks[0]![0] && prep >= 5) { stage = "WATCH"; setup = bull ? "Next Move Radar — building base" : "Next Move Radar — building top"; }
      for (const [ok, t] of prepChecks) (ok ? confirms : missing).push(t);
    }
    if (!stage) continue;

    // Risk map
    const refLvl = stage === "RETEST" || stage === "CONTINUATION" || stage === "INVALIDATED" ? prior : lvl;
    const trigger = stage === "WATCH" || stage === "APPROACHING" ? r2(bull ? refLvl + buf : refLvl - buf) : r2(last.c);
    const invalidation = r2(bull ? Math.min(refLvl - 0.5 * A, last.l) : Math.max(refLvl + 0.5 * A, last.h));
    const risk = Math.abs(trigger - invalidation) || A;
    const swing = bull ? hist.map(x => x.h).filter(h => h > trigger + 0.3 * A) : hist.map(x => x.l).filter(l => l < trigger - 0.3 * A);
    const next = swing.length ? (bull ? Math.min(...swing) : Math.max(...swing)) : null;
    const mm = bull ? trigger + range : trigger - range;
    const atrP = bull ? trigger + 2 * A : trigger - 2 * A;
    const tgts = [next, mm, atrP, bull ? trigger + 3.5 * A : trigger - 3.5 * A].filter((x): x is number => x != null)
      .sort((a, b) => (bull ? a - b : b - a));
    const uniq = tgts.filter((t, k) => k === 0 || Math.abs(t - tgts[k - 1]!) > 0.2 * A);
    const [t1, t2, t3] = [uniq[0]!, uniq[1] ?? uniq[0]!, uniq[2] ?? uniq[1] ?? uniq[0]!];
    const rr = r2(Math.abs(t1 - trigger) / risk);
    const targetMethod = `${next != null ? "T1 next swing " + (bull ? "high" : "low") : "T1 ATR projection"} · measured move (range ${r2(range)}) · 2×/3.5× ATR projection`;

    // Score (transparent, 100 max)
    const bd: MhSignal["breakdown"] = [];
    const add = (k: string, pts: number, max: number, note: string) => bd.push({ k, pts: Math.max(0, Math.min(max, Math.round(pts))), max, note });
    const stackOk = emaStructure.startsWith(bull ? "Bull" : "Bear") || emaStructure.startsWith(bull ? "20>50" : "20<50");
    add("Market structure", (range <= 6 * A ? 8 : 4) + (stackOk ? 8 : 0) + (confirms.some(t => /higher lows|Lower highs/.test(t)) || stage !== "WATCH" && stage !== "APPROACHING" ? 4 : 0), 20, `${emaStructure}; base ${r2(range / A)}× ATR`);
    const breakQ = stage === "CONFIRMED" ? 9 + (bodyPct >= 70 ? 3 : 0) + ((bull ? (last.h - last.c) : (last.c - last.l)) / rng < 0.25 ? 3 : 0)
      : stage === "RETEST" || stage === "CONTINUATION" ? 11 : stage === "APPROACHING" ? 7 : stage === "WATCH" ? 4 : 2;
    add("Breakout/Breakdown quality", breakQ, 15, `${stage}; body ${Math.round(bodyPct)}%`);
    const volPts = stage === "WATCH" || stage === "APPROACHING" ? (volContract ? 10 : 6) : volRatio >= 2 ? 15 : volRatio >= cfg.volMult ? 11 : volRatio >= 1.2 ? 7 : 3;
    add("Volume", volPts, 15, `${volRatio}× 20-bar avg`);
    add("Momentum", (bull ? (R >= 60 ? 10 : R >= 55 ? 7 : R >= 50 ? 4 : 0) : (R <= 40 ? 10 : R <= 45 ? 7 : R <= 50 ? 4 : 0)), 10, `RSI ${r2(R)}`);
    add("Relative strength", rs == null ? 0 : bull ? (rs > 3 ? 10 : rs > 0 ? 6 : 0) : (rs < -3 ? 10 : rs < 0 ? 6 : 0), 10, rs == null ? "benchmark unavailable" : `${rs}% vs NIFTY`);
    add("Trend alignment", htfUp == null ? 3 : htfUp === bull ? 10 : 0, 10, htfUp == null ? "HTF n/a" : `Higher TF ${htfUp ? "up" : "down"}`);
    add("Volatility expansion", stage === "WATCH" || stage === "APPROACHING" ? (bbContract ? 8 : 4) + (atrContract ? 2 : 0) : atrExpanding ? 10 : 5, 10, stage === "WATCH" || stage === "APPROACHING" ? "compression before expansion" : atrExpanding ? "ATR expanding" : "ATR flat");
    add("Sector confirmation", 0, 5, "Sector data not evaluated");
    add("Risk/Reward", rr >= 3 ? 5 : rr >= 2 ? 4 : rr >= 1.5 ? 2 : 0, 5, `1:${rr} to T1`);
    let score = bd.reduce((s, x) => s + x.pts, 0);
    if (stage === "EXTENDED" || stage === "INVALIDATED") score = Math.min(score, 45);

    if (stage === "CONFIRMED") {
      why.push(`Closed ${bull ? "above" : "below"} ${L}-bar ${bull ? "resistance" : "support"} ${r2(lvl)} with ${volRatio}× volume`);
      confirms.push(`Body ${Math.round(bodyPct)}% of range`, `RSI ${r2(R)} ${bull ? "≥" : "≤"} ${bull ? cfg.rsiBull : cfg.rsiBear}`, `Volume ${volRatio}× ≥ ${cfg.volMult}×`);
      if (E20 && E50 && (bull ? last.c > E20 && last.c > E50 : last.c < E20 && last.c < E50)) confirms.push(`Price ${bull ? "above" : "below"} EMA 20 & 50`); else missing.push(`Price not ${bull ? "above" : "below"} both EMA 20 & 50`);
    } else if (stage === "RETEST") { why.push(`Broke ${r2(prior)} ${brokeAgo} bars ago; price returned to the level and printed a ${bull ? "bullish" : "bearish"} rejection candle`); confirms.push(`Level held (close ${r2(last.c)})`); }
    else if (stage === "CONTINUATION") { why.push(`Break of ${r2(prior)} ${brokeAgo} bars ago is holding; momentum re-expanding (${volRatio}× volume)`); }
    else if (stage === "EXTENDED") { why.push(`Price already ${r2(Math.abs(last.c - refLvl) / A)}× ATR past the level — wait for a retest`); }
    else if (stage === "INVALIDATED") { why.push(`Price closed back ${bull ? "below" : "above"} the broken level ${r2(prior)}`); }
    else { why.push(`${prep}/${prepChecks.length} preparation conditions met near ${bull ? "resistance" : "support"} ${r2(lvl)}`); missing.push(`Needs a closed candle ${bull ? "above" : "below"} ${trigger} with ≥ ${cfg.volMult}× volume`); }
    if (htfUp != null && htfUp !== bull) missing.push("Higher timeframe trend disagrees — timeframe conflict");
    if (rr < 1.5) missing.push(`R:R to T1 only 1:${rr}`);

    out.push({
      symbol, universe, style, timeframe: tfLabel, direction: dir, stage, setup,
      price: r2(last.c), changePct, rsi: r2(R), rsiPrev: r2(Rp), volRatio, atrPct: r2((A / last.c) * 100),
      ema: { e20: E20 != null ? r2(E20) : null, e50: E50 != null ? r2(E50) : null, e200: E200 != null ? r2(E200) : null }, emaStructure,
      rs, level: r2(refLvl), trigger, invalidation, t1: r2(t1), t2: r2(t2), t3: r2(t3), targetMethod, rr,
      score, grade: gradeOf(score), breakdown: bd, why, confirms, missing,
      invalidates: `A closed ${style === "intraday" ? "15M" : "daily"} candle ${bull ? "below" : "above"} ${invalidation}`,
      candleAt: last.t, htfAligned: htfUp == null ? null : htfUp === bull,
    });
  }
  return out;
}
