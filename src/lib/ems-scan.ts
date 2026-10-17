// EMA Strike — pure multi-timeframe EMA 20/50/200 condition engine. No I/O; tests use synthetic fixtures only.
import { ema, type Candle } from "./indicators";

export const EMS_TFS = ["M", "W", "D", "4H", "1H"] as const;
export type EmsTf = (typeof EMS_TFS)[number];
export const EMS_TF_LABEL: Record<EmsTf, string> = { M: "Monthly", W: "Weekly", D: "Daily", "4H": "4 Hours", "1H": "1 Hour" };
export const EMS_PERIODS = [20, 50, 200] as const;
export type EmsPeriod = (typeof EMS_PERIODS)[number];
export const EMS_CONDS = ["breakout", "breakdown", "near", "retestBull", "retestBear", "rejectBull", "rejectBear", "holdAbove", "holdBelow"] as const;
export type EmsCond = (typeof EMS_CONDS)[number];
export const EMS_COND_LABEL: Record<EmsCond, string> = {
  breakout: "Breakout Above", breakdown: "Breakdown Below", near: "Near EMA", retestBull: "Bullish Retest", retestBear: "Bearish Retest",
  rejectBull: "Bullish Rejection", rejectBear: "Bearish Rejection", holdAbove: "Holding Above", holdBelow: "Holding Below",
};
const BULL: EmsCond[] = ["breakout", "retestBull", "rejectBull", "holdAbove"];
const BEAR: EmsCond[] = ["breakdown", "retestBear", "rejectBear", "holdBelow"];
export const condDirection = (c: EmsCond): "BULL" | "BEAR" | "NEUTRAL" => (BULL.includes(c) ? "BULL" : BEAR.includes(c) ? "BEAR" : "NEUTRAL");

export type EmsSettings = {
  bufferMode: "pct" | "atr"; bufferPct: number; bufferAtr: number;
  crossWithin: number;            // breakout/breakdown may have occurred within the last N candles
  nearMode: "pct" | "atr"; nearPct: number; nearAtr: number;
  retestLookback: number; retestTolPct: number; retestVolume: boolean;
  rejectMode: "wick" | "close";
  holdCandles: number;
  volumeConfirm: boolean; minRelVol: number;
};
export const EMS_DEFAULT_SETTINGS: EmsSettings = {
  bufferMode: "pct", bufferPct: 0, bufferAtr: 0.25, crossWithin: 1, nearMode: "pct", nearPct: 0.5, nearAtr: 0.5,
  retestLookback: 10, retestTolPct: 0.5, retestVolume: false, rejectMode: "wick", holdCandles: 3, volumeConfirm: false, minRelVol: 1.5,
};

export type EmsEvent = {
  id: string; symbol: string; tf: EmsTf; period: EmsPeriod; cond: EmsCond; direction: "BULL" | "BEAR" | "NEUTRAL";
  price: number; prevClose: number; emaValue: number; emaPrev: number; distPct: number; distAtr: number | null;
  eventT: number; volume: number | null; relVol: number | null; strength: number; provisional: boolean;
  behaviour?: "Approaching" | "Moving away" | "Repeatedly testing"; side: "Above" | "Below"; note: string;
};

const r2 = (x: number) => +x.toFixed(2);

export function atrSeries(c: Candle[], p = 14): number[] {
  const out: number[] = new Array(c.length).fill(NaN);
  let s = 0;
  for (let i = 1; i < c.length; i++) {
    const a = c[i]!, b = c[i - 1]!, tr = Math.max(a.h - a.l, Math.abs(a.h - b.c), Math.abs(a.l - b.c));
    if (i <= p) { s += tr; if (i === p) out[i] = s / p; } else out[i] = (out[i - 1]! * (p - 1) + tr) / p;
  }
  return out;
}

/** Minimum candles before an EMA is treated as initialised (seed + warm-up). */
export const emaWarmup = (p: number) => p + 10;

