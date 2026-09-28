/** High-Probability Multi-Timeframe Scanner — pure engine (client-safe, no I/O).
 *  Chart patterns + Elliott Wave on real OHLCV. Only completed candles are used. */
import { ema, rsiSeries, type Candle } from "./indicators";

export type Style = "intraday" | "swing" | "positional";
export type Dir = "bull" | "bear";
export type Quality = "HIGH-CONFLUENCE" | "CONFIRMED" | "DEVELOPING" | "WATCHLIST" | "REJECTED";
export type Timing = "FORMING" | "TRIGGERED" | "RETEST" | "ACTIVE" | "EXTENDED" | "INVALIDATED";
export type Category = "pattern" | "elliott";
export type Universe = "index" | "fno" | "other";

export type TfSet = { tf5?: Candle[]; tf15?: Candle[]; tf60?: Candle[]; d?: Candle[] };

export type ElliottPoint = { label: "0" | "1" | "2" | "3" | "4"; price: number; time: number };
export type ElliottGuide = {
  sequence: "wave3" | "wave5";
  points: ElliottPoint[];
  impulseSize: number;
  retracementPct: number;
  validRetracement: string;
  triggerKind: "early" | "classic";
  trigger: number;
  confirmation: string;
  rules: string[];
};

export type HpSetup = {
  symbol: string; universe: Universe; category: Category; style: Style; direction: Dir;
  setup: string; timeframe: string; price: number; level: number;
  entry: number; stop: number; t1: number; t2: number; t3: number; rr: number;
  rsi: { w: number | null; d: number | null; h4: number | null; h1: number | null; m15: number | null; m5: number | null };
  rsiBase: number | null;
  ema: { e20: number | null; e50: number | null; e200: number | null };
  bb: { "15m": BbCheck | null; "1h": BbCheck | null; d: BbCheck | null };
  relVol: number | null; wave: string | null; elliott: ElliottGuide | null; guidance: string; quality: Quality; timing: Timing; score: number;
  breakdown: { k: string; pts: number; max: number; why: string }[];
  confirmations: string[]; invalidation: string; rejectReason: string | null;
  chart: Candle[]; chartTf: string; lines: { label: string; y: number; kind: "level" | "stop" | "target" | "entry" }[];
};

const H = 3_600_000;
const last = <T,>(a: T[]) => a[a.length - 1]!;
const r2 = (v: number) => +v.toFixed(2);
const lastNum = (a: number[]) => { const v = a[a.length - 1]; return v === undefined || Number.isNaN(v) ? null : r2(v); };

export type BbCheck = { upper: number; mid: number; lower: number; close: number; state: "Above upper" | "Upper challenged" | "Inside" | "Lower challenged"; ok: boolean };
/** Bollinger Band (20, 2) on the latest COMPLETED candle. "ok" = price challenged the upper band (bull) — caller flips for bear. */
function bb(c: Candle[], period = 20, mult = 2): BbCheck | null {
  if (c.length < period) return null;
  const w = c.slice(-period).map(x => x.c);
  const mid = w.reduce((s, x) => s + x, 0) / period;
  const sd = Math.sqrt(w.reduce((s, x) => s + (x - mid) ** 2, 0) / period);
  const upper = mid + mult * sd, lower = mid - mult * sd, lc = c[c.length - 1]!;
  const state = lc.c > upper ? "Above upper" : lc.h >= upper ? "Upper challenged" : lc.l <= lower ? "Lower challenged" : "Inside";
  return { upper: r2(upper), mid: r2(mid), lower: r2(lower), close: r2(lc.c), state, ok: state === "Above upper" || state === "Upper challenged" };
}

function bucket(c: Candle[], key: (t: number) => number): Candle[] {
  const out: Candle[] = []; let k = NaN;
  for (const x of c) {
    const kk = key(x.t); const cur = out[out.length - 1];
    if (kk !== k || !cur) { out.push({ ...x }); k = kk; }
    else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; cur.v += x.v; }
  }
  return out;
}
const IST = 5.5 * H;
/** 4H bars anchored to 09:15 IST (09:15–13:15, 13:15–close). */
export const to4h = (c: Candle[]) => bucket(c, t => { const m = (t + IST) % 86_400_000; const day = Math.floor((t + IST) / 86_400_000); return day * 2 + (m >= 13.25 * H ? 1 : 0); });
/** Weekly bars from daily (Monday-anchored). */
export const toWeekly = (c: Candle[]) => bucket(c, t => Math.floor((t + IST + 3 * 86_400_000) / (7 * 86_400_000)));

