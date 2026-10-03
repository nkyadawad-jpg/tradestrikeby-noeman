/**
 * Elliott Wave Strike — pure multi-timeframe impulse engine (Weekly context → 4H setup → 1H refinement).
 * Completed candles only; pivots are confirmed zigzag swings (no look-ahead). Only impulsive waves are tradeable.
 * Confidence is a structural score, not a probability of profit.
 */
import { rsiSeries, type Candle } from "./indicators";
import { zigzag } from "./ew-daily";

export type Dir = "BULL" | "BEAR";
export type Maturity = "EARLY" | "CONFIRMED" | "DEVELOPING" | "MATURE" | "LATE";
export type WaveNo = 1 | 3 | 5;
export type Pt = { label: string; price: number; time: number };
export type TfWave = {
  tf: "Weekly" | "4H" | "1H";
  dir: Dir | null;
  wave: WaveNo | null;
  label: string; // e.g. "Bullish Wave 3 confirmed", "ABC correction / ambiguous"
  category: string; // e.g. "BULLISH WAVE 3 AFTER WAVE 2"
  maturity: Maturity | null;
  impulse: boolean;
  conf: number;
  parts: { label: string; pts: number; max: number; note: string }[];
  points: Pt[];
  trigger: number; stop: number; invalidation: number; targets: [number, number, number];
  fib: string;
  rules: { rule: string; pass: boolean }[];
  alt: { label: string; conf: number; trigger: number } | null;
  ambiguous: boolean;
  /** % of the projected wave length covered so far (start → typical target), from completed candles. */
  progress: number | null;
};

export type EwsResult = {
  symbol: string; fno: boolean; price: number; ltp: number | null; ltpChg: number | null; asOf: number;
  direction: Dir; wave: WaveNo; category: string; maturity: Maturity;
  weekly: TfWave; h4: TfWave; h1: TfWave;
  alignment: { score: number; label: string };
  conflict: string | null; tradeable: boolean; action: string;
  confidence: number; rank: number;
  entry: [number, number]; stop: number; invalidation: number; t1: number; t2: number; t3: number; htfTarget: number | null; rr: number;
  context: string; reasons: string[];
  chart: { candles: Candle[]; points: Pt[] };
};

const r2 = (v: number) => +v.toFixed(2);
type Piv = { i: number; p: number; kind: "H" | "L" };

function atr(c: Candle[], n = 14) {
  const s = c.slice(-n - 1); let t = 0;
  for (let i = 1; i < s.length; i++) t += Math.max(s[i]!.h - s[i]!.l, Math.abs(s[i]!.h - s[i - 1]!.c), Math.abs(s[i]!.l - s[i - 1]!.c));
  return t / Math.max(1, s.length - 1);
}
const flip = (c: Candle[]): Candle[] => c.map(x => ({ t: x.t, o: -x.o, h: -x.l, l: -x.h, c: -x.c, v: x.v }));
const near = (x: number, ideals: number[], tol: number) => Math.max(0, 1 - Math.min(...ideals.map(v => Math.abs(x - v))) / tol);

type Cand = Omit<TfWave, "tf" | "dir" | "alt" | "ambiguous" | "conf" | "parts" | "progress"> & { score: Omit<Record<string, number>, never>; notes: Record<string, string> };

