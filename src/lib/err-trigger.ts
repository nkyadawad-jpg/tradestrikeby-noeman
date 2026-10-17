import type { Candle } from "./indicators";
import { errCandleEnd } from "./err-candles";

export type ErrTriggerState = { level: number | null; pivotTime: number | null; armedAt: number | null; triggeredAt: number | null; held: boolean; invalidatedAt: number | null; beforeEma: boolean | null };
export const emptyErrTrigger = (): ErrTriggerState => ({ level: null, pivotTime: null, armedAt: null, triggeredAt: null, held: false, invalidatedAt: null, beforeEma: null });

/** A relevant lower high / higher low must be confirmed before it can become a frozen trigger. */
export function armErrTrigger(c: Candle[], duration: number, at: number, bull: boolean, state: ErrTriggerState): ErrTriggerState {
  if (state.level !== null) return state;
  const known = c.filter(z => errCandleEnd(z.t, duration) <= at);
  const swings: Candle[] = [];
  const k = 2;
  for (let i = Math.max(k, known.length - 60); i < known.length - k; i++) {
    const p = known[i];
    if (!p) continue;
    const neighbours = known.slice(i - k, i + k + 1).filter((_, j) => j !== k);
    if (neighbours.every(z => bull ? p.h > z.h : p.l < z.l)) swings.push(p);
  }
  const p = swings.at(-1), prev = swings.at(-2), last = known.at(-1);
  if (!p || !prev || !last || known.indexOf(p) < known.length - 30) return state;
  const level = bull ? p.h : p.l;
  if (!(bull ? p.h < prev.h && last.c <= level : p.l > prev.l && last.c >= level)) return state;
  return { ...state, level, pivotTime: p.t, armedAt: at };
}

/** Only candles completed AFTER arming may trigger; a swing break is not a trend confirmation. */
export function stepErrTrigger(state: ErrTriggerState, candle: Candle, duration: number, bull: boolean, invalidation: number, emaPending: boolean): ErrTriggerState {
  const at = errCandleEnd(candle.t, duration);
  if (state.invalidatedAt !== null) return state;
  if (bull ? candle.c < invalidation : candle.c > invalidation) return { ...state, invalidatedAt: at };
  if (state.level === null || state.armedAt === null || at <= state.armedAt) return state;
  const beyond = bull ? candle.c > state.level : candle.c < state.level;
  if (state.triggeredAt === null) return beyond ? { ...state, triggeredAt: at, beforeEma: emaPending } : state;
  return { ...state, held: beyond && at > state.triggeredAt };
}