function atr(c: Candle[], n = 14) {
  const s = c.slice(-n - 1); let t = 0;
  for (let i = 1; i < s.length; i++) t += Math.max(s[i]!.h - s[i]!.l, Math.abs(s[i]!.h - s[i - 1]!.c), Math.abs(s[i]!.l - s[i - 1]!.c));
  return t / Math.max(1, s.length - 1);
}
const rsiLast = (c?: Candle[]) => { if (!c || c.length < 20) return null; const s = rsiSeries(c.map(x => x.c)); const v = last(s); return Number.isFinite(v) ? r2(v) : null; };

type Piv = { i: number; p: number; kind: "H" | "L" };
/** Confirmed pivots (k bars each side) — the last k bars can never be a pivot, so no look-ahead. */
function pivots(c: Candle[], k = 3): Piv[] {
  const out: Piv[] = [];
  for (let i = k; i < c.length - k; i++) {
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (c[j]!.h >= c[i]!.h) hi = false; if (c[j]!.l <= c[i]!.l) lo = false; }
    if (hi) out.push({ i, p: c[i]!.h, kind: "H" });
    if (lo) out.push({ i, p: c[i]!.l, kind: "L" });
  }
  return out;
}
/** Alternating zigzag with ATR-scaled minimum swing. */
function zigzag(c: Candle[], minMove: number): Piv[] {
  const zz: Piv[] = [];
  for (const p of pivots(c, 2)) {
    const prev = zz[zz.length - 1];
    if (!prev) { zz.push(p); continue; }
    if (prev.kind === p.kind) { if ((p.kind === "H" && p.p > prev.p) || (p.kind === "L" && p.p < prev.p)) zz[zz.length - 1] = p; continue; }
    if (Math.abs(p.p - prev.p) >= minMove) zz.push(p);
  }
  return zz;
}

type Raw = { setup: string; dir: Dir; level: number; stop: number; height: number; breakIdx: number | null; quality: number; wave?: string; elliott?: ElliottGuide; t?: [number, number, number]; notes: string[] };

