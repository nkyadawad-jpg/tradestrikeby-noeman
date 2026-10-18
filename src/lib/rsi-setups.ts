/** RSI positional setup detection (Weekly + Daily 14-period RSI confirmation).
 *  Pure math — client-safe, no browser or node APIs. No look-ahead: only bars up to
 *  the latest completed candle passed in are used. */

import { rsiSeries, resample, type Candle } from "./indicators";

export type RsiZone = [number, number];

export type RsiConfig = {
  /** Weekly 60 support zone (bullish). */
  weekly60: RsiZone;
  /** Weekly 40 resistance zone (bearish). */
  weekly40: RsiZone;
  /** Daily 40 support zone. */
  daily40: RsiZone;
  /** Daily 50 pivot zone. */
  daily50: RsiZone;
  /** Daily 60 resistance zone. */
  daily60: RsiZone;
  /** Weekly RSI must have previously reached at least this high (bullish). */
  weeklyPeakMin: number;
  /** Weekly RSI must have previously reached at least this low (bearish). */
  weeklyTroughMax: number;
  /** Daily RSI must have previously reached at least this high (bullish). */
  dailyPeakMin: number;
  /** Daily RSI must have previously reached at least this low (bearish). */
  dailyTroughMax: number;
  /** Minimum score to report. */
  minScore: number;
};

export const DEFAULT_RSI_CONFIG: RsiConfig = {
  weekly60: [57, 63],
  weekly40: [37, 43],
  daily40: [37, 43],
  daily50: [47, 53],
  daily60: [57, 63],
  weeklyPeakMin: 65,
  weeklyTroughMax: 35,
  dailyPeakMin: 60,
  dailyTroughMax: 40,
  minScore: 60,
};

export type RsiClass =
  | "Strong Bullish"
  | "Bullish Watch"
  | "Strong Bearish"
  | "Bearish Watch"
  | "No Setup";

export type RsiPoint = { t: number; v: number };

export type RsiHit = {
  zoneTwo?: import("./rsi-zone-two").ZoneTwoConfig;
  zoneSwing?: import("./rsi-zone-swing").ZoneSwingConfig;
  monthlyRsi?: number;
  monthlySeries?: RsiPoint[];
  symbol: string;
  name: string;
  price: number;
  changePct: number;
  bias: "bull" | "bear";
  classification: RsiClass;
  structure: "Support" | "Rejection" | "Zone";
  score: number;
  signal: "Watch" | "Confirmed";
  weeklyRsi: number;
  dailyRsi: number;
  weeklyPrevExtreme: number;
  dailyPrevExtreme: number;
  weeklyTurning: "up" | "down" | "flat";
  dailyTurning: "up" | "down" | "flat";
  zoneTested: string;
  explanation: string;
  confirmation: string[];
  invalidation: string;
  asOf: number;
  /** Series for the detail view (trimmed). */
  weeklySeries: RsiPoint[];
  dailySeries: RsiPoint[];
  priceSeries: RsiPoint[];
};

const inZone = (v: number, z: RsiZone) => v >= z[0] && v <= z[1];
const round1 = (v: number) => +v.toFixed(1);

function finite(series: number[]): number[] {
  return series.filter((v) => Number.isFinite(v));
}