/** Bullish-only detection; bearish is run on flipped candles. Returns best candidate or null. */
function detectBull(c: Candle[], zz: Piv[], a: number): Cand | null {
  const n = zz.length, close = c[c.length - 1]!.c, last = zz[n - 1];
  if (!last) return null;
  const T = (p: Piv) => c[p.i]!.t;
  const closes = c.map(x => x.c), rsi = rsiSeries(closes, 14), rNow = rsi[rsi.length - 1] ?? 50;
  const avgV = c.slice(-21, -1).reduce((s, x) => s + x.v, 0) / 20, vNow = c[c.length - 1]!.v;
  const volOk = avgV > 0 && vNow >= avgV;
  const mom = rNow >= 55 ? 10 : rNow >= 50 ? 6 : rNow >= 45 ? 3 : 0;
  const out: Cand[] = [];

  // Five-wave: L0 H1 L2 H3 L4 → Wave 5
  if (n >= 5 && last.kind === "L") {
    const [p0, p1, p2, p3, p4] = zz.slice(-5) as [Piv, Piv, Piv, Piv, Piv];
    const w1 = p1.p - p0.p, w3 = p3.p - p2.p, w4 = p3.p - p4.p;
    const rules = [
      { rule: "Wave 2 stays above the start of Wave 1", pass: p2.p > p0.p },
      { rule: "Wave 3 travels beyond the end of Wave 1", pass: p3.p > p1.p },
      { rule: "Wave 4 does not overlap Wave 1 territory", pass: p4.p > p1.p },
      { rule: "Wave 3 is not shorter than Wave 1", pass: w3 >= w1 * 0.9 },
    ];
    if (rules.every(r => r.pass) && w1 > 0) {
      const r4 = (w4 / w3) * 100, ext = (close - p4.p) / w1;
      if (close > p4.p) {
        const maturity: Maturity = close < p3.p ? "EARLY" : ext < 0.618 ? "CONFIRMED" : ext < 1 ? "DEVELOPING" : ext < 1.272 ? "MATURE" : "LATE";
        const trig = close < p3.p ? Math.max(...c.slice(Math.max(p4.i, c.length - 4)).map(x => x.h)) : p3.p;
        out.push({
          wave: 5, label: close < p3.p ? "Wave 4 likely complete — Wave 5 setup" : "Wave 5 in progress", category: close < p3.p ? "WAVE 5 AFTER WAVE 4" : "WAVE 5",
          maturity, impulse: true,
          points: [["0", p0], ["1", p1], ["2", p2], ["3", p3], ["4", p4]].map(([l, p]) => ({ label: l as string, price: r2((p as Piv).p), time: T(p as Piv) })),
          trigger: r2(trig), stop: r2(p4.p), invalidation: r2(p1.p), targets: [r2(p4.p + w1 * 0.618), r2(p4.p + w1), r2(p4.p + w1 * 1.272)],
          fib: `Wave 4 retraced ${r4.toFixed(1)}% of Wave 3 (ideal 23.6–50%); Wave 3 = ${(w3 / w1).toFixed(2)}× Wave 1. Wave 5 targets 0.618 / 1.0 / 1.272 × Wave 1 from Point 4.`,
          rules,
          score: { rules: 20, fib: Math.round(15 * near(r4, [23.6, 38.2, 50], 20)), swing: Math.min(15, Math.round((w3 / a) * 1.5)), internal: p3.i - p2.i >= 8 ? 10 : 5, mom, vol: volOk ? 5 : 2, sr: 5 },
          notes: { rules: "All impulse rules pass", fib: `W4 ${r4.toFixed(1)}%`, internal: `${p3.i - p2.i} bars in Wave 3`, mom: `RSI ${rNow.toFixed(0)}`, vol: volOk ? "Volume ≥ average" : "Volume below average" },
        });
      }
    }
  }

  // Three-wave start: L0 H1 L2 → Wave 3 (also handles Wave 3 already running with H3 unconfirmed)
  const idx = last.kind === "L" ? n - 1 : n - 2;
  if (idx >= 2) {
    const p0 = zz[idx - 2]!, p1 = zz[idx - 1]!, p2 = zz[idx]!;
    const w1 = p1.p - p0.p, retr = ((p1.p - p2.p) / w1) * 100;
    const runningHigh = Math.max(...c.slice(p2.i).map(x => x.h));
    const isW4Pullback = last.kind === "H" && last.p > p1.p && close < last.p - (last.p - p2.p) * 0.236; // Wave 4 forming → no Wave 3 entry
    const rules = [
      { rule: "Wave 1 is an upward impulse leg", pass: w1 > a },
      { rule: "Wave 2 retraced 23.6–88.6% (ideal 50–61.8%)", pass: retr >= 23.6 && retr <= 88.6 },
      { rule: "Wave 2 stays above the start of Wave 1", pass: p2.p > p0.p },
      { rule: "Current price holds above Point 2", pass: close > p2.p },
    ];
    if (rules.every(r => r.pass) && !isW4Pullback) {
      const ext = (close - p2.p) / w1;
      const internalTrig = Math.max(...c.slice(Math.max(p2.i, c.length - 4)).map(x => x.h));
      const maturity: Maturity = close <= p1.p ? "EARLY" : ext < 1.0 ? "CONFIRMED" : ext < 1.618 ? "DEVELOPING" : ext < 2.618 ? "MATURE" : "LATE";
      const pts: Pt[] = [["0", p0], ["1", p1], ["2", p2]].map(([l, p]) => ({ label: l as string, price: r2((p as Piv).p), time: T(p as Piv) }));
      out.push({
        wave: 3, label: close <= p1.p ? "Wave 2 likely complete — early Wave 3" : `Wave 3 ${maturity === "CONFIRMED" ? "confirmed" : maturity === "DEVELOPING" ? "developing" : "extended"}`,
        category: close <= p1.p ? "WAVE 3 AFTER WAVE 2" : "WAVE 3", maturity, impulse: true, points: pts,
        trigger: r2(close <= p1.p ? Math.min(internalTrig, p1.p) : p1.p), stop: r2(p2.p), invalidation: r2(p0.p),
        targets: [r2(p2.p + w1 * 1.0), r2(p2.p + w1 * 1.618), r2(p2.p + w1 * 2.618)],
        fib: `Wave 2 retraced ${retr.toFixed(1)}% of Wave 1 (ideal 38.2–61.8%). Wave 3 targets 1.0 / 1.618 / 2.618 × Wave 1 from Point 2${runningHigh > p1.p ? `; now at ${ext.toFixed(2)}×` : ""}.`,
        rules,
        score: { rules: 20, fib: Math.round(15 * near(retr, [50, 61.8], 25)), swing: Math.min(15, Math.round((w1 / a) * 2)), internal: c.length - 1 - p2.i >= 3 ? 10 : 6, mom, vol: volOk ? 5 : 2, sr: close > p1.p || p1.p - close > a ? 5 : 3 },
        notes: { rules: "Wave 1–2 rules pass", fib: `W2 ${retr.toFixed(1)}%`, internal: `${c.length - 1 - p2.i} bars since Point 2`, mom: `RSI ${rNow.toFixed(0)}`, vol: volOk ? "Volume ≥ average" : "Volume below average" },
      });
    }
  }

  // Wave 1: after a falling structure, price closes above the last lower high
  if (n >= 4) {
    const lows = zz.filter(p => p.kind === "L").slice(-3), highs = zz.filter(p => p.kind === "H").slice(-3);
    const lastL = lows[lows.length - 1], lastH = highs[highs.length - 1];
    const falling = highs.length >= 2 && highs[highs.length - 1]!.p < highs[highs.length - 2]!.p && lows.length >= 2 && lastL!.p < lows[lows.length - 2]!.p;
    if (falling && lastL && lastH && lastL.i > lastH.i && close > lastH.p && c.length - 1 - lastL.i <= 30) {
      const leg = close - lastL.p, prevLeg = highs[highs.length - 2]!.p - lastL.p;
      out.push({
        wave: 1, label: "Possible new Wave 1 after a correction", category: "WAVE 1", maturity: leg < (lastH.p - lastL.p) * 1.5 ? "EARLY" : "CONFIRMED", impulse: true,
        points: [{ label: "0", price: r2(lastL.p), time: T(lastL) }],
        trigger: r2(lastH.p), stop: r2(lastL.p), invalidation: r2(lastL.p),
        targets: [r2(lastL.p + prevLeg * 0.618), r2(lastL.p + prevLeg), r2(lastL.p + prevLeg * 1.272)],
        fib: `Correction low ₹${r2(lastL.p)}; price closed above the last lower high ₹${r2(lastH.p)}. Targets measure 0.618 / 1.0 / 1.272 of the prior fall.`,
        rules: [{ rule: "Prior structure made lower highs and lower lows", pass: true }, { rule: "Close above the last lower high (structure break)", pass: true }],
        score: { rules: 14, fib: 8, swing: Math.min(15, Math.round((leg / a) * 2)), internal: 5, mom, vol: volOk ? 5 : 1, sr: 3 },
        notes: { rules: "Early structure — fewer rules can be checked", fib: "No wave relationship yet", internal: "Sub-waves not yet visible", mom: `RSI ${rNow.toFixed(0)}`, vol: volOk ? "Volume ≥ average" : "Volume below average" },
      });
    }
  }
  if (!out.length) return null;
  const tot = (x: Cand) => Object.values(x.score).reduce((s, v) => s + v, 0);
  return out.sort((x, y) => tot(y) - tot(x))[0]!;
}