export function detectEms(symbol: string, tf: EmsTf, c: Candle[], period: EmsPeriod, conds: EmsCond[], s: EmsSettings, provisional: boolean): EmsEvent[] {
  if (c.length < emaWarmup(period) + 2) return [];
  const cl = c.map(x => x.c), E = ema(cl, period), A = atrSeries(c), n = c.length - 1, last = c[n]!, prev = c[n - 1]!;
  const vols = c.slice(Math.max(0, n - 20), n).map(x => x.v), avgV = vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : 0;
  const hasVol = last.v > 0 && avgV > 0, relVol = hasVol ? last.v / avgV : null;
  const atr = Number.isFinite(A[n]!) ? A[n]! : null;
  const buf = (i: number) => (s.bufferMode === "pct" ? E[i]! * s.bufferPct / 100 : (Number.isFinite(A[i]!) ? A[i]! * s.bufferAtr : 0));
  const distPct = ((last.c - E[n]!) / E[n]!) * 100, distAtr = atr ? Math.abs(last.c - E[n]!) / atr : null;
  const volOk = !s.volumeConfirm || (relVol != null && relVol >= s.minRelVol);
  const out: EmsEvent[] = [];
  const push = (cond: EmsCond, eventT: number, strength: number, note: string, extra: Partial<EmsEvent> = {}) => out.push({
    id: `${symbol}|${tf}|${period}|${cond}|${eventT}`, symbol, tf, period, cond, direction: condDirection(cond),
    price: r2(last.c), prevClose: r2(prev.c), emaValue: r2(E[n]!), emaPrev: r2(E[n - 1]!), distPct: +distPct.toFixed(3), distAtr: distAtr == null ? null : +distAtr.toFixed(2),
    eventT, volume: hasVol ? last.v : null, relVol: relVol == null ? null : +relVol.toFixed(2), strength: +strength.toFixed(3), provisional,
    side: last.c >= E[n]! ? "Above" : "Below", note, ...extra,
  });
  // Most recent cross index within the given lookback (from below → above when bull).
  const crossAt = (bull: boolean, within: number, useBuf: boolean) => {
    for (let i = n; i >= Math.max(emaWarmup(period), n - within + 1); i--) {
      const b = useBuf ? buf(i) : 0;
      const before = bull ? c[i - 1]!.c <= E[i - 1]! : c[i - 1]!.c >= E[i - 1]!;
      const after = bull ? c[i]!.c > E[i]! + b : c[i]!.c < E[i]! - b;
      if (before && after) return i;
    }
    return -1;
  };

  for (const cond of conds) {
    if (cond === "breakout" || cond === "breakdown") {
      const bull = cond === "breakout", i = crossAt(bull, Math.max(1, s.crossWithin), true);
      const stillBeyond = bull ? last.c > E[n]! : last.c < E[n]!;
      if (i >= 0 && stillBeyond && volOk) push(cond, c[i]!.t, Math.abs(distPct), `${bull ? "Closed above" : "Closed below"} EMA ${period}${s.bufferMode === "atr" ? ` by > ${s.bufferAtr}×ATR` : s.bufferPct ? ` by > ${s.bufferPct}%` : ""} after trading ${bull ? "below" : "above"} it${provisional && i === n ? " (forming candle)" : ""}`);
    } else if (cond === "near") {
      const ok = s.nearMode === "pct" ? Math.abs(distPct) <= s.nearPct : distAtr != null && distAtr <= s.nearAtr;
      if (!ok) continue;
      const thr = (i: number) => (s.nearMode === "pct" ? E[i]! * s.nearPct / 100 : (Number.isFinite(A[i]!) ? A[i]! * s.nearAtr : 0));
      let touches = 0;
      for (let i = n - 4; i <= n; i++) if (c[i]!.l <= E[i]! + thr(i) && c[i]!.h >= E[i]! - thr(i)) touches++;
      const prevDist = Math.abs(prev.c - E[n - 1]!) / E[n - 1]!, nowDist = Math.abs(distPct) / 100;
      const behaviour = touches >= 3 ? "Repeatedly testing" : nowDist < prevDist ? "Approaching" : "Moving away";
      push(cond, last.t, Math.abs(distPct), `Within ${s.nearMode === "pct" ? `${s.nearPct}%` : `${s.nearAtr}×ATR`} of EMA ${period}; proximity only, not a breakout or breakdown`, { behaviour });
    } else if (cond === "retestBull" || cond === "retestBear") {
      const bull = cond === "retestBull";
      const cross = crossAt(bull, s.retestLookback + 1, false);
      if (cross < 0 || cross >= n) continue; // needs a prior crossing, then later candles
      let touched = -1;
      for (let i = cross + 1; i <= n; i++) {
        const tol = E[i]! * s.retestTolPct / 100;
        if (bull ? c[i]!.l <= E[i]! + tol : c[i]!.h >= E[i]! - tol) touched = i;
      }
      if (touched < 0 || n - touched > 1) continue; // retest must be current or previous candle
      const holds = bull ? last.c > E[n]! : last.c < E[n]!;
      const rvOk = !s.retestVolume || (relVol != null && relVol >= s.minRelVol);
      if (holds && rvOk) push(cond, c[touched]!.t, Math.abs(distPct), `Crossed ${bull ? "above" : "below"} EMA ${period} ${n - cross} candles ago, returned to test it and ${bull ? "held above" : "stayed below"}`);
    } else if (cond === "rejectBull" || cond === "rejectBear") {
      const bull = cond === "rejectBull";
      const pierced = s.rejectMode === "wick" ? (bull ? last.l <= E[n]! : last.h >= E[n]!) : (bull ? prev.c < E[n - 1]! : prev.c > E[n - 1]!);
      const reclaimed = bull ? last.c > E[n]! && last.c > last.o : last.c < E[n]! && last.c < last.o;
      if (pierced && reclaimed && volOk) {
        const wick = bull ? Math.min(last.o, last.c) - last.l : last.h - Math.max(last.o, last.c);
        push(cond, last.t, (wick / Math.max(1e-9, last.h - last.l)) * 100, `${s.rejectMode === "wick" ? "Wick" : "Prior close"} ${bull ? "below" : "above"} EMA ${period}, then ${bull ? "bullish" : "bearish"} close back ${bull ? "above" : "below"}`);
      }
    } else {
      const above = cond === "holdAbove", k = Math.max(1, Math.floor(s.holdCandles));
      let ok = n - k + 1 >= emaWarmup(period);
      for (let i = n - k + 1; ok && i <= n; i++) ok = above ? c[i]!.c > E[i]! : c[i]!.c < E[i]!;
      if (ok) {
        let run = 0; for (let i = n; i >= emaWarmup(period) && (above ? c[i]!.c > E[i]! : c[i]!.c < E[i]!); i--) run++;
        push(cond, c[n - run + 1]!.t, Math.abs(distPct), `${run} consecutive closes ${above ? "above" : "below"} EMA ${period} (required ${k})`);
      }
    }
  }
  return out;
}