function patterns(c: Candle[]): Raw[] {
  const out: Raw[] = []; const n = c.length; if (n < 40) return out;
  const a = atr(c); const px = last(c).c; const piv = pivots(c, 3).filter(p => p.i >= n - 80);
  const highs = piv.filter(p => p.kind === "H"), lows = piv.filter(p => p.kind === "L");
  const firstClose = (lvl: number, dir: Dir, from: number) => {
    for (let i = Math.max(from, n - 12); i < n; i++) if (dir === "bull" ? c[i]!.c > lvl && c[i - 1]!.c <= lvl : c[i]!.c < lvl && c[i - 1]!.c >= lvl) return i;
    return null;
  };
  const tol = (x: number) => x * 0.006 + a * 0.25;

  // Horizontal resistance / ascending triangle / double bottom (and mirrors)
  for (const dir of ["bull", "bear"] as Dir[]) {
    const S = dir === "bull" ? highs : lows, O = dir === "bull" ? lows : highs;
    for (let j = S.length - 1; j >= 1 && j >= S.length - 4; j--) {
      const lvlPts = S.slice(0, j + 1).filter(p => Math.abs(p.p - S[j]!.p) <= tol(S[j]!.p));
      if (lvlPts.length < 2) continue;
      const level = lvlPts.reduce((s, p) => s + p.p, 0) / lvlPts.length;
      const between = O.filter(p => p.i > lvlPts[0]!.i && p.i < n);
      if (!between.length) continue;
      const extreme = dir === "bull" ? Math.min(...between.map(p => p.p)) : Math.max(...between.map(p => p.p));
      const height = Math.abs(level - extreme); if (height < a) continue;
      const rising = between.length >= 2 && (dir === "bull" ? between[between.length - 1]!.p > between[0]!.p : between[between.length - 1]!.p < between[0]!.p);
      const bi = firstClose(level, dir, S[j]!.i + 1);
      const name = dir === "bull" ? (lvlPts.length >= 3 ? "Triple Top Breakout" : rising ? "Ascending Triangle" : "Horizontal Resistance Breakout")
        : (lvlPts.length >= 3 ? "Triple Bottom Breakdown" : rising ? "Descending Triangle" : "Horizontal Support Breakdown");
      const stopPiv = dir === "bull" ? between[between.length - 1]!.p : between[between.length - 1]!.p;
      out.push({ setup: name, dir, level: r2(level), stop: stopPiv, height, breakIdx: bi, quality: Math.min(25, 12 + lvlPts.length * 3 + (rising ? 4 : 0)),
        notes: [`${lvlPts.length} touches of ${dir === "bull" ? "resistance" : "support"} ₹${r2(level)}`, `Pattern height ₹${r2(height)}`] });
      break;
    }
    // Double bottom / top: two equal extremes with a neckline between
    const E = dir === "bull" ? lows : highs, N = dir === "bull" ? highs : lows;
    for (let j = E.length - 1; j >= 1 && j >= E.length - 3; j--) {
      const e2 = E[j]!, e1 = E[j - 1]!;
      if (Math.abs(e1.p - e2.p) > tol(e1.p) * 1.5 || e2.i - e1.i < 5) continue;
      const neck = N.filter(p => p.i > e1.i && p.i < e2.i); if (!neck.length) continue;
      const nl = dir === "bull" ? Math.max(...neck.map(p => p.p)) : Math.min(...neck.map(p => p.p));
      const height = Math.abs(nl - (e1.p + e2.p) / 2); if (height < a * 1.5) continue;
      out.push({ setup: dir === "bull" ? "Double Bottom" : "Double Top", dir, level: r2(nl), stop: dir === "bull" ? Math.min(e1.p, e2.p) : Math.max(e1.p, e2.p), height,
        breakIdx: firstClose(nl, dir, e2.i + 1), quality: 20, notes: [`Twin ${dir === "bull" ? "lows" : "highs"} ₹${r2(e1.p)} / ₹${r2(e2.p)}`, `Neckline ₹${r2(nl)}`] });
      break;
    }
    // Trendline break: 3 descending highs (bull) / ascending lows (bear) → line from last two
    const T = dir === "bull" ? highs : lows;
    if (T.length >= 3) {
      const [p1, p2, p3] = T.slice(-3) as [Piv, Piv, Piv];
      const ok = dir === "bull" ? p1.p > p2.p && p2.p > p3.p : p1.p < p2.p && p2.p < p3.p;
      if (ok) {
        const slope = (p3.p - p2.p) / (p3.i - p2.i);
        const lineAt = (i: number) => p3.p + slope * (i - p3.i);
        let bi: number | null = null;
        for (let i = Math.max(p3.i + 1, n - 12); i < n; i++) if (dir === "bull" ? c[i]!.c > lineAt(i) && c[i - 1]!.c <= lineAt(i - 1) : c[i]!.c < lineAt(i) && c[i - 1]!.c >= lineAt(i - 1)) { bi = i; break; }
        const O2 = (dir === "bull" ? lows : highs).filter(p => p.i > p1.i);
        const wedge = O2.length >= 2 && (dir === "bull" ? O2[O2.length - 1]!.p < O2[0]!.p : O2[O2.length - 1]!.p > O2[0]!.p);
        const ext = O2.length ? (dir === "bull" ? Math.min(...O2.map(p => p.p)) : Math.max(...O2.map(p => p.p))) : px - (dir === "bull" ? 2 : -2) * a;
        const lvl = lineAt(bi ?? n - 1);
        out.push({ setup: dir === "bull" ? (wedge ? "Falling Wedge" : "Trendline Breakout") : (wedge ? "Rising Wedge" : "Trendline Breakdown"), dir, level: r2(lvl),
          stop: ext, height: Math.abs(p1.p - ext), breakIdx: bi, quality: wedge ? 21 : 17, notes: [`Trendline through swing points ₹${r2(p1.p)} → ₹${r2(p2.p)} → ₹${r2(p3.p)}`] });
      }
    }
    // Flag: pole ≥ 3×ATR in ≤ 8 bars, then ≤ 12-bar tight flag retracing < 50%
    for (let end = n - 3; end >= n - 14 && end > 10; end--) {
      const flag = c.slice(end, n - 1); if (flag.length < 3) continue;
      const poleStart = c[end - 8]!, poleEnd = c[end]!;
      const pole = dir === "bull" ? poleEnd.h - poleStart.l : poleStart.h - poleEnd.l;
      if (pole < 3 * a) continue;
      const fh = Math.max(...flag.map(x => x.h)), fl = Math.min(...flag.map(x => x.l));
      if (fh - fl > pole * 0.5) continue;
      const level = dir === "bull" ? fh : fl;
      out.push({ setup: dir === "bull" ? "Bull Flag" : "Bear Flag", dir, level: r2(level), stop: dir === "bull" ? fl : fh, height: pole,
        breakIdx: dir === "bull" ? (last(c).c > fh ? n - 1 : null) : (last(c).c < fl ? n - 1 : null), quality: 19, notes: [`Pole ₹${r2(pole)} (${(pole / a).toFixed(1)}× ATR)`, `Flag ${flag.length} bars, range ₹${r2(fh - fl)}`] });
      break;
    }
  }
  return out;
}

/** Early reversal trigger inside a corrective leg: the last minor swing high (bull) / low (bear)
 *  formed between the correction's start and end. Breaking it = the correction has ended. */
