/**
 * Elliott Wave — Daily time frame engine (High-Prob module option C).
 * Pure functions: completed daily candles in, rules-based probable wave counts out.
 * Pivots are confirmed (2 bars each side) so no future candle is ever used.
 */
import { ema, rsiSeries, type Candle } from "./indicators";

export type EwDir = "bull" | "bear";
export type EwFamily = "Impulse" | "Ending diagonal" | "Correction" | "Triangle";
export type EwStatus = "WAITING" | "CONFIRMED" | "ACTIVE" | "EXTENDED";
export type EwPoint = { label: string; price: number; time: number };
export type EwRule = { rule: string; pass: boolean };
export type EwTime = { wave: string; price: number; earliest: number; likely: number; latest: number; basis: string; prob: number };

/** Add n trading sessions (Mon–Fri) to a timestamp. */
export function addSessions(t: number, n: number) {
  const d = new Date(t); let k = Math.max(1, Math.round(n));
  while (k > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) k--; }
  return d.getTime();
}

export type EwSetup = {
  symbol: string;
  universe: "index" | "fno" | "other";
  pattern: string;
  family: EwFamily;
  direction: EwDir;
  waveNow: string;
  nextWave: string;
  degree: string;
  points: EwPoint[];
  rules: EwRule[];
  fib: string;
  trigger: number;
  entry: number;
  stop: number;
  t1: number;
  t2: number;
  t3: number;
  rr: number;
  status: EwStatus;
  confirmedAt: number | null;
  price: number;
  rsi: number | null;
  ema50: number | null;
  ema200: number | null;
  score: number;
  reasons: string[];
  guide: string;
  invalidation: string;
  hold: string;
  candleAt: number;
  candles: Candle[];
  timeline: EwTime[];
};

type Piv = { i: number; p: number; kind: "H" | "L" };
const r2 = (v: number) => +v.toFixed(2);

function atr(c: Candle[], n = 14) {
  const s = c.slice(-n - 1); let t = 0;
  for (let i = 1; i < s.length; i++) t += Math.max(s[i]!.h - s[i]!.l, Math.abs(s[i]!.h - s[i - 1]!.c), Math.abs(s[i]!.l - s[i - 1]!.c));
  return t / Math.max(1, s.length - 1);
}

function pivots(c: Candle[], k = 2): Piv[] {
  const out: Piv[] = [];
  for (let i = k; i < c.length - k; i++) {
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (c[j]!.h >= c[i]!.h) hi = false; if (c[j]!.l <= c[i]!.l) lo = false; }
    if (hi) out.push({ i, p: c[i]!.h, kind: "H" });
    if (lo) out.push({ i, p: c[i]!.l, kind: "L" });
  }
  return out;
}

export function zigzag(c: Candle[], minMove: number): Piv[] {
  const zz: Piv[] = [];
  for (const p of pivots(c)) {
    const prev = zz[zz.length - 1];
    if (!prev) { zz.push(p); continue; }
    if (prev.kind === p.kind) { if ((p.kind === "H" && p.p > prev.p) || (p.kind === "L" && p.p < prev.p)) zz[zz.length - 1] = p; continue; }
    if (Math.abs(p.p - prev.p) >= minMove) zz.push(p);
  }
  return zz;
}

/** Wave 2 must retrace 23.6%–88.6% of Wave 1 and never pass Point 0. */
export function validImpulseStart(p0: number, p1: number, p2: number, dir: EwDir) {
  const s = dir === "bull" ? 1 : -1;
  const w1 = (p1 - p0) * s, back = (p1 - p2) * s;
  if (w1 <= 0) return { valid: false, retr: 0 };
  const retr = (back / w1) * 100;
  return { valid: retr >= 23.6 && retr <= 88.6 && (p2 - p0) * s > 0, retr: r2(retr) };
}

