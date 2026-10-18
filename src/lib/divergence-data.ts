import type { Candle } from "./indicators";
import { errCandleEnd } from "./err-candles";
import { radarAggregate, validateRadarData } from "./err-v2-data";
import { divDuration, type DivTf } from "./divergence-scan";

export function prepareDivSeries(daily: Candle[], hourly: Candle[], now: number): { series: Record<DivTf, Candle[]>; issues: string[] } {
  const d = validateRadarData(daily, "Daily", now, 60, "closed"), h = validateRadarData(hourly, "1H", now, 60, "closed");
  const groups = new Map<number, Candle[]>();
  for (const c of h.candles) {
    const local = new Date(c.t + 19800000), mid = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - 19800000;
    const offset = c.t - mid - 33300000;
    if (offset < 0 || offset > 21600000 || offset % 3600000 !== 0) continue;
    const key = mid + 33300000 + Math.floor(offset / 14400000) * 14400000;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const validHours: Candle[] = []; let dropped = 0;
  for (const [key, group] of groups) {
    if (errCandleEnd(key, 14400000) > now) continue;
    const end = errCandleEnd(key, 14400000), expected = Math.ceil((end - key) / 3600000);
    if (group.length !== expected || group.some((c, i) => c.t !== key + i * 3600000)) { dropped++; continue; }
    validHours.push(...group);
  }
  const weekly = radarAggregate(d.candles, "Weekly").filter(c => errCandleEnd(c.t, divDuration("Weekly")) <= now);
  return { series: { Daily: d.candles, Weekly: weekly, "4H": radarAggregate(validHours, "4H") }, issues: [...d.issues.map(x => `Daily: ${x}`), ...h.issues.map(x => `Hourly source: ${x}`), ...(dropped ? [`4H: ${dropped} incomplete session buckets omitted`] : [])] };
}