const unflip = (k: Cand): Cand => ({
  ...k, trigger: -k.trigger, stop: -k.stop, invalidation: -k.invalidation,
  targets: k.targets.map(v => -v) as [number, number, number], points: k.points.map(p => ({ ...p, price: -p.price })),
  fib: k.fib.replace(/₹-/g, "₹"),
  rules: k.rules.map(r => ({ ...r, rule: r.rule.replace("upward", "downward").replace("above", "below").replace("lower highs and lower lows", "higher highs and higher lows").replace("last lower high", "last higher low") })),
});

const ALT: Record<WaveNo, string> = { 1: "Only a B-wave bounce inside a larger correction", 3: "Wave 2 correction still developing (deeper retrace)", 5: "Wave 4 extending sideways (flat / triangle)" };

export function analyzeTf(tf: TfWave["tf"], c: Candle[], mult: number): TfWave {
  const blank: TfWave = { tf, dir: null, wave: null, label: "No clear impulse — correction / ambiguous structure", category: "", maturity: null, impulse: false, conf: 0, parts: [], points: [], trigger: 0, stop: 0, invalidation: 0, targets: [0, 0, 0], fib: "", rules: [], alt: null, ambiguous: true, progress: null };
  if (c.length < 40) return { ...blank, label: "Insufficient history — no count forced" };
  const a = atr(c);
  const bull = detectBull(c, zigzag(c, a * mult), a);
  const fc = flip(c), bearRaw = detectBull(fc, zigzag(fc, a * mult), a);
  const bear = bearRaw ? unflip(bearRaw) : null;
  const tot = (x: Cand | null) => (x ? Object.values(x.score).reduce((s, v) => s + v, 0) : -1);
  const pick = tot(bull) >= tot(bear) ? bull : bear, other = pick === bull ? bear : bull;
  if (!pick) return blank;
  const dir: Dir = pick === bull ? "BULL" : "BEAR";
  const ambiguous = other != null && Math.abs(tot(bull) - tot(bear)) < 8;
  const s = pick.score;
  const clarity = ambiguous ? 0 : other ? 3 : 5;
  const parts = [
    { label: "Wave-rule validity", pts: s.rules!, max: 20, note: pick.notes.rules! },
    { label: "Fibonacci relationship", pts: s.fib!, max: 15, note: pick.notes.fib! },
    { label: "Swing structure", pts: s.swing!, max: 15, note: "Leg size vs ATR" },
    { label: "Internal subdivision", pts: s.internal!, max: 10, note: pick.notes.internal! },
    { label: "Momentum", pts: dir === "BULL" ? s.mom! : s.mom!, max: 10, note: pick.notes.mom! },
    { label: "Volume", pts: s.vol!, max: 5, note: pick.notes.vol! },
    { label: "Support/resistance room", pts: s.sr!, max: 5, note: "Distance to next structure" },
    { label: "Alternative-count clarity", pts: clarity, max: 5, note: ambiguous ? "Competing opposite count" : other ? "Weaker opposite count exists" : "No competing count" },
  ];
  const conf = Math.min(85, parts.reduce((x, p) => x + p.pts, 0)); // MTF agreement (15) added later
  const word = dir === "BULL" ? "Bullish" : "Bearish";
  const altConf = Math.max(20, Math.round(100 - conf * 0.7 - 10));
  // Wave journey: from wave start (Point 0 for W1, Point 2 for W3, Point 4 for W5) to the typical target (middle target)
  const startPt = pick.points[pick.points.length - 1]?.price;
  const close = c[c.length - 1]!.c, end = pick.targets[1];
  const progress = startPt != null && end !== startPt ? Math.round(Math.max(0, Math.min(200, ((close - startPt) / (end - startPt)) * 100))) : null;
  return {
    progress,
    tf, dir, wave: pick.wave, label: `${word} ${pick.label}`, category: `${dir === "BULL" ? "BULLISH" : "BEARISH"} ${pick.category}`, maturity: pick.maturity, impulse: true,
    conf, parts, points: pick.points, trigger: pick.trigger, stop: pick.stop, invalidation: pick.invalidation, targets: pick.targets, fib: pick.fib, rules: pick.rules,
    alt: { label: ALT[pick.wave as WaveNo], conf: altConf, trigger: pick.stop }, ambiguous,
  };
}