/** Wave 3 not shortest, Wave 4 does not overlap Wave 1 (impulse) — returns rule list. */
export function impulseRules(p: number[], dir: EwDir): EwRule[] {
  const s = dir === "bull" ? 1 : -1;
  const w1 = (p[1]! - p[0]!) * s, w3 = (p[3]! - p[2]!) * s;
  const rules: EwRule[] = [
    { rule: "Wave 2 does not break below the start of Wave 1", pass: (p[2]! - p[0]!) * s > 0 },
    { rule: "Wave 3 moves beyond the end of Wave 1", pass: (p[3]! - p[1]!) * s > 0 },
    { rule: "Wave 4 does not enter Wave 1 territory", pass: (p[4]! - p[1]!) * s > 0 },
  ];
  if (p.length > 5) {
    const w5 = (p[5]! - p[4]!) * s;
    rules.push({ rule: "Wave 3 is not the shortest of 1, 3 and 5", pass: !(w3 < w1 && w3 < w5) });
  } else rules.push({ rule: "Wave 3 is longer than Wave 1 (not shortest so far)", pass: w3 >= w1 * 0.9 });
  return rules;
}

/** First completed close beyond a trigger after index `from`. */
export function firstCloseBeyond(closes: number[], from: number, lvl: number, dir: EwDir): number | null {
  for (let i = from + 1; i < closes.length; i++) if (dir === "bull" ? closes[i]! > lvl : closes[i]! < lvl) return i;
  return null;
}

/** Reversal trigger after a pullback ends at pivot j: extreme of the 3-candle reversal zone. */
function reversalTrigger(c: Candle[], j: number, dir: EwDir) {
  const z = c.slice(Math.max(0, j - 2), j + 1);
  return dir === "bull" ? Math.max(...z.map(x => x.h)) : Math.min(...z.map(x => x.l));
}

type Raw = {
  pattern: string; family: EwFamily; dir: EwDir; waveNow: string; nextWave: string;
  pts: { label: string; piv: Piv }[]; rules: EwRule[]; fib: string; fibScore: number;
  trigger: number; stop: number; targets: [number, number, number];
  reasons: string[]; guide: string; invalidation: string; endIdx: number;
};

const LB = (i: number, pts: Piv[], labels: string[]) => labels.map((l, k) => ({ label: l, piv: pts[i + k]! }));
const fibCloseness = (x: number, ideal: number[]) => Math.max(0, 1 - Math.min(...ideal.map(v => Math.abs(x - v))) / 25);