/** ANY/ALL EMA and ANY/ALL timeframe aggregation; "separate" keeps every qualifying event. */
export function combineEms(events: EmsEvent[], periods: EmsPeriod[], tfs: EmsTf[], emaLogic: "any" | "all", tfLogic: "separate" | "any" | "all", direction: "both" | "bull" | "bear"): EmsEvent[] {
  let ev = events.filter(e => direction === "both" || e.direction === "NEUTRAL" || e.direction === (direction === "bull" ? "BULL" : "BEAR"));
  if (emaLogic === "all" && periods.length > 1) {
    ev = ev.filter(e => periods.every(p => ev.some(x => x.symbol === e.symbol && x.tf === e.tf && x.cond === e.cond && x.period === p)));
  }
  if (tfLogic === "all" && tfs.length > 1) {
    ev = ev.filter(e => tfs.every(t => ev.some(x => x.symbol === e.symbol && x.cond === e.cond && x.tf === t)));
  }
  return ev;
}

const IST = 19_800_000, DAY = 86_400_000, OPEN = 9 * 3_600_000 + 15 * 60_000, CLOSE = 15 * 3_600_000 + 30 * 60_000;
const istDay = (t: number) => Math.floor((t + IST) / DAY);

/** IST-calendar Weekly/Monthly aggregation from daily candles; 4H session buckets from 09:15 IST from 1H candles. */
export function emsAggregate(c: Candle[], tf: "W" | "M" | "4H"): Candle[] {
  const out: Candle[] = []; let key: number | null = null;
  for (const z of c) {
    const d = new Date(z.t + IST), mid = istDay(z.t) * DAY - IST;
    const k = tf === "M" ? d.getUTCFullYear() * 12 + d.getUTCMonth() : tf === "W" ? mid - ((d.getUTCDay() + 6) % 7) * DAY : mid + OPEN + Math.max(0, Math.floor((z.t - mid - OPEN) / 14_400_000)) * 14_400_000;
    const cur = out[out.length - 1];
    if (k !== key || !cur) { out.push({ ...z }); key = k; } else { cur.h = Math.max(cur.h, z.h); cur.l = Math.min(cur.l, z.l); cur.c = z.c; cur.v += z.v; }
  }
  return out;
}

