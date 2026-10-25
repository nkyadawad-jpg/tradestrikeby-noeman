import { z } from "zod";
import type { PtiResult, Outcome } from "./pti-scan";

const num = z.number().finite();
const text = z.string();
const zone = z.tuple([num, num]).nullable();
const point = z.object({ label: text, time: num, price: num });
const candle = z.object({ t: num, o: num, h: num, l: num, c: num, v: num });
const osc = z.object({ time: num, rsi: num.nullable(), k: num.nullable(), d: num.nullable(), hist: num.nullable() });
const evidence = z.object({
  daily: z.array(candle), h4: z.array(candle), dailyOsc: z.array(osc), h4Osc: z.array(osc),
  pattern: z.object({ name: text, points: z.array(point), lines: z.array(z.object({ label: text, from: point, to: point })), status: text, trigger: num.nullable() }).nullable(),
  divergence: z.object({ points: z.array(point), indicator: text, status: text, trigger: num.nullable() }),
});
const resultSchema = z.object({
  symbol: text.min(1), fno: z.boolean(), direction: z.enum(["BULL", "BEAR"]), price: num,
  ltp: num.nullable().optional(), ltpChg: num.nullable().optional(),
  tide: z.object({ state: z.enum(["TIDE STRONG BULLISH", "TIDE BULLISH", "TIDE BULLISH EARLY CHANGE", "TIDE NEUTRAL", "TIDE BEARISH EARLY CHANGE", "TIDE BEARISH", "TIDE STRONG BEARISH"]), macd: num, signal: num, hist: num, histPrev: num, note: text, series: z.array(z.object({ m: num, s: num.nullable(), h: num.nullable() })) }),
  wave: z.object({ state: text, k: num, d: num, transition: text, rsi: num, rsiState: text, combo: text }).passthrough(),
  entry: z.object({ type: text, tf: text, support: zone, resistance: zone, candle: text, volRatio: num, highVol: z.boolean() }),
  emaS: z.object({ state: text, e5: num, e13: num, e26: num, spreadPct: num, squeeze: z.boolean(), stack: z.enum(["BULL", "BEAR", "MIXED"]) }),
  divergence: z.object({ type: z.enum(["Bullish", "Bearish", "None"]), indicator: text, points: text, status: text }),
  pattern: z.object({ name: text, confidence: num }).nullable(), context: text, conflict: text.nullable(),
  action: z.enum(["ENTER / CONFIRMED", "WAIT FOR CONFIRMATION", "DEVELOPING", "WATCHLIST", "INVALIDATED"]), score: num, grade: text,
  breakdown: z.array(z.object({ label: text, pts: num, max: num, note: text })),
  plan: z.object({ entryLo: num, entryHi: num, invalidation: num, target: num, t2: num, rr: num, confirmation: text }),
  reasons: z.array(text), asOf: num,
  // An old snapshot without usable charts can still show its original analysis.
  chartEvidence: evidence.optional().catch(undefined),
}).passthrough();

export type PtiMemoryRecord = {
  id: string; detectedAt: number; life: "DETECTED" | "CONFIRMED" | "ENTERED" | "ACTIVE" | "TARGET / MOMENTUM" | "WEAKENING" | "EXITED" | "INVALIDATED";
  r: PtiResult; outcome?: Outcome; updatedAt?: number;
};
const outcome = z.object({
  r1: num.nullable(), r3: num.nullable(), r5: num.nullable(), r10: num.nullable(), r20: num.nullable(), r1m: num.nullable(), r3m: num.nullable(),
  mfe: num, mae: num, high: num.nullable(), low: num.nullable(), daysToMfe: num, invalidated: z.boolean(), now: num.nullable(), sessions: num,
}).passthrough();
const memorySchema = z.object({
  id: text, detectedAt: num, life: z.enum(["DETECTED", "CONFIRMED", "ENTERED", "ACTIVE", "TARGET / MOMENTUM", "WEAKENING", "EXITED", "INVALIDATED"]),
  r: resultSchema, outcome: outcome.optional().catch(undefined), updatedAt: num.optional(),
});

function parseRows<T>(raw: string | null, schema: z.ZodTypeAny): { rows: T[]; skipped: number } {
  if (raw === null) return { rows: [], skipped: 0 };
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return { rows: [], skipped: 1 };
    const rows: T[] = [];
    for (const row of value) {
      const parsed = schema.safeParse(row);
      if (parsed.success) rows.push(parsed.data as T);
    }
    return { rows, skipped: value.length - rows.length };
  } catch { return { rows: [], skipped: 1 }; }
}
export const parsePtiResults = (raw: string | null) => parseRows<PtiResult>(raw, resultSchema);
export const parsePtiMemory = (raw: string | null) => parseRows<PtiMemoryRecord>(raw, memorySchema);

export function writePtiStorage(storage: Pick<Storage, "setItem">, key: string, rows: unknown[]): boolean {
  try { storage.setItem(key, JSON.stringify(rows)); return true; }
  catch { return false; }
}