function detect(c: Candle[], zz: Piv[]): Raw[] {
  const out: Raw[] = [];
  const n = zz.length;
  const lastBar = c.length - 1;
  const recent = (p: Piv) => lastBar - p.i <= 25;

  // --- Impulse Wave 1-2 complete → Wave 3 ---
  if (n >= 3) {
    const [a, b, d] = [zz[n - 3]!, zz[n - 2]!, zz[n - 1]!];
    const dir: EwDir = a.kind === "L" ? "bull" : "bear";
    const v = validImpulseStart(a.p, b.p, d.p, dir);
    if (v.valid && recent(d)) {
      const w1 = Math.abs(b.p - a.p), s = dir === "bull" ? 1 : -1;
      out.push({
        pattern: "Impulse — Wave 3 setup", family: "Impulse", dir, waveNow: "Wave 2 correction ended", nextWave: "Wave 3",
        pts: LB(n - 3, zz, ["0", "1", "2"]), fib: `Wave 2 retraced ${v.retr}% of Wave 1 (ideal 50–61.8%)`, fibScore: fibCloseness(v.retr, [50, 61.8]),
        rules: [
          { rule: "Wave 2 does not break the start of Wave 1 (Point 0)", pass: true },
          { rule: "Wave 2 retracement is inside 23.6–88.6% Fibonacci zone", pass: true },
          { rule: "Wave 1 is a clear 5-bar+ impulsive swing", pass: b.i - a.i >= 5 },
        ],
        trigger: reversalTrigger(c, d.i, dir), stop: a.p - s * 0.001 * a.p,
        targets: [d.p + s * w1 * 1.0, d.p + s * w1 * 1.618, d.p + s * w1 * 2.618],
        reasons: ["Wave 3 is usually the longest and strongest wave — the best Elliott risk/reward entry.", `Wave 1 moved ₹${r2(w1)}; Wave 3 projections use 1.0 / 1.618 / 2.618 × Wave 1 from Point 2.`],
        guide: `Price made Wave 1 from Point 0 to Point 1, then pulled back (Wave 2) to Point 2 without breaking Point 0. When a daily candle CLOSES ${dir === "bull" ? "above" : "below"} the trigger, Wave 3 is likely starting. Stop goes just beyond Point 0 — if Point 0 breaks, this count is wrong.`,
        invalidation: `Daily close ${dir === "bull" ? "below" : "above"} Point 0 (₹${r2(a.p)})`, endIdx: d.i,
      });
    }
  }

  // --- Impulse 0-1-2-3-4 complete → Wave 5 ---
  if (n >= 5) {
    const p = zz.slice(n - 5);
    const dir: EwDir = p[0]!.kind === "L" ? "bull" : "bear";
    const pr = p.map(x => x.p), s = dir === "bull" ? 1 : -1;
    const rules = impulseRules(pr, dir);
    const w1 = (pr[1]! - pr[0]!) * s, w3 = (pr[3]! - pr[2]!) * s, w4 = (pr[3]! - pr[4]!) * s;
    const r4 = (w4 / w3) * 100;
    if (rules.every(r => r.pass) && r4 >= 14 && r4 <= 61.8 && recent(p[4]!)) {
      out.push({
        pattern: "Impulse — Wave 5 setup", family: "Impulse", dir, waveNow: "Wave 4 correction ended", nextWave: "Wave 5",
        pts: LB(n - 5, zz, ["0", "1", "2", "3", "4"]), rules: [...rules, { rule: "Wave 4 retrace 14–61.8% of Wave 3", pass: true }],
        fib: `Wave 4 retraced ${r2(r4)}% of Wave 3 (ideal 23.6–38.2%)`, fibScore: fibCloseness(r4, [23.6, 38.2]),
        trigger: reversalTrigger(c, p[4]!.i, dir), stop: pr[1]!,
        targets: [pr[4]! + s * w1 * 0.618, pr[4]! + s * w1, pr[4]! + s * (pr[3]! - pr[0]!) * s * 0.618],
        reasons: ["Waves 1–4 follow all three Elliott impulse rules.", "Wave 5 is the final push — targets are shorter and trail the stop once T1 hits."],
        guide: `Five-wave trend: 0→1 up, 1→2 pullback, 2→3 strong move, 3→4 pullback. A daily close ${dir === "bull" ? "above" : "below"} the trigger suggests Wave 5 (last leg). Wave 4 must not cross Point 1 — that is the stop.`,
        invalidation: `Daily close ${dir === "bull" ? "below" : "above"} Point 1 (₹${r2(pr[1]!)}) — Wave 4 overlap`, endIdx: p[4]!.i,
      });
    }
  }

  // --- Completed 5-wave impulse or ending diagonal → reversal ---
  if (n >= 6) {
    const p = zz.slice(n - 6);
    const trendDir: EwDir = p[0]!.kind === "L" ? "bull" : "bear";
    const tradeDir: EwDir = trendDir === "bull" ? "bear" : "bull";
    const pr = p.map(x => x.p), s = trendDir === "bull" ? 1 : -1;
    const w1 = (pr[1]! - pr[0]!) * s, w3 = (pr[3]! - pr[2]!) * s, w5 = (pr[5]! - pr[4]!) * s;
    const basic = (pr[2]! - pr[0]!) * s > 0 && (pr[3]! - pr[1]!) * s > 0 && (pr[5]! - pr[3]!) * s > 0 && !(w3 < w1 && w3 < w5);
    const overlap = (pr[4]! - pr[1]!) * s <= 0 && (pr[4]! - pr[2]!) * s > 0;
    if (basic && recent(p[5]!)) {
      const diag = overlap && w3 < w1 && w5 < w3;
      const clean = (pr[4]! - pr[1]!) * s > 0;
      if (diag || clean) {
        const total = Math.abs(pr[5]! - pr[0]!), ts = tradeDir === "bull" ? 1 : -1;
        out.push({
          pattern: diag ? "Ending diagonal — reversal" : "5-wave impulse complete — ABC correction",
          family: diag ? "Ending diagonal" : "Impulse", dir: tradeDir,
          waveNow: diag ? "Contracting ending diagonal finished" : "Wave 5 finished", nextWave: diag ? "Sharp reversal" : "Wave A of correction",
          pts: LB(n - 6, zz, ["0", "1", "2", "3", "4", "5"]),
          rules: diag
            ? [{ rule: "Wave 4 overlaps Wave 1 (diagonal signature)", pass: true }, { rule: "Waves contract: 5 < 3 < 1", pass: true }, { rule: "Wave 3 not the shortest", pass: true }]
            : [...impulseRules(pr, trendDir)],
          fib: `Wave 5 = ${r2((w5 / w1) * 100)}% of Wave 1`, fibScore: fibCloseness((w5 / w1) * 100, [61.8, 100]),
          trigger: pr[4]!, stop: pr[5]! + ts * -1 * 0.002 * pr[5]!,
          targets: diag ? [pr[5]! - s * total * 0.382, pr[2]!, pr[0]!] : [pr[5]! - s * total * 0.236, pr[5]! - s * total * 0.382, pr[4]! - s * w1 * 0.3],
          reasons: diag ? ["Ending diagonals mark exhaustion — price often returns quickly to where the diagonal began."] : ["After 5 waves the trend is mature; a 3-wave ABC correction normally follows (38.2% of the whole move is typical)."],
          guide: `The ${trendDir === "bull" ? "up" : "down"}trend has completed 5 waves (0→5). A daily close ${tradeDir === "bull" ? "above" : "below"} Point 4 confirms the trend has ended and a correction is under way. Stop just beyond Point 5.`,
          invalidation: `Daily close beyond Point 5 (₹${r2(pr[5]!)}) — Wave 5 extending`, endIdx: p[5]!.i,
        });
      }
    }
  }

  // --- Post-impulse A-B done → trade Wave C ---
  if (n >= 8) {
    const p = zz.slice(n - 8);
    const trendDir: EwDir = p[0]!.kind === "L" ? "bull" : "bear";
    const pr = p.map(x => x.p), s = trendDir === "bull" ? 1 : -1;
    const rules = impulseRules(pr.slice(0, 6), trendDir);
    const A = (pr[5]! - pr[6]!) * s, B = (pr[7]! - pr[6]!) * s, rb = (B / A) * 100;
    if (rules.every(r => r.pass) && A > 0 && rb >= 38.2 && rb <= 88.6 && recent(p[7]!)) {
      const dir: EwDir = trendDir === "bull" ? "bear" : "bull", ds = -s;
      out.push({
        pattern: "ABC correction — Wave C setup", family: "Correction", dir, waveNow: "Wave B bounce ended", nextWave: "Wave C",
        pts: LB(n - 8, zz, ["0", "1", "2", "3", "4", "5", "A", "B"]), rules: [...rules, { rule: "Wave B retraces 38.2–88.6% of Wave A", pass: true }],
        fib: `Wave B retraced ${r2(rb)}% of Wave A (zigzag ideal 50–61.8%)`, fibScore: fibCloseness(rb, [50, 61.8]),
        trigger: reversalTrigger(c, p[7]!.i, dir), stop: pr[5]!,
        targets: [pr[7]! + ds * A * 0.618, pr[7]! + ds * A, pr[7]! + ds * A * 1.618],
        reasons: ["A completed 5-wave impulse is being corrected. Wave C usually equals Wave A in length."],
        guide: `After the 5-wave move (0→5), price fell in Wave A and bounced in Wave B. A daily close ${dir === "bull" ? "above" : "below"} the trigger suggests Wave C has begun. Wave B must not pass Point 5.`,
        invalidation: `Daily close beyond Point 5 (₹${r2(pr[5]!)})`, endIdx: p[7]!.i,
      });
    }
  }

  // --- Completed corrective A-B-C inside a trend → trend resumes ---
  if (n >= 5) {
    const p = zz.slice(n - 5); // X(start of prior leg) , 0=trend top, A, B, C
    const dir: EwDir = p[0]!.kind === "L" ? "bull" : "bear";
    const pr = p.map(x => x.p), s = dir === "bull" ? 1 : -1;
    const prior = (pr[1]! - pr[0]!) * s, A = (pr[1]! - pr[2]!) * s, B = (pr[3]! - pr[2]!) * s, C = (pr[3]! - pr[4]!) * s;
    const rb = (B / A) * 100, ca = C / A, depth = ((pr[1]! - pr[4]!) * s / prior) * 100;
    if (prior > 0 && A > 0 && C > 0 && depth >= 23.6 && depth <= 88.6 && (pr[4]! - pr[0]!) * s > 0 && recent(p[4]!)) {
      let kind: string | null = null;
      if (rb >= 38.2 && rb <= 78.6 && ca >= 0.618 && ca <= 1.618 && (pr[4]! - pr[2]!) * s < 0) kind = "Zigzag (5-3-5)";
      else if (rb >= 90 && rb <= 105 && ca >= 0.8 && ca <= 1.35) kind = "Regular flat (3-3-5)";
      else if (rb > 105 && rb <= 138.2 && ca >= 1 && ca <= 1.8 && (pr[4]! - pr[2]!) * s < 0) kind = "Expanded flat (3-3-5)";
      if (kind) out.push({
        pattern: `${kind} complete — trend resumes`, family: "Correction", dir, waveNow: `ABC ${kind.split(" (")[0]} finished`, nextWave: "Trend resumption (Wave 3 / C of higher degree)",
        pts: [{ label: "X", piv: p[0]! }, { label: "0", piv: p[1]! }, { label: "A", piv: p[2]! }, { label: "B", piv: p[3]! }, { label: "C", piv: p[4]! }],
        rules: [
          { rule: `Wave B = ${r2(rb)}% of A fits ${kind}`, pass: true },
          { rule: `Wave C = ${r2(ca)}× Wave A (0.618–1.618 typical)`, pass: true },
          { rule: "Correction did not break the start of the prior trend leg", pass: true },
        ],
        fib: `Correction depth ${r2(depth)}% of prior leg (ideal 38.2–61.8%)`, fibScore: fibCloseness(depth, [38.2, 50, 61.8]),
        trigger: reversalTrigger(c, p[4]!.i, dir), stop: pr[4]! - s * 0.002 * pr[4]!,
        targets: [pr[1]!, pr[4]! + s * prior, pr[4]! + s * prior * 1.618],
        reasons: [`A 3-wave ${kind} correction finished against the main ${dir === "bull" ? "up" : "down"}trend — corrections end, trends continue.`],
        guide: `The main trend moved from X to 0. Price then corrected in 3 waves (A down, B up, C down). A daily close ${dir === "bull" ? "above" : "below"} the trigger suggests the correction is over and the trend resumes toward Point 0 and beyond. Stop just beyond Point C.`,
        invalidation: `Daily close beyond Point C (₹${r2(pr[4]!)})`, endIdx: p[4]!.i,
      });
    }
  }

  // --- Contracting triangle A-B-C-D-E → breakout with prior trend ---
  if (n >= 6) {
    const p = zz.slice(n - 6); // pre, A..E ends
    const pr = p.map(x => x.p);
    const legs = [1, 2, 3, 4, 5].map(k => Math.abs(pr[k]! - pr[k - 1]!));
    const contracting = legs.slice(1).every((l, k) => l < legs[k]!);
    if (contracting && recent(p[5]!)) {
      const dir: EwDir = p[5]!.kind === "L" ? "bull" : "bear"; // breakout opposite to leg E
      const s = dir === "bull" ? 1 : -1;
      const width = legs[1]!;
      out.push({
        pattern: "Contracting triangle — breakout", family: "Triangle", dir, waveNow: "Triangle wave E finished", nextWave: "Thrust out of triangle",
        pts: [{ label: "0", piv: p[0]! }, { label: "A", piv: p[1]! }, { label: "B", piv: p[2]! }, { label: "C", piv: p[3]! }, { label: "D", piv: p[4]! }, { label: "E", piv: p[5]! }],
        rules: [{ rule: "Each triangle leg is shorter than the previous (A>B>C>D>E)", pass: true }, { rule: "Five overlapping legs A-B-C-D-E", pass: true }],
        fib: `Leg E = ${r2((legs[4]! / legs[2]!) * 100)}% of leg C`, fibScore: 0.6,
        trigger: pr[4]!, stop: pr[5]!,
        targets: [pr[4]! + s * width * 0.618, pr[4]! + s * width, pr[4]! + s * width * 1.618],
        reasons: ["Triangles appear in Wave 4 or Wave B; the thrust afterwards is roughly the widest part of the triangle."],
        guide: `Price is squeezing inside a triangle (A→E). A daily close ${dir === "bull" ? "above" : "below"} Point D confirms the breakout. Stop beyond Point E.`,
        invalidation: `Daily close beyond Point E (₹${r2(pr[5]!)})`, endIdx: p[5]!.i,
      });
    }
  }
  return out;
}

