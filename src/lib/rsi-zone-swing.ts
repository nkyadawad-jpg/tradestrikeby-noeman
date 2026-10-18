/** C — Swing Trade by RSI: pure zone finder. Matches when the latest completed weekly and
 *  daily RSI(14) both sit inside user-selected centre ± flex zones. No support/rejection logic. */
import { rsiSeries, type Candle } from "./indicators";
import type { RsiHit, RsiPoint } from "./rsi-setups";
import { zoneTwoBars } from "./rsi-zone-two";

export type ZoneSwingConfig = { bullWeekly: number; bullDaily: number; bullFlex: number; bearWeekly: number; bearDaily: number; bearFlex: number };
export const DEFAULT_ZONE_SWING: ZoneSwingConfig = { bullWeekly: 60, bullDaily: 40, bullFlex: 5, bearWeekly: 40, bearDaily: 60, bearFlex: 5 };

const pts = (bars: Candle[], v: number[], take: number): RsiPoint[] =>
  bars.flatMap((c, i) => Number.isFinite(v[i]) ? [{ t: c.t, v: +Number(v[i]).toFixed(1) }] : []).slice(-take);
const turn = (a: number, b: number): "up" | "down" | "flat" => a - b > 0.4 ? "up" : b - a > 0.4 ? "down" : "flat";

export function detectZoneSwing(symbol: string, daily: Candle[], now: number, cfg: ZoneSwingConfig, bias: "both" | "bull" | "bear"): RsiHit | null {
  if (daily.length < 60) return null;
  const weekly = zoneTwoBars(daily, now, "weekly");
  if (weekly.length < 20) return null;
  const d = rsiSeries(daily.map(c => c.c)), w = rsiSeries(weekly.map(c => c.c));
  const dn = d.at(-1), dp = d.at(-2), wn = w.at(-1), wp = w.at(-2);
  const last = daily.at(-1), prev = daily.at(-2);
  if (!last || !prev || ![dn, dp, wn, wp].every(v => v != null && Number.isFinite(v))) return null;
  const D = dn as number, W = wn as number;
  for (const side of ["bull", "bear"] as const) {
    if (bias !== "both" && bias !== side) continue;
    const bull = side === "bull";
    const wc = bull ? cfg.bullWeekly : cfg.bearWeekly, dc = bull ? cfg.bullDaily : cfg.bearDaily, f = bull ? cfg.bullFlex : cfg.bearFlex;
    const wd = Math.abs(W - wc), dd = Math.abs(D - dc);
    if (wd > f + 1e-9 || dd > f + 1e-9) continue;
    const score = Math.round(100 - ((wd + dd) / (2 * f || 1)) * 40);
    const r = (v: number) => +v.toFixed(1);
    const range = `Weekly ${wc - f}–${wc + f} · Daily ${dc - f}–${dc + f}`;
    const confirmation = [
      `Weekly RSI ${r(W)} is inside ${wc - f}–${wc + f} (${r(wd)} from ${wc}).`,
      `Daily RSI ${r(D)} is inside ${dc - f}–${dc + f} (${r(dd)} from ${dc}).`,
      `Weekly RSI ${turn(W, wp as number)}, daily RSI ${turn(D, dp as number)} versus the previous candle.`,
    ];
    return {
      symbol, name: symbol, bias: side, price: last.c, changePct: +((last.c / prev.c - 1) * 100).toFixed(2),
      classification: bull ? "Bullish Watch" : "Bearish Watch", structure: "Zone", score, signal: "Watch",
      weeklyRsi: r(W), dailyRsi: r(D), weeklyPrevExtreme: r(wd), dailyPrevExtreme: r(dd),
      weeklyTurning: turn(W, wp as number), dailyTurning: turn(D, dp as number),
      zoneTested: `C · ${range}`, explanation: confirmation.join(" ") + " Zone position only — not a direction forecast.",
      confirmation, invalidation: `Setup leaves the selected zone when weekly RSI moves outside ${wc - f}–${wc + f} or daily RSI outside ${dc - f}–${dc + f}.`,
      asOf: last.t, weeklySeries: pts(weekly, w, 60), dailySeries: pts(daily, d, 140),
      priceSeries: daily.slice(-140).map(c => ({ t: c.t, v: c.c })), zoneSwing: { ...cfg },
    };
  }
  return null;
}
