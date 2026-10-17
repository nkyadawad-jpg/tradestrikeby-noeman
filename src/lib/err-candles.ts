import type { Candle } from "./indicators";

const DAY = 86_400_000, IST = 19_800_000;
/** NSE session end, not midnight: daily/weekly evidence is unavailable until its session closes. */
export function errCandleEnd(t: number, duration: number): number {
  const local = new Date(t + IST);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - IST;
  if (duration >= DAY) {
    const days = duration >= 7 * DAY ? (5 - local.getUTCDay() + 7) % 7 : 0;
    return midnight + days * DAY + 55_800_000;
  }
  return Math.min(t + duration, midnight + 55_800_000);
}

export const errCompleted = (candles: Candle[], duration: number, now: number) =>
  candles.filter(c => errCandleEnd(c.t, duration) <= now);