/** True when the last candle's period has not finished at `now` (IST session rules, weekday-only; holidays unknown). */
export function lastIsForming(c: Candle[], tf: EmsTf, now: number): boolean {
  const l = c[c.length - 1]; if (!l) return false;
  const mid = istDay(l.t) * DAY - IST, sessionEnd = mid + CLOSE;
  if (tf === "1H") return Math.min(l.t + 3_600_000, sessionEnd) > now;
  if (tf === "4H") return Math.min(l.t + 14_400_000, sessionEnd) > now;
  if (tf === "D") return sessionEnd > now;
  const a = new Date(l.t + IST), b = new Date(now + IST);
  if (tf === "M") return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && !(now >= sessionEnd && isLastWeekdayOfMonth(now));
  const weekStart = (t: number) => istDay(t) - ((new Date(t + IST).getUTCDay() + 6) % 7);
  return weekStart(l.t) === weekStart(now) && !(b.getUTCDay() === 5 && now >= istDay(now) * DAY - IST + CLOSE) && b.getUTCDay() !== 6 && b.getUTCDay() !== 0;
}
function isLastWeekdayOfMonth(now: number) {
  const d = new Date(now + IST); let x = new Date(d); x.setUTCDate(d.getUTCDate() + 1);
  while (x.getUTCDay() === 0 || x.getUTCDay() === 6) x.setUTCDate(x.getUTCDate() + 1);
  return x.getUTCMonth() !== d.getUTCMonth();
}

export type EmsDataCheck = { candles: Candle[]; issues: string[]; invalid: number; duplicates: number; stale: boolean };
/** Removes invalid OHLC / duplicate / future candles, sorts, and flags stale series (last completed bar older than expected). */
export function cleanEms(raw: Candle[], tf: EmsTf, now: number): EmsDataCheck {
  const seen = new Set<number>(); let invalid = 0, duplicates = 0;
  const candles = raw.filter(z => {
    if (![z.t, z.o, z.h, z.l, z.c].every(Number.isFinite) || z.t > now || z.l <= 0 || z.h < Math.max(z.o, z.c) || z.l > Math.min(z.o, z.c)) { invalid++; return false; }
    if (seen.has(z.t)) { duplicates++; return false; } seen.add(z.t); return true;
  }).map(z => ({ ...z, v: Number.isFinite(z.v) && z.v > 0 ? z.v : 0 })).sort((a, b) => a.t - b.t);
  const issues: string[] = [];
  if (invalid) issues.push(`${invalid} invalid candles removed`);
  if (duplicates) issues.push(`${duplicates} duplicate candles removed`);
  const last = candles[candles.length - 1];
  const maxAge = tf === "M" ? 40 * DAY : tf === "W" ? 10 * DAY : tf === "D" ? 5 * DAY : 4 * DAY;
  const stale = !last || now - last.t > maxAge;
  if (stale) issues.push("Stale series: latest candle is older than expected (holidays not modelled)");
  return { candles, issues, invalid, duplicates, stale };
}