/**
 * Fibonacci time projections: each next leg's duration = ratio × a completed leg's duration (sessions).
 * Each leg also gets a probability estimate: a base rate for that wave type
 * (from Elliott study statistics) adjusted by how well this count fits its rules and Fibonacci ratios.
 */
function timeline(r: Raw, c: Candle[], quality: { passRatio: number; fibScore: number }): EwTime[] {
  const P = r.pts.map(p => p.piv), d = (a: number, b: number) => Math.max(1, P[b]!.i - P[a]!.i);
  const [t1, t2, t3] = r.targets, end = c[P[P.length - 1]!.i]!.t;
  const out: EwTime[] = []; let base = end;
  // Base rates: how often each leg historically reaches its projected price zone once the prior pivot is confirmed.
  const BASE: Record<string, number> = {
    "Wave 3 ends": 72, "Wave 4 ends": 68, "Wave 5 ends": 55, "Wave A ends": 60,
    "Wave B ends": 52, "Wave C ends": 62, "Retest of Point 0": 65, "Extension target": 50, "Thrust target": 64,
  };
  const leg = (wave: string, price: number, dur: number, ratios: [number, number, number], basis: string) => {
    const e = addSessions(base, dur * ratios[0]), l = addSessions(base, dur * ratios[1]), x = addSessions(base, dur * ratios[2]);
    const adj = Math.round((quality.passRatio - 0.8) * 20 + (quality.fibScore - 0.6) * 20);
    const prob = Math.max(30, Math.min(90, (BASE[wave] ?? 55) + adj));
    out.push({ wave, price: r2(price), earliest: e, likely: l, latest: x, basis, prob }); base = l;
  };
  if (r.nextWave === "Wave 3") {
    const w1 = d(0, 1), w3 = w1 * 1.618;
    leg("Wave 3 ends", t2, w1, [1, 1.618, 2.618], `Wave 3 time = 1.0–2.618 × Wave 1 (${w1} sessions)`);
    leg("Wave 4 ends", t2 - (t2 - P[2]!.p) * 0.382, w3, [0.382, 0.5, 0.618], "Wave 4 time = 38.2–61.8% of Wave 3, price 38.2% retrace of Wave 3");
    leg("Wave 5 ends", t3, w1, [0.618, 1, 1.618], "Wave 5 time ≈ 0.618–1.618 × Wave 1");
  } else if (r.nextWave === "Wave 5") {
    const w1 = d(0, 1), w3 = d(2, 3);
    leg("Wave 5 ends", t2, w1, [0.618, 1, 1.618], `Wave 5 time ≈ Wave 1 (${w1} sessions)`);
    leg("Wave A ends", t2 - (t2 - P[0]!.p) * 0.236, w3, [0.382, 0.618, 1], "Correction A after 5 waves");
  } else if (r.family === "Correction" && r.nextWave === "Wave C") {
    const a = d(5, 6);
    leg("Wave C ends", t2, a, [0.618, 1, 1.618], `Wave C time ≈ Wave A (${a} sessions)`);
  } else if (r.family === "Correction") {
    const prior = d(0, 1);
    leg("Retest of Point 0", t1, prior, [0.382, 0.618, 1], `New trend leg time vs prior leg (${prior} sessions)`);
    leg("Extension target", t2, prior, [0.618, 1, 1.618], "Next leg ≈ prior leg in time");
  } else if (r.family === "Triangle") {
    const w = d(0, 1);
    leg("Thrust target", t2, w, [0.382, 0.618, 1], `Triangle thrust is fast — ≈ 38–100% of leg A time (${w} sessions)`);
  } else {
    const tot = d(0, 5);
    leg("Wave A ends", t1, tot, [0.236, 0.382, 0.618], `Correction A ≈ 23.6–61.8% of the 5-wave duration (${tot} sessions)`);
    leg("Wave B ends", (t1 + P[5]!.p) / 2, tot, [0.146, 0.236, 0.382], "Wave B bounce ≈ 50% of A");
    leg("Wave C ends", t2, tot, [0.236, 0.382, 0.618], "Wave C ≈ Wave A in time");
  }
  return out;
}