function minorTrigger(c: Candle[], from: number, to: number, dir: Dir): number | null {
  const kind = dir === "bull" ? "H" : "L";
  const m = pivots(c, 1).filter(p => p.kind === kind && p.i > from && p.i < to);
  if (m.length) return m[m.length - 1]!.p;
  const seg = c.slice(to, Math.min(c.length, to + 3));
  if (!seg.length) return null;
  return dir === "bull" ? Math.max(...seg.map(x => x.h)) : Math.min(...seg.map(x => x.l));
}
function firstCloseBeyond(c: Candle[], from: number, lvl: number, s: number): number | null {
  for (let i = Math.max(1, from); i < c.length; i++) if ((c[i]!.c - lvl) * s > 0 && (c[i - 1]!.c - lvl) * s <= 0) return i;
  return null;
}

export function validateWave2Structure(p0: number, p1: number, p2: number, dir: Dir, minImpulse: number) {
  const s = dir === "bull" ? 1 : -1;
  const impulse = (p1 - p0) * s;
  const retracement = impulse > 0 ? ((p1 - p2) * s) / impulse : NaN;
  return {
    valid: impulse >= minImpulse && retracement >= 0.382 && retracement <= 0.886 && (p2 - p0) * s > 0,
    impulse,
    retracementPct: Number.isFinite(retracement) ? r2(retracement * 100) : null,
  };
}

export function findFirstWaveConfirmation(closes: number[], from: number, trigger: number, dir: Dir): number | null {
  const s = dir === "bull" ? 1 : -1;
  for (let i = Math.max(1, from); i < closes.length; i++) {
    const close = closes[i], previous = closes[i - 1];
    if (close != null && previous != null && (close - trigger) * s > 0 && (previous - trigger) * s <= 0) return i;
  }
  return null;
}

