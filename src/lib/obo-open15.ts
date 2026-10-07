import { rsiSeries, type Candle } from "./indicators";

/** 15-minute opening strategy on the OPTION chart (pure): the immediate OTM contract's 15M RSI breaks above the threshold at/after the open and holds above it through the early morning. */
export type Open15Config = { rsiMin: number; volMult: number; morningEnd: string };
export const DEFAULT_OPEN15: Open15Config = { rsiMin: 60, volMult: 1.5, morningEnd: "11:15" };

export type Open15Check = {
  ok: boolean; reason: string; date: string; score: number;
  breakTime: string; rsiNow: number; rsiOpen: number; rsiMinMorning: number;
  morningBars: number; barsAbove: number; sustained: boolean;
  open: number; close: number; premChgPct: number; bodyPct: number; volRatio: number | null;
};

const IST = 5.5 * 3600_000;
const ist = (t: number) => new Date(t + IST);
const dayKey = (t: number) => ist(t).toISOString().slice(0, 10);
const hhmm = (t: number) => ist(t).toISOString().slice(11, 16);
const isOpening = (t: number) => hhmm(t) === "09:15";

/** candles = completed 15M candles of the option contract over several days. */
export function checkOpen15(candles: Candle[], cfg: Open15Config): Open15Check | null {
  if (candles.length < 16) return null;
  const rsi = rsiSeries(candles.map(c => c.c));
  let start = -1;
  for (let i = candles.length - 1; i >= 0; i--) if (isOpening(candles[i]!.t)) { start = i; break; }
  if (start < 0) return null;
  const today = dayKey(candles[start]!.t);
  const morning: number[] = [];
  for (let i = start; i < candles.length && dayKey(candles[i]!.t) === today && hhmm(candles[i]!.t) < cfg.morningEnd; i++) morning.push(i);
  const breakIdx = morning.find(i => rsi[i]! > cfg.rsiMin && (i === 0 || rsi[i - 1]! <= cfg.rsiMin || i === start));
  const firstAbove = breakIdx ?? -1;
  const after = firstAbove >= 0 ? morning.filter(i => i >= firstAbove) : [];
  const barsAbove = after.filter(i => rsi[i]! > cfg.rsiMin).length;
  const sustained = after.length > 0 && barsAbove === after.length;
  const k = candles[start]!, last = candles[morning[morning.length - 1]!]!;
  const range = k.h - k.l;
  const bodyPct = range > 0 ? Math.max(0, (k.c - k.o) / range) : 0;
  const prevOpens = candles.slice(0, start).filter(c => isOpening(c.t)).slice(-5);
  const avg = prevOpens.length ? prevOpens.reduce((s, c) => s + c.v, 0) / prevOpens.length : 0;
  const volRatio = avg > 0 ? k.v / avg : null;
  const premChgPct = k.o > 0 ? ((last.c - k.o) / k.o) * 100 : 0;
  const rsiNow = rsi[morning[morning.length - 1]!]!;
  const rsiMinMorning = after.length ? Math.min(...after.map(i => rsi[i]!)) : NaN;

  // Score 0–100: break (30) + sustain (25) + RSI strength (15) + candle (10) + volume (10) + premium gain (10)
  let score = 0;
  if (firstAbove >= 0) score += 30;
  if (sustained) score += 25; else if (after.length) score += 25 * (barsAbove / after.length) * 0.5;
  if (Number.isFinite(rsiNow)) score += Math.max(0, Math.min(15, (rsiNow - cfg.rsiMin) * 0.75));
  score += bodyPct * 10;
  if (volRatio != null) score += Math.max(0, Math.min(10, (volRatio / cfg.volMult) * 10 * (volRatio >= cfg.volMult ? 1 : 0.5)));
  score += Math.max(0, Math.min(10, premChgPct / 3));

  const ok = firstAbove >= 0 && sustained;
  const reason = firstAbove < 0 ? `RSI did not break above ${cfg.rsiMin} this morning`
    : !sustained ? `Broke ${cfg.rsiMin} at ${hhmm(candles[firstAbove]!.t)} but slipped back below` : `Broke ${cfg.rsiMin} at ${hhmm(candles[firstAbove]!.t)} and held`;
  return {
    ok, reason, date: today, score: Math.round(score),
    breakTime: firstAbove >= 0 ? hhmm(candles[firstAbove]!.t) : "—",
    rsiNow: +rsiNow.toFixed(1), rsiOpen: +rsi[start]!.toFixed(1), rsiMinMorning: Number.isFinite(rsiMinMorning) ? +rsiMinMorning.toFixed(1) : NaN,
    morningBars: morning.length, barsAbove, sustained,
    open: k.o, close: last.c, premChgPct: +premChgPct.toFixed(1), bodyPct: Math.round(bodyPct * 100),
    volRatio: volRatio == null ? null : +volRatio.toFixed(2),
  };
}

/** Immediate OTM: CE = first strike above spot; PE = first strike below spot. */
export function immediateOtm(strikes: number[], spot: number, side: "CE" | "PE") {
  const s = [...new Set(strikes)].sort((a, b) => a - b);
  return side === "CE" ? s.find(x => x > spot) ?? null : [...s].reverse().find(x => x < spot) ?? null;
}