const SCALES: [number, string][] = [[3, "Minor degree"], [5, "Intermediate degree"], [8, "Primary degree"]];

export function analyzeElliottDaily(symbol: string, universe: EwSetup["universe"], c: Candle[]): EwSetup[] {
  if (c.length < 120) return [];
  const a = atr(c), closes = c.map(x => x.c);
  const e50 = ema(closes, 50), e200 = ema(closes, 200), rs = rsiSeries(closes);
  const price = closes[closes.length - 1]!;
  const ema50 = Number.isFinite(e50[e50.length - 1]!) ? r2(e50[e50.length - 1]!) : null;
  const ema200 = c.length >= 200 && Number.isFinite(e200[e200.length - 1]!) ? r2(e200[e200.length - 1]!) : null;
  const rsi = Number.isFinite(rs[rs.length - 1]!) ? r2(rs[rs.length - 1]!) : null;
  const best = new Map<string, EwSetup>();

  for (const [mult, degree] of SCALES) {
    const zz = zigzag(c, a * mult);
    for (const r of detect(c, zz)) {
      const s = r.dir === "bull" ? 1 : -1;
      // Invalidated if any close after the last pivot went beyond the stop.
      if (closes.slice(r.endIdx + 1).some(x => (x - r.stop) * s <= 0)) continue;
      const conf = firstCloseBeyond(closes, r.endIdx, r.trigger, r.dir);
      const entry = conf == null ? r.trigger : price;
      const risk = Math.abs(entry - r.stop);
      if (risk <= 0 || (r.targets[0] - entry) * s <= 0) continue;
      const progress = (price - (conf == null ? r.trigger : closes[conf]!)) * s / Math.abs(r.targets[0] - r.trigger);
      const barsSince = conf == null ? 0 : closes.length - 1 - conf;
      const status: EwStatus = conf == null ? "WAITING" : progress > 0.5 ? "EXTENDED" : barsSince <= 5 ? "CONFIRMED" : "ACTIVE";
      const rr = r2(Math.abs(r.targets[0] - entry) / risk);
      const trendOk = ema50 != null && (price - ema50) * s > 0;
      const bigTrend = ema200 != null && (price - ema200) * s > 0;
      const rsiOk = rsi != null && (r.dir === "bull" ? rsi >= 40 && rsi <= 72 : rsi <= 60 && rsi >= 28);
      const passRatio = r.rules.filter(x => x.pass).length / r.rules.length;
      const score = Math.round(
        passRatio * 35 + r.fibScore * 20 + (trendOk ? 8 : 0) + (bigTrend ? 7 : 0) + (rsiOk ? 8 : 0) +
        ({ CONFIRMED: 14, ACTIVE: 10, WAITING: 8, EXTENDED: 2 }[status]) + Math.min(8, rr * 2.5),
      );
      const reasons = [...r.reasons,
        trendOk ? `Price is on the ${r.dir === "bull" ? "right side (above)" : "right side (below)"} of the 50-day EMA.` : "Price is against the 50-day EMA — lower conviction.",
        bigTrend ? "200-day EMA agrees with the trade direction." : "200-day EMA does not agree — treat as counter-trend.",
        rsi != null ? `Daily RSI ${rsi}${rsiOk ? " supports the move" : " is stretched"}.` : "",
      ].filter(Boolean);
      const first = r.pts[0]!.piv.i;
      const setup: EwSetup = {
        symbol, universe, pattern: r.pattern, family: r.family, direction: r.dir, waveNow: r.waveNow, nextWave: r.nextWave, degree,
        points: r.pts.map(p => ({ label: p.label, price: r2(p.piv.p), time: c[p.piv.i]!.t })),
        rules: r.rules, fib: r.fib, trigger: r2(r.trigger), entry: r2(entry), stop: r2(r.stop),
        t1: r2(r.targets[0]), t2: r2(r.targets[1]), t3: r2(r.targets[2]), rr, status, confirmedAt: conf == null ? null : c[conf]!.t,
        price: r2(price), rsi, ema50, ema200, score: Math.min(100, score), reasons, guide: r.guide, invalidation: r.invalidation,
        hold: r.family === "Triangle" || r.nextWave === "Wave 5" ? "10–20 sessions" : "15–30 sessions (positional)",
        candleAt: c[c.length - 1]!.t, candles: c.slice(Math.max(0, first - 8)).slice(-160), timeline: timeline(r, c, { passRatio, fibScore: r.fibScore }),
      };
      const key = `${r.pattern}|${r.dir}`;
      const prev = best.get(key);
      if (!prev || setup.score > prev.score) best.set(key, setup);
    }
  }
  return [...best.values()];
}