function elliott(c: Candle[]): Raw[] {
  const out: Raw[] = []; if (c.length < 50) return out;
  const a = atr(c);
  // Try a couple of swing sizes so both larger and smaller degree counts are found.
  for (const mult of [2.5, 1.8]) {
    const zz = zigzag(c, a * mult);
    for (const dir of ["bull", "bear"] as Dir[]) {
      const s = dir === "bull" ? 1 : -1;
      const startK = dir === "bull" ? "L" : "H";
      // ---- Wave 2 complete → Wave 3 (p2 must be the latest or second-latest swing) ----
      for (let k = zz.length - 3; k >= Math.max(0, zz.length - 4); k--) {
        const [p0, p1, p2] = zz.slice(k, k + 3) as [Piv, Piv, Piv];
        if (!p2 || p0.kind !== startK) continue;
        const validation = validateWave2Structure(p0.p, p1.p, p2.p, dir, a * 2);
        if (!validation.valid || validation.retracementPct == null) continue;
        const w1 = validation.impulse;
        const ret = validation.retracementPct / 100;
        // Nothing after p2 may have violated the W2 low/high
        if (c.slice(p2.i + 1).some(x => ((s > 0 ? x.l : x.h) - p2.p) * s < 0)) continue;
        const fib = Math.abs(ret - 0.618) < 0.08 ? 25 : Math.abs(ret - 0.5) < 0.08 ? 22 : 18;
        const t: [number, number, number] = [p2.p + s * w1, p2.p + s * 1.618 * w1, p2.p + s * 2.618 * w1];
        const wave = `W1 ₹${r2(p0.p)}→₹${r2(p1.p)} · W2 ₹${r2(p2.p)} (${(ret * 100).toFixed(1)}%)`;
        const retracementPct = r2(ret * 100);
        const p0Time = c[p0.i]?.t, p1Time = c[p1.i]?.t, p2Time = c[p2.i]?.t;
        if (p0Time == null || p1Time == null || p2Time == null) continue;
        const points: ElliottPoint[] = [
          { label: "0", price: r2(p0.p), time: p0Time },
          { label: "1", price: r2(p1.p), time: p1Time },
          { label: "2", price: r2(p2.p), time: p2Time },
        ];
        const rules = [
          `Wave 1 moved ₹${r2(w1)} from Point 0 to Point 1`,
          `Wave 2 retraced ${retracementPct}% of Wave 1 — inside the accepted 38.2–88.6% zone`,
          `Wave 2 held ${s > 0 ? "above" : "below"} Point 0 at ₹${r2(p0.p)}`,
          "All three points are confirmed pivots from completed candles",
        ];
        const notes = [...rules];
        // A) Early: break of the minor swing inside Wave 2 → Wave 3 starting
        const mt = minorTrigger(c, p1.i, p2.i, dir);
        if (mt != null && (p1.p - mt) * s > 0) {
          const trigger = r2(mt);
          out.push({ setup: dir === "bull" ? "Wave 3 Start Long (W2 complete)" : "Wave 3 Start Short (W2 complete)", dir, level: r2(mt), stop: p2.p, height: w1,
            breakIdx: firstCloseBeyond(c, p2.i + 1, mt, s), quality: fib, wave, t,
            elliott: { sequence: "wave3", points, impulseSize: r2(w1), retracementPct, validRetracement: "38.2–88.6%", triggerKind: "early", trigger,
              confirmation: `A completed candle must close ${s > 0 ? "above" : "below"} the internal Wave 2 reversal level at ₹${trigger}.`, rules },
            notes: [...notes, `Close ${s > 0 ? "above" : "below"} Wave-2 minor swing ₹${trigger} confirms Wave 3 has begun`] });
        }
        // B) Classic: close beyond Wave 1 end → Wave 3 confirmed
        const classicTrigger = r2(p1.p);
        out.push({ setup: dir === "bull" ? "Wave 3 Breakout Long (W1 high taken)" : "Wave 3 Breakdown Short (W1 low taken)", dir, level: r2(p1.p), stop: p2.p, height: w1,
          breakIdx: firstCloseBeyond(c, p2.i + 1, p1.p, s), quality: Math.min(25, fib + 2), wave, t,
          elliott: { sequence: "wave3", points, impulseSize: r2(w1), retracementPct, validRetracement: "38.2–88.6%", triggerKind: "classic", trigger: classicTrigger,
            confirmation: `A completed candle must close ${s > 0 ? "above" : "below"} Point 1 at ₹${classicTrigger} for classic Wave 3 confirmation.`, rules },
          notes: [...notes, `Close ${s > 0 ? "above" : "below"} Wave 1 end ₹${classicTrigger} confirms Wave 3`] });
        break;
      }
      // ---- Wave 4 complete → Wave 5 (p4 = latest or second-latest swing) ----
      for (let k = zz.length - 5; k >= Math.max(0, zz.length - 6); k--) {
        const pts = zz.slice(k, k + 5); if (pts.length < 5) continue;
        const [p0, p1, p2, p3, p4] = pts as [Piv, Piv, Piv, Piv, Piv];
        if (p0.kind !== startK) continue;
        const w1 = (p1.p - p0.p) * s, w3 = (p3.p - p2.p) * s;
        if (w1 <= 0 || w3 <= 0 || (p2.p - p0.p) * s <= 0 || (p3.p - p1.p) * s <= 0) continue;
        if ((p4.p - p1.p) * s <= 0) continue;          // W4 must not overlap W1
        if (w3 < w1 * 0.618) continue;                  // W3 not too short
        const w4r = ((p3.p - p4.p) * s) / w3; if (w4r < 0.236 || w4r > 0.618) continue;
        if (c.slice(p4.i + 1).some(x => ((s > 0 ? x.l : x.h) - p4.p) * s < 0)) continue;
        const t: [number, number, number] = [p4.p + s * 0.618 * w1, p4.p + s * w1, p4.p + s * 0.618 * Math.abs(p3.p - p0.p)];
        const wave = `W3 ${(w3 / w1).toFixed(2)}× W1 · W4 retrace ${(w4r * 100).toFixed(1)}% of W3`;
        const retracementPct = r2(w4r * 100);
        const pointTimes = [p0, p1, p2, p3, p4].map(point => c[point.i]?.t);
        if (pointTimes.some(time => time == null)) continue;
        const points: ElliottPoint[] = [p0, p1, p2, p3, p4].map((point, index) => ({
          label: String(index) as ElliottPoint["label"], price: r2(point.p), time: pointTimes[index] ?? point.i,
        }));
        const rules = ["Wave 4 did not overlap Wave 1 territory", `Wave 3 = ${(w3 / w1).toFixed(2)}× Wave 1`, `Wave 4 retraced ${retracementPct}% of Wave 3 — inside the accepted 23.6–61.8% zone`, "All five points are confirmed pivots from completed candles"];
        const notes = [...rules];
        const mt = minorTrigger(c, p3.i, p4.i, dir);
        const lvl = mt != null && (p3.p - mt) * s > 0 ? mt : p3.p;
        const trigger = r2(lvl);
        out.push({ setup: dir === "bull" ? "Wave 5 Long (W4 complete)" : "Wave 5 Short (W4 complete)", dir, level: r2(lvl), stop: p4.p, height: w1,
          breakIdx: firstCloseBeyond(c, p4.i + 1, lvl, s), quality: Math.abs(w4r - 0.382) < 0.08 ? 20 : 17, wave, t,
          elliott: { sequence: "wave5", points, impulseSize: r2(w3), retracementPct, validRetracement: "23.6–61.8%", triggerKind: mt != null ? "early" : "classic", trigger,
            confirmation: `A completed candle must close ${s > 0 ? "above" : "below"} the Wave 4 reversal level at ₹${trigger}.`, rules },
          notes: [...notes, `Close ${s > 0 ? "above" : "below"} Wave-4 swing ₹${r2(lvl)} confirms Wave 5`] });
        break;
      }
    }
  }
  // De-duplicate identical counts found at both swing sizes
  const seen = new Set<string>();
  return out.filter(r => { const k = `${r.setup}-${r.level}-${r2(r.stop)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}


const STYLE_TF: Record<Style, { pattern: "tf15" | "tf60" | "d"; patternLabel: string; trigger: "tf5" | "tf15" | "h4"; triggerLabel: string }> = {
  intraday: { pattern: "tf15", patternLabel: "15M", trigger: "tf5", triggerLabel: "5M" },
  swing: { pattern: "tf60", patternLabel: "1H", trigger: "tf15", triggerLabel: "15M" },
  positional: { pattern: "d", patternLabel: "Daily", trigger: "h4", triggerLabel: "4H" },
};

export function analyzeSymbol(symbol: string, universe: Universe, style: Style, data: TfSet, minRR = 2): HpSetup[] {
  const d = data.d ?? [], w = toWeekly(d), h4 = data.tf60 ? to4h(data.tf60) : undefined;
  const tfMap = { tf5: data.tf5, tf15: data.tf15, tf60: data.tf60, d, h4 } as Record<string, Candle[] | undefined>;
  const cfg = STYLE_TF[style];
  const base = tfMap[cfg.pattern]; if (!base || base.length < 40) return [];
  const rsi = { w: rsiLast(w), d: rsiLast(d), h4: rsiLast(h4), h1: rsiLast(data.tf60), m15: rsiLast(data.tf15), m5: rsiLast(data.tf5) };
  const trig = tfMap[cfg.trigger];
  const a = atr(base); const n = base.length; const px = last(base).c;
  const closesBase = base.map(x => x.c);
  const emaVals = { e20: lastNum(ema(closesBase, 20)), e50: lastNum(ema(closesBase, 50)), e200: lastNum(ema(closesBase, 200)) };
  const rsiBase = rsiLast(base);
  const bbAll = { "15m": bb(data.tf15 ?? []), "1h": bb(data.tf60 ?? []), d: bb(d) };
  const vols = base.map(x => x.v); const avg20 = vols.slice(-21, -1).reduce((s, v) => s + v, 0) / 20;
  const hasVol = avg20 > 0;

  const out: HpSetup[] = [];
  const raws: [Category, Raw][] = [...patterns(base).map(r => ["pattern", r] as [Category, Raw]), ...elliott(base).map(r => ["elliott", r] as [Category, Raw])];
  for (const [category, r] of raws) {
    const s = r.dir === "bull" ? 1 : -1;
    const bi = r.breakIdx;
    const relVol = hasVol ? r2((bi != null ? base[bi]!.v : last(base).v) / avg20) : null;
    // Entry timing
    let timing: Timing = "FORMING";
    const dist = (px - r.level) * s;
    if (bi != null) {
      const since = n - 1 - bi;
      if ((px - r.stop) * s <= 0 || dist < -0.3 * a) timing = "INVALIDATED";
      else if (dist > 2 * a) timing = "EXTENDED";
      else if (since >= 2 && base.slice(bi + 1).some(x => Math.abs((s > 0 ? x.l : x.h) - r.level) <= 0.4 * a) && dist >= 0) timing = "RETEST";
      else if (since <= 2) timing = "TRIGGERED";
      else timing = "ACTIVE";
    } else if (dist < -(category === "elliott" ? 3 : 1.5) * a) continue; // too far from trigger — noise reduction
    // Plan
    const entry = bi != null ? px : r.level;
    let stop = r.stop;
    const minRisk = 0.5 * a;
    if ((entry - stop) * s < minRisk) stop = entry - s * minRisk;
    const risk = Math.abs(entry - stop);
    const t = r.t ?? [r.level + s * r.height, r.level + s * 1.618 * r.height, r.level + s * 2.618 * r.height];
    const rr = r2(((t[0] - entry) * s) / risk);
    // Confirmations
    const bc = bi != null ? base[bi]! : null;
    const bigCandle = !!bc && Math.abs(bc.c - bc.o) / Math.max(1e-9, bc.h - bc.l) >= 0.55 && bc.h - bc.l >= 1.1 * a
      && (s > 0 ? (bc.c - bc.l) / (bc.h - bc.l) >= 0.7 : (bc.h - bc.c) / (bc.h - bc.l) >= 0.7);
    const htfOk = s > 0 ? (rsi.w ?? 0) >= 60 && (rsi.d ?? 0) >= 60 : (rsi.w ?? 100) <= 40 && (rsi.d ?? 100) <= 40;
    const htfHalf = s > 0 ? (rsi.w ?? 0) >= 60 || (rsi.d ?? 0) >= 60 : (rsi.w ?? 100) <= 40 || (rsi.d ?? 100) <= 40;
    let ltfNote = "no LTF RSI data"; let ltfPts = 0;
    if (trig && trig.length > 20) {
      const rs = rsiSeries(trig.map(x => x.c)).slice(-6);
      const cur = last(rs); const th = s > 0 ? [50, 60] : [50, 40];
      const crossed = th.find(tv => rs.slice(0, -1).some(v => (v - tv) * s <= 0) && (cur - tv) * s > 0);
      if ((cur - th[1]!) * s > 0) { ltfPts = 10; ltfNote = `${cfg.triggerLabel} RSI ${cur.toFixed(1)} ${s > 0 ? "above 60" : "below 40"}${crossed ? ` (crossed ${crossed})` : ""}`; }
      else if (crossed) { ltfPts = 6; ltfNote = `${cfg.triggerLabel} RSI crossed ${crossed} (${cur.toFixed(1)})`; }
      else if ((cur - 50) * s > 0) { ltfPts = 4; ltfNote = `${cfg.triggerLabel} RSI ${cur.toFixed(1)} on correct side of 50`; }
      else ltfNote = `${cfg.triggerLabel} RSI ${cur.toFixed(1)} not confirming`;
    }
    const e20 = ema(base.map(x => x.c), 20), e50 = ema(base.map(x => x.c), 50);
    const tfAlign = [
      { l: "Weekly", c: w }, { l: "Daily", c: d }, { l: "4H", c: h4 }, { l: "1H", c: data.tf60 }, { l: "15M", c: data.tf15 },
    ].filter(x => x.c && x.c.length > 55).map(x => { const cl = x.c!.map(y => y.c); const a20 = last(ema(cl, 20)), a50 = last(ema(cl, 50)); return { l: x.l, ok: (a20 - a50) * s > 0 }; });
    const alignOk = tfAlign.filter(x => x.ok);
    const bd: HpSetup["breakdown"] = [];
    bd.push({ k: "Structure", pts: r.quality, max: 25, why: r.notes.join(" · ") });
    bd.push({ k: "HTF momentum", pts: htfOk ? 10 : htfHalf ? 5 : 0, max: 10, why: `Weekly RSI ${rsi.w ?? "—"} · Daily RSI ${rsi.d ?? "—"} (need ${s > 0 ? "≥ 60" : "≤ 40"})` });
    bd.push({ k: "LTF momentum", pts: ltfPts, max: 10, why: ltfNote });
    const vp = relVol == null ? 7 : relVol >= 2 ? 15 : relVol >= 1.5 ? 11 : relVol >= 1.1 ? 6 : 0;
    bd.push({ k: "Volume", pts: vp, max: 15, why: relVol == null ? "Index — exchange volume not reported (neutral)" : `${relVol}× 20-bar average on ${bi != null ? "breakout" : "latest"} candle` });
    bd.push({ k: "MTF alignment", pts: tfAlign.length ? Math.round((alignOk.length / tfAlign.length) * 15) : 0, max: 15, why: tfAlign.map(x => `${x.l} ${x.ok ? "✓" : "✗"}`).join(" · ") + " (EMA20 vs EMA50)" });
    const pa = (bigCandle ? 6 : 0) + (timing === "RETEST" ? 4 : bi != null && e20[bi] != null && (base[bi]!.c - e20[bi]!) * s > 0 ? 2 : 0);
    bd.push({ k: "Price action", pts: Math.min(10, pa), max: 10, why: `${bigCandle ? "Significant expansion candle" : "No significant breakout candle"}${timing === "RETEST" ? " · retest held" : ""}` });
    const rrp = rr >= 5 ? 15 : rr >= 3 ? 11 : rr >= 2 ? 8 : 0;
    bd.push({ k: "Risk/Reward", pts: rrp, max: 15, why: `1:${rr} to T1 ₹${r2(t[0])}` });
    const score = bd.reduce((x, y) => x + y.pts, 0);

    const conf: string[] = [...r.notes];
    if (bi != null) conf.push(`Candle closed ${s > 0 ? "above" : "below"} ₹${r.level}`);
    if (bigCandle) conf.push("Significant breakout candle (body ≥ 55%, ≥ 1.1× ATR, closed near extreme)");
    if (relVol != null && relVol >= 1.5) conf.push(`Volume expansion ${relVol}×`);
    if (htfOk) conf.push(`Weekly & Daily RSI ${s > 0 ? "≥ 60" : "≤ 40"}`);
    if (ltfPts >= 6) conf.push(ltfNote);
    // False breakout filter + quality
    let rejectReason: string | null = null;
    const since = bi != null ? n - 1 - bi : Infinity;
    const toT1 = (t[0] - r.level) * s;
    const progress = toT1 > 0 ? dist / toT1 : 1;
    if (timing === "INVALIDATED") rejectReason = "INVALIDATED — price back through level / stop";
    else if (bi == null) rejectReason = "NOT CONFIRMED — breakout candle has not closed yet";
    else if (timing === "EXTENDED" || progress >= 0.4) rejectReason = `LATE — price already ${Math.round(progress * 100)}% of the way to T1`;
    else if (since > (category === "elliott" ? 5 : 3) && timing !== "RETEST") rejectReason = `STALE — confirmed ${since} bars ago`;
    else if (rr < minRR) rejectReason = `REJECTED — INSUFFICIENT RISK/REWARD (1:${rr})`;
    let quality: Quality;
    if (rejectReason) quality = "REJECTED";
    else if (bi == null) quality = score >= 50 && htfHalf ? "DEVELOPING" : "WATCHLIST";
    else if (score >= 75 && htfOk && timing !== "EXTENDED") quality = "HIGH-CONFLUENCE";
    else if (score >= 58 && htfHalf) quality = "CONFIRMED";
    else quality = "WATCHLIST";

    const chart = base.slice(-90);
    const point2 = r.elliott?.points.find(point => point.label === (r.elliott?.sequence === "wave3" ? "2" : "4"));
    const waveName = r.elliott?.sequence === "wave3" ? "Wave 3" : "Wave 5";
    const stage = bi == null ? "is not confirmed yet" : timing === "INVALIDATED" ? "is invalidated" : timing === "EXTENDED" ? "is already extended" : `is ${timing.toLowerCase()}`;
    const guidance = r.elliott
      ? `${waveName} ${stage}. ${r.elliott.confirmation} ${bi == null ? "Wait; do not enter before confirmation." : timing === "EXTENDED" ? "Do not chase; wait for a controlled retest." : timing === "INVALIDATED" ? "No entry is valid under this count." : `The current plan uses ₹${r2(entry)} as entry and ₹${r2(stop)} as the protective stop.`} The count fails if a ${cfg.patternLabel} candle closes ${s > 0 ? "below" : "above"} ₹${r2(stop)}${point2 ? `, the Point ${point2.label} pivot` : ""}.`
      : `${r.setup}: act only after a completed candle confirms ₹${r.level}; use ₹${r2(stop)} as invalidation.`;
    out.push({
      symbol, universe, category, style, direction: r.dir, setup: r.setup, timeframe: `${cfg.patternLabel} pattern · ${cfg.triggerLabel} trigger`,
      price: r2(px), level: r.level, entry: r2(entry), stop: r2(stop), t1: r2(t[0]), t2: r2(t[1]), t3: r2(t[2]), rr,
      rsi, rsiBase, ema: emaVals, bb: bbAll, relVol, wave: r.wave ?? null, elliott: r.elliott ?? null, guidance, quality, timing, score, breakdown: bd, confirmations: conf,
      invalidation: `${cfg.patternLabel} close ${s > 0 ? "below" : "above"} ₹${r2(stop)}`, rejectReason,
      chart, chartTf: cfg.patternLabel,
      lines: [
        { label: "Level", y: r.level, kind: "level" }, { label: "Entry", y: r2(entry), kind: "entry" }, { label: "Stop", y: r2(stop), kind: "stop" },
        { label: "T1", y: r2(t[0]), kind: "target" }, { label: "T2", y: r2(t[1]), kind: "target" }, { label: "T3", y: r2(t[2]), kind: "target" },
      ],
    });
  }
  // Noise reduction: best setup per category + direction
  const best = new Map<string, HpSetup>();
  for (const s of out) { const k = `${s.category}-${s.direction}`; const b = best.get(k); if (!b || rank(s) > rank(b)) best.set(k, s); }
  return [...best.values()];
}
const QR: Record<Quality, number> = { "HIGH-CONFLUENCE": 4, CONFIRMED: 3, DEVELOPING: 2, WATCHLIST: 1, REJECTED: 0 };
export const rank = (s: HpSetup) => QR[s.quality] * 1000 + s.score;