/** Detect a weekly+daily RSI positional setup. Returns null when nothing qualifies. */
export function detectRsiSetup(
  symbol: string,
  name: string,
  daily: Candle[],
  asOf: number,
  cfg: RsiConfig = DEFAULT_RSI_CONFIG,
): RsiHit | null {
  if (daily.length < 160) return null;
  const weekly = resample(daily, "weekly");
  if (weekly.length < 40) return null;

  const dRaw = rsiSeries(daily.map((c) => c.c));
  const wRaw = rsiSeries(weekly.map((c) => c.c));
  const d = finite(dRaw);
  const w = finite(wRaw);
  if (d.length < 70 || w.length < 30) return null;

  const dNow = round1(d[d.length - 1]!);
  const wNow = round1(w[w.length - 1]!);
  const dPrev = d[d.length - 2]!;
  const wPrev = w[w.length - 2]!;

  // Prior extremes, excluding the most recent bars so "previous" really is previous.
  const wHist = w.slice(-30, -3);
  const dHist = d.slice(-70, -6);
  const wPeak = round1(Math.max(...wHist));
  const wTrough = round1(Math.min(...wHist));
  const dPeak = round1(Math.max(...dHist));
  const dTrough = round1(Math.min(...dHist));

  const wRecent = w.slice(-5);
  const dRecent = d.slice(-6);
  const wLow5 = Math.min(...wRecent);
  const wHigh5 = Math.max(...wRecent);
  const dLow6 = Math.min(...dRecent);
  const dHigh6 = Math.max(...dRecent);

  const last = daily[daily.length - 1]!;
  const prevBar = daily[daily.length - 2]!;
  const changePct = prevBar.c ? +(((last.c - prevBar.c) / prevBar.c) * 100).toFixed(2) : 0;
  const closes = daily.map((c) => c.c);
  const swingLow = Math.min(...closes.slice(-40));
  const swingHigh = Math.max(...closes.slice(-40));

  const weeklyTurning: RsiHit["weeklyTurning"] =
    wNow - wPrev > 0.4 ? "up" : wPrev - wNow > 0.4 ? "down" : "flat";
  const dailyTurning: RsiHit["dailyTurning"] =
    dNow - dPrev > 0.6 ? "up" : dPrev - dNow > 0.6 ? "down" : "flat";

  // ---------- BULLISH: strength → retracement → weekly 60 support + daily 40/50 support ----------
  const bullWeeklyHadStrength = wPeak >= Math.min(cfg.weeklyPeakMin, 63) && wPeak > wNow + 4;
  const bullWeeklyInZone = wNow >= cfg.weekly60[0] - 2 && wNow <= cfg.weekly60[1];
  const bullWeeklyHolding = wLow5 >= cfg.weekly60[0] - 5;
  const bullDailyHadStrength = dPeak >= cfg.dailyPeakMin && dPeak > dNow + 8;
  const bullDailyTestedSupport = inZone(dLow6, cfg.daily40) || inZone(dLow6, cfg.daily50);
  const bullDailyRange = dNow >= cfg.daily40[0] - 2 && dNow <= cfg.daily50[1] + 4;
  const bullDailyRecovering = dNow > dLow6 + 0.5 || dailyTurning === "up";

  if (
    bullWeeklyHadStrength &&
    bullWeeklyInZone &&
    bullWeeklyHolding &&
    bullDailyHadStrength &&
    bullDailyTestedSupport &&
    bullDailyRange &&
    bullDailyRecovering
  ) {
    let score = 45;
    const confirmation: string[] = [];
    if (inZone(wNow, cfg.weekly60)) { score += 12; confirmation.push(`Weekly RSI ${wNow} is testing the 60 support zone`); }
    if (wPeak >= 70) { score += 8; confirmation.push(`Weekly RSI previously peaked at ${wPeak} (well above 60)`); }
    else if (wPeak >= cfg.weeklyPeakMin) { score += 5; confirmation.push(`Weekly RSI previously peaked at ${wPeak}`); }
    if (wNow >= 60) { score += 6; confirmation.push("Weekly RSI has reclaimed 60"); }
    if (weeklyTurning === "up") { score += 6; confirmation.push("Weekly RSI turning back up"); }
    if (inZone(dLow6, cfg.daily40)) { score += 10; confirmation.push(`Daily RSI tested the 40 zone (low ${round1(dLow6)})`); }
    else { score += 7; confirmation.push(`Daily RSI tested the 50 zone (low ${round1(dLow6)})`); }
    if (dailyTurning === "up") { score += 8; confirmation.push(`Daily RSI turning up (${round1(dPrev)} → ${dNow})`); }
    if (dNow >= cfg.daily50[0]) { score += 4; confirmation.push("Daily RSI reclaiming 50"); }
    if (last.c > prevBar.c && last.c > last.o) { score += 5; confirmation.push("Latest candle closed higher — stabilisation confirmed"); }
    if (last.c > swingLow * 1.02) { score += 3; confirmation.push("Price holding above the recent swing low — no breakdown"); }
    score = Math.min(99, score);
    if (score < cfg.minScore) return null;

    const strong = dailyTurning === "up" && weeklyTurning !== "down" && dNow > dLow6 + 1 && inZone(wNow, cfg.weekly60);
    return {
      symbol, name,
      price: +last.c.toFixed(2),
      changePct,
      bias: "bull",
      classification: strong ? "Strong Bullish" : "Bullish Watch",
      structure: "Support",
      score,
      signal: strong ? "Confirmed" : "Watch",
      weeklyRsi: wNow,
      dailyRsi: dNow,
      weeklyPrevExtreme: wPeak,
      dailyPrevExtreme: dPeak,
      weeklyTurning,
      dailyTurning,
      zoneTested: inZone(dLow6, cfg.daily40) ? "Weekly 60 + Daily 40" : "Weekly 60 + Daily 50",
      explanation:
        `Weekly RSI previously entered the bullish zone above 60 (peak ${wPeak}) and has retraced to the 60 support area at ${wNow}. ` +
        `Daily RSI ran to ${dPeak} and has retraced to the ${inZone(dLow6, cfg.daily40) ? "40" : "50"} support zone (low ${round1(dLow6)}), now at ${dNow}` +
        `${dailyTurning === "up" ? " and turning up" : ""}. This indicates a potential bullish continuation/reversal setup.`,
      confirmation,
      invalidation: `Weekly RSI sustaining below ${cfg.weekly60[0]} or daily RSI closing below ${cfg.daily40[0]} invalidates the setup; price below ₹${swingLow.toFixed(2)} breaks structure.`,
      asOf,
      weeklySeries: seriesPoints(weekly, wRaw, 60),
      dailySeries: seriesPoints(daily, dRaw, 140),
      priceSeries: daily.slice(-140).map((c) => ({ t: c.t, v: +c.c.toFixed(2) })),
    };
  }

  // ---------- BEARISH: weakness → recovery → weekly 40 resistance + daily 50/60 rejection ----------
  const bearWeeklyHadWeakness = wTrough <= Math.max(cfg.weeklyTroughMax, 37) && wTrough < wNow - 4;
  const bearWeeklyInZone = wNow >= cfg.weekly40[0] && wNow <= cfg.weekly40[1] + 2;
  const bearWeeklyFailing = wHigh5 <= cfg.weekly40[1] + 5;
  const bearDailyHadWeakness = dTrough <= cfg.dailyTroughMax && dTrough < dNow - 8;
  const bearDailyTestedResistance = inZone(dHigh6, cfg.daily50) || inZone(dHigh6, cfg.daily60);
  const bearDailyRange = dNow >= cfg.daily50[0] - 4 && dNow <= cfg.daily60[1] + 2;
  const bearDailyRejecting = dNow < dHigh6 - 0.5 || dailyTurning === "down";

  if (
    bearWeeklyHadWeakness &&
    bearWeeklyInZone &&
    bearWeeklyFailing &&
    bearDailyHadWeakness &&
    bearDailyTestedResistance &&
    bearDailyRange &&
    bearDailyRejecting
  ) {
    let score = 45;
    const confirmation: string[] = [];
    if (inZone(wNow, cfg.weekly40)) { score += 12; confirmation.push(`Weekly RSI ${wNow} is testing the 40 resistance zone`); }
    if (wTrough <= 30) { score += 8; confirmation.push(`Weekly RSI previously troughed at ${wTrough} (well below 40)`); }
    else if (wTrough <= cfg.weeklyTroughMax) { score += 5; confirmation.push(`Weekly RSI previously troughed at ${wTrough}`); }
    if (wNow <= 40) { score += 6; confirmation.push("Weekly RSI failing to reclaim 40"); }
    if (weeklyTurning === "down") { score += 6; confirmation.push("Weekly RSI turning back down"); }
    if (inZone(dHigh6, cfg.daily60)) { score += 10; confirmation.push(`Daily RSI tested the 60 zone (high ${round1(dHigh6)})`); }
    else { score += 7; confirmation.push(`Daily RSI tested the 50 zone (high ${round1(dHigh6)})`); }
    if (dailyTurning === "down") { score += 8; confirmation.push(`Daily RSI turning down (${round1(dPrev)} → ${dNow})`); }
    if (dNow <= cfg.daily50[1]) { score += 4; confirmation.push("Daily RSI rejected back below 50"); }
    if (last.c < prevBar.c && last.c < last.o) { score += 5; confirmation.push("Latest candle closed lower — bearish reversal confirmed"); }
    if (last.c < swingHigh * 0.98) { score += 3; confirmation.push("Price rejected below the recent swing high"); }
    score = Math.min(99, score);
    if (score < cfg.minScore) return null;

    const strong = dailyTurning === "down" && weeklyTurning !== "up" && dNow < dHigh6 - 1 && inZone(wNow, cfg.weekly40);
    return {
      symbol, name,
      price: +last.c.toFixed(2),
      changePct,
      bias: "bear",
      classification: strong ? "Strong Bearish" : "Bearish Watch",
      structure: "Rejection",
      score,
      signal: strong ? "Confirmed" : "Watch",
      weeklyRsi: wNow,
      dailyRsi: dNow,
      weeklyPrevExtreme: wTrough,
      dailyPrevExtreme: dTrough,
      weeklyTurning,
      dailyTurning,
      zoneTested: inZone(dHigh6, cfg.daily60) ? "Weekly 40 + Daily 60" : "Weekly 40 + Daily 50",
      explanation:
        `Weekly RSI previously entered the bearish zone below 40 (trough ${wTrough}) and has recovered toward 40 resistance at ${wNow}. ` +
        `Daily RSI fell to ${dTrough} and has recovered into the ${inZone(dHigh6, cfg.daily60) ? "60" : "50"} resistance zone (high ${round1(dHigh6)}), now at ${dNow}` +
        `${dailyTurning === "down" ? " and turning down" : ""}. This indicates a potential bearish continuation/reversal setup.`,
      confirmation,
      invalidation: `Weekly RSI sustaining above ${cfg.weekly40[1]} or daily RSI closing above ${cfg.daily60[1]} invalidates the setup; price above ₹${swingHigh.toFixed(2)} breaks structure.`,
      asOf,
      weeklySeries: seriesPoints(weekly, wRaw, 60),
      dailySeries: seriesPoints(daily, dRaw, 140),
      priceSeries: daily.slice(-140).map((c) => ({ t: c.t, v: +c.c.toFixed(2) })),
    };
  }

  return null;
}

function seriesPoints(candles: Candle[], rsi: number[], take: number): RsiPoint[] {
  const out: RsiPoint[] = [];
  for (let i = 0; i < candles.length; i++) {
    const v = rsi[i];
    if (v == null || !Number.isFinite(v)) continue;
    out.push({ t: candles[i]!.t, v: +v.toFixed(1) });
  }
  return out.slice(-take);
}
