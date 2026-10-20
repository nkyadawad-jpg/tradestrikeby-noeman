import { rsiSeries, type Candle } from "./indicators";
import type { RsiHit, RsiPoint } from "./rsi-setups";

export type ZoneTwoConfig = { bullWeekly: number; bullDaily: number; bullMonthly: number; bullEarlier: number; bearWeekly: number; bearDaily: number; bearMonthly: number; bearEarlier: number; width: number; monthly: boolean; earlier: boolean; weekly?: boolean; daily?: boolean };
export const DEFAULT_ZONE_TWO: ZoneTwoConfig = { bullWeekly: 40, bullDaily: 60, bullMonthly: 40, bullEarlier: 70, bearWeekly: 60, bearDaily: 40, bearMonthly: 60, bearEarlier: 30, width: 3, monthly: false, earlier: true, weekly: true, daily: true };

/** IST calendar aggregation. The current week/month is built from completed daily candles
 *  (callers drop today's forming candle), so RSI reflects the latest closed session. */
export function zoneTwoBars(daily: Candle[], _now: number, tf: "weekly" | "monthly"): Candle[] {
  const key = (t: number) => {
    const d = new Date(t + 19800000);
    if (tf === "monthly") return d.toISOString().slice(0, 7);
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
    return d.toISOString().slice(0, 10);
  };
  const groups = new Map<string, Candle>();
  for (const c of daily) {
    const k = key(c.t);
    const old = groups.get(k);
    groups.set(k, old ? { ...old, h: Math.max(old.h, c.h), l: Math.min(old.l, c.l), c: c.c, v: old.v + c.v } : { ...c });
  }
  return [...groups.values()];
}

/** A resistance test must arrive from below; a support test must arrive from above. */
export function zoneTwoTest(values: number[], level: number, width: number, bias: "bull" | "bear", fresh: number, earlier?: number) {
  const n = values.length, latest = values[n - 1], prev = values[n - 2];
  if (latest == null || prev == null || !Number.isFinite(latest) || !Number.isFinite(prev)) return null;
  let pending: { touch: number; extreme: number; turned: boolean; latest: number; prev: number; index: number } | null = null;
  for (let i = n - 1; i >= Math.max(1, n - fresh); i--) {
    const touch = values[i]; if (touch == null || !Number.isFinite(touch) || Math.abs(touch - level) > width) continue;
    const history = values.slice(Math.max(0, i - 30), i).filter(Number.isFinite);
    const approach = bias === "bear" ? history.some(v => v < level - width) : history.some(v => v > level + width);
    let approachIndex = -1;
    history.forEach((v, index) => { if (bias === "bear" ? v < level - width : v > level + width) approachIndex = index; });
    const approachPath = history.slice(approachIndex + 1);
    if (bias === "bear" ? approachPath.some(v => v > level + width) : approachPath.some(v => v < level - width)) continue;
    const extreme = bias === "bear" ? Math.min(...history) : Math.max(...history);
    if (!approach || (earlier != null && (bias === "bear" ? extreme > earlier : extreme < earlier))) continue;
    const since = values.slice(i);
    if (bias === "bear" ? since.some(v => v > level + width) || latest < level - width - 5 : since.some(v => v < level - width) || latest > level + width + 5) continue;
    const turned = bias === "bear" ? latest < prev - 0.4 && latest < Math.max(...since, touch) - 0.4 : latest > prev + 0.4 && latest > Math.min(...since, touch) + 0.4;
    const result = { touch, extreme, turned, latest, prev, index: i };
    if (turned) return result;
    pending ??= result;
  }
  return pending;
}