export function analyzeEws(symbol: string, fno: boolean, weekly: Candle[], h4: Candle[], h1: Candle[]): EwsResult | null {
  if (weekly.length < 40 || h4.length < 80 || h1.length < 80) return null;
  const W = analyzeTf("Weekly", weekly, 1.5), H4 = analyzeTf("4H", h4, 2.0), H1 = analyzeTf("1H", h1, 2.0);
  if (!H4.impulse || !H4.dir || !H4.wave || !H4.maturity) return null;
  const dir = H4.dir, bull = dir === "BULL", sgn = bull ? 1 : -1;
  const wAgree = W.dir === dir, wOpp = W.impulse && W.dir != null && W.dir !== dir, hAgree = H1.dir === dir;
  const mtf = (wAgree ? 8 : W.dir == null ? 3 : 0) + (hAgree ? 7 : H1.dir == null ? 2 : 0);
  const word = bull ? "BULLISH" : "BEARISH";
  const alignment = wAgree && hAgree ? { score: mtf, label: `STRONG ${word} MULTI-TIMEFRAME IMPULSE ALIGNMENT` }
    : wOpp ? { score: mtf, label: `HIGHER-TIMEFRAME ${W.dir === "BULL" ? "BULLISH" : "BEARISH"} — LOWER-TIMEFRAME COUNTER MOVE` }
    : wAgree || hAgree ? { score: mtf, label: `PARTIAL ${word} ALIGNMENT` } : { score: mtf, label: "4H IMPULSE ONLY — HIGHER TIMEFRAMES UNCLEAR" };
  const conflict = wOpp ? `Weekly shows a ${W.label.toLowerCase()} — do not take a ${bull ? "bullish" : "bearish"} primary trade; wait for ${W.dir === "BULL" ? "bullish" : "bearish"} impulse reactivation.` : null;
  const confidence = Math.min(100, H4.conf + mtf);
  const price = h4[h4.length - 1]!.c, a = atr(h4);
  const triggered = bull ? price > H4.trigger : price < H4.trigger;
  const entry: [number, number] = triggered
    ? (bull ? [r2(Math.max(H4.trigger, price - a * 0.5)), r2(price)] : [r2(price), r2(Math.min(H4.trigger, price + a * 0.5))])
    : (bull ? [r2(H4.trigger), r2(H4.trigger + a * 0.3)] : [r2(H4.trigger - a * 0.3), r2(H4.trigger)]);
  const ref = bull ? entry[1] : entry[0], risk = Math.abs(ref - H4.stop) || 1;
  const [t1, t2, t3] = H4.targets;
  const rr = r2(((t2 - ref) * sgn) / risk);
  const late = H4.maturity === "LATE" || H4.maturity === "MATURE";
  const tradeable = !conflict && rr > 0.8 && !late;
  const action = conflict ? "WAIT — HTF CONFLICT" : late ? "LATE — DO NOT CHASE" : rr <= 0.8 ? "POOR R:R — WAIT" : triggered ? "ENTRY ACTIVE" : "WAIT FOR TRIGGER";
  const htfTarget = wAgree && W.targets[1] ? W.targets[1] : null;
  const matW = { EARLY: 5, CONFIRMED: 5, DEVELOPING: 3, MATURE: 1, LATE: 0 }[H4.maturity];
  const rank = Math.round(confidence * 0.6 + mtf * 1 + matW * 2 + Math.min(3, Math.max(0, rr)) * 3 + (htfTarget ? 3 : 0) + (H4.ambiguous ? -5 : 0));
  const reasons = [
    `Weekly: ${W.label}${W.dir ? ` (${W.conf}/85)` : ""}.`,
    `4H: ${H4.label} (${H4.conf}/85) — primary setup timeframe.`,
    `1H: ${H1.label}${H1.dir ? ` (${H1.conf}/85)` : ""} — entry refinement${H1.dir && H1.dir !== dir ? "; 1H is counter-direction, so wait for it to turn" : ""}.`,
    H4.fib,
    triggered ? `Price ₹${r2(price)} has crossed the trigger ₹${H4.trigger}.` : `Waiting for a completed 4H close ${bull ? "above" : "below"} ₹${H4.trigger}.`,
  ];
  const context = conflict ?? `${word} IMPULSIVE WAVE — WAVE ${H4.wave}. ${W.dir ? `Weekly structure: ${W.label}.` : "Weekly structure unclear."} 4H: ${H4.label}. ${H1.dir ? `1H: ${H1.label}.` : "1H not yet confirming."} Primary invalidation ₹${H4.invalidation}${H4.alt ? `; alternate count: ${H4.alt.label} (${H4.alt.conf}/100), triggered beyond ₹${H4.alt.trigger}` : ""}.`;
  const first = H4.points[0]?.time ?? h4[Math.max(0, h4.length - 80)]!.t;
  const from = Math.max(0, h4.findIndex(x => x.t >= first) - 5);
  return {
    symbol, fno, price: r2(price), ltp: null, ltpChg: null, asOf: h4[h4.length - 1]!.t,
    direction: dir, wave: H4.wave, category: H4.category, maturity: H4.maturity,
    weekly: W, h4: H4, h1: H1, alignment, conflict, tradeable, action, confidence, rank,
    entry, stop: H4.stop, invalidation: H4.invalidation, t1, t2, t3, htfTarget, rr,
    context, reasons, chart: { candles: h4.slice(Math.max(from, h4.length - 140)), points: H4.points },
  };
}
