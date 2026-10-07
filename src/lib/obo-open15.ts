import { rsiSeries, type Candle } from "./indicators";

/** 15-minute opening strategy (pure): today's first completed 15M candle must close with RSI above the threshold, a strong bullish body and expanded volume. */
export type Open15Config = { rsiMin: number; bodyMin: number; volMult: number };
export const DEFAULT_OPEN15: Open15Config = { rsiMin: 60, bodyMin: 0.6, volMult: 1.5 };

export type Open15Check = {
  ok: boolean; reason: string; date: string;
  open: number; high: number; low: number; close: number; rsi: number;
  bodyPct: number; closePos: number; volume: number; volRatio: number | null;
  checks: { rsi: boolean; candle: boolean; volume: boolean };
};

const IST = 5.5 * 3600_000;
const dayKey = (t: number) => new Date(t + IST).toISOString().slice(0, 10);
const isOpening = (t: number) => { const d = new Date(t + IST); return d.getUTCHours() === 9 && d.getUTCMinutes() === 15; };

/** candles = completed 15M candles over several days. noVolume = index (Fyers supplies no index volume). */
export function checkOpen15(candles: Candle[], cfg: Open15Config, noVolume: boolean): Open15Check | null {
  if (candles.length < 20) return null;
  const rsi = rsiSeries(candles.map(c => c.c));
  let idx = -1;
  for (let i = candles.length - 1; i >= 0; i--) if (isOpening(candles[i]!.t)) { idx = i; break; }
  if (idx < 0) return null;
  const k = candles[idx]!;
  const range = k.h - k.l;
  const bodyPct = range > 0 ? (k.c - k.o) / range : 0;
  const closePos = range > 0 ? (k.c - k.l) / range : 0;
  const prevOpens = candles.slice(0, idx).filter(c => isOpening(c.t)).slice(-5);
  const avg = prevOpens.length ? prevOpens.reduce((s, c) => s + c.v, 0) / prevOpens.length : 0;
  const volRatio = noVolume || avg <= 0 ? null : k.v / avg;
  const r = rsi[idx]!;
  const checks = {
    rsi: Number.isFinite(r) && r > cfg.rsiMin,
    candle: k.c > k.o && bodyPct >= cfg.bodyMin && closePos >= 0.7,
    volume: noVolume ? true : volRatio != null && volRatio >= cfg.volMult,
  };
  const ok = checks.rsi && checks.candle && checks.volume;
  const fails = [!checks.rsi && `RSI ${r.toFixed(1)} ≤ ${cfg.rsiMin}`, !checks.candle && "opening candle not strong bullish", !checks.volume && "volume not expanded"].filter(Boolean);
  return {
    ok, reason: ok ? "All conditions met on the opening 15M candle" : fails.join(" · "), date: dayKey(k.t),
    open: k.o, high: k.h, low: k.l, close: k.c, rsi: +r.toFixed(1), bodyPct: +(bodyPct * 100).toFixed(0), closePos: +(closePos * 100).toFixed(0),
    volume: k.v, volRatio: volRatio == null ? null : +volRatio.toFixed(2), checks,
  };
}

/** Immediate OTM call = first strike above spot. */
export function immediateOtmCall(strikes: number[], spot: number) {
  return [...strikes].sort((a, b) => a - b).find(s => s > spot) ?? null;
}