const points = (bars: Candle[], values: number[], take: number): RsiPoint[] => bars.flatMap((c, i) => Number.isFinite(values[i]) ? [{ t: c.t, v: +Number(values[i]).toFixed(1) }] : []).slice(-take);
export function detectZoneTwo(symbol: string, daily: Candle[], now: number, cfg: ZoneTwoConfig, minScore: number, bias: "both" | "bull" | "bear"): RsiHit | null {
  const useW = cfg.weekly !== false, useD = cfg.daily !== false, useM = cfg.monthly;
  if (!useW && !useD && !useM) return null;
  const weekly = zoneTwoBars(daily, now, "weekly"), monthly = zoneTwoBars(daily, now, "monthly");
  if (daily.length < (useD ? 160 : 30) || (useW && weekly.length < 40) || (useM && monthly.length < 18)) return null;
  const d = rsiSeries(daily.map(c => c.c)), w = weekly.length >= 15 ? rsiSeries(weekly.map(c => c.c)) : [], m = monthly.length >= 15 ? rsiSeries(monthly.map(c => c.c)) : [];
  const last = daily.at(-1), previous = daily.at(-2); if (!last || !previous) return null;
  const round = (v: number) => +v.toFixed(1);
  const lastOf = (a: number[]) => { const v = a.at(-1); return v != null && Number.isFinite(v) ? round(v) : NaN; };
  for (const side of ["bull", "bear"] as const) {
    if (bias !== "both" && bias !== side) continue;
    const bull = side === "bull", wl = bull ? cfg.bullWeekly : cfg.bearWeekly, dl = bull ? cfg.bullDaily : cfg.bearDaily, ml = bull ? cfg.bullMonthly : cfg.bearMonthly;
    const wt = useW ? zoneTwoTest(w, wl, cfg.width, side, 3) : null;
    const dt = useD ? zoneTwoTest(d, dl, cfg.width, side, 6, cfg.earlier ? bull ? cfg.bullEarlier : cfg.bearEarlier : undefined) : null;
    const mt = useM ? zoneTwoTest(m, ml, cfg.width, side, 3) : null;
    if ((useW && !wt) || (useD && !dt?.turned) || (useM && !mt)) continue;
    const priceConfirms = bull ? last.c > previous.c && last.c > last.o : last.c < previous.c && last.c < last.o;
    const tests = [useW ? wt : null, useM ? mt : null].filter(Boolean) as NonNullable<typeof wt>[];
    const turnPts = tests.length ? 30 * tests.filter(t => t.turned).length / tests.length : 30;
    const score = Math.round(60 + turnPts + (priceConfirms ? 10 : 0));
    if (score < minScore) continue;
    const confirmed = tests.every(t => t.turned) && (useD || tests.length > 0);
    const description = (tf: string, t: NonNullable<typeof wt>, lvl: number) => `${tf} RSI approached ${lvl} ${bull ? "support from above" : "resistance from below"}, touched ${t.touch.toFixed(1)} and is now ${t.latest.toFixed(1)} (${t.turned ? bull ? "turned up" : "turned down" : "turn not yet confirmed"}).`;
    const confirmation = [
      useM && mt ? description("Monthly", mt, ml) : "Monthly filter off — not required.",
      useW && wt ? description("Weekly", wt, wl) : "Weekly filter off — not required.",
      useD && dt ? description("Daily", dt, dl) : "Daily filter off — not required.",
      useD && dt ? cfg.earlier ? `Daily earlier ${bull ? "high" : "low"} ${dt.extreme.toFixed(1)} meets ${bull ? "≥" : "≤"}${bull ? cfg.bullEarlier : cfg.bearEarlier}.` : `Daily earlier ${bull ? "high" : "low"} check off — not required (was ${dt.extreme.toFixed(1)}).` : "Daily earlier high/low check not used (Daily off).",
      priceConfirms ? "Latest daily price candle confirms direction." : "Price candle confirmation still pending.",
    ];
    const tfLabel = [useM ? `M ${ml}` : "", useW ? `W ${wl}` : "", useD ? `D ${dl}` : ""].filter(Boolean).join(" / ");
    const inv = [useM ? `monthly ${ml + (bull ? -cfg.width : cfg.width)}` : "", useW ? `weekly ${wl + (bull ? -cfg.width : cfg.width)}` : "", useD ? `daily ${dl + (bull ? -cfg.width : cfg.width)}` : ""].filter(Boolean).join(" or ");
    const primary = wt ?? mt ?? dt;
    return { symbol, name: symbol, bias: side, price: last.c, changePct: (last.c / previous.c - 1) * 100, classification: confirmed ? bull ? "Strong Bullish" : "Strong Bearish" : bull ? "Bullish Watch" : "Bearish Watch", structure: bull ? "Support" : "Rejection", score, signal: confirmed ? "Confirmed" : "Watch", weeklyRsi: wt ? round(wt.latest) : lastOf(w), dailyRsi: dt ? round(dt.latest) : lastOf(d), weeklyPrevExtreme: wt ? round(wt.extreme) : NaN, dailyPrevExtreme: dt ? round(dt.extreme) : NaN, weeklyTurning: wt ? wt.turned ? bull ? "up" : "down" : "flat" : "flat", dailyTurning: dt ? bull ? "up" : "down" : "flat", zoneTested: `Zone Two · ${tfLabel} ±${cfg.width}`, explanation: confirmation.join(" "), confirmation, invalidation: `RSI closing ${bull ? "below" : "above"} ${inv} breaks the zone thesis; price ${bull ? "below" : "above"} ₹${(bull ? Math.min(...daily.slice(-20).map(c => c.l)) : Math.max(...daily.slice(-20).map(c => c.h))).toFixed(2)} breaks recent structure.${primary ? "" : ""}`, asOf: last.t, weeklySeries: points(weekly, w, 60), dailySeries: points(daily, d, 140), priceSeries: daily.slice(-140).map(c => ({ t: c.t, v: c.c })), zoneTwo: { ...cfg, weekly: useW, daily: useD }, monthlyRsi: Number.isFinite(lastOf(m)) ? lastOf(m) : undefined, monthlySeries: points(monthly, m, 36) };
  }
  return null;
}
