import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeErr, buildCtx, evaluate, type ErrResult } from "./err-scan";
import { readErrMemory, updateErrMemory } from "./err-memory";
import type { Candle } from "./indicators";

const DAY = 86_400_000;
const candles: Candle[] = Array.from({ length: 130 }, (_, i) => ({
  t: i * DAY, o: 100, h: 101, l: 99, c: 100, v: 1000,
}));

function context(bull: boolean, regular = true) {
  const x = buildCtx(candles, [], DAY, 7 * DAY);
  x.piv = [
    { i: 100, p: bull ? 95 : 105, hi: !bull },
    { i: 110, p: bull ? 90 : 110, hi: !bull },
  ];
  for (const values of [x.rsi, x.ml, x.mh]) {
    values.fill(30);
    values[100] = bull === regular ? 20 : 40;
  }
  return x;
}

afterEach(() => vi.unstubAllGlobals());

describe("Radar Phase 1 foundation gates", () => {
  it.each([true, false])("scores matched RSI and MACD regular divergence (bull=%s)", bull => {
    const result = evaluate(context(bull), 113, bull ? "BULL" : "BEAR");
    const divergence = result.components.find(c => c.key === "div");
    expect(result.divergence).toBe(true);
    expect(divergence?.points).toBe(20);
    expect(divergence?.evidence).toHaveLength(3);
  });

  it("does not use a swing until its right-side confirmation candles complete", () => {
    const x = context(true);
    expect(evaluate(x, 112, "BULL").divergence).toBe(false);
    expect(evaluate(x, 113, "BULL").divergence).toBe(true);
  });

  it("does not score oscillator deterioration as regular reversal divergence", () => {
    const result = evaluate(context(true, false), 113, "BULL");
    expect(result.divergence).toBe(false);
    expect(result.components.find(c => c.key === "div")?.points).toBe(0);
  });

  it("scores hidden divergence as continuation evidence, not an early reversal", () => {
    const x = context(true, false);
    x.piv[1] = { i: 110, p: 97, hi: false };
    const result = evaluate(x, 113, "BULL");
    expect(result.divergence).toBe(false);
    expect(result.components.find(c => c.key === "div")?.points).toBe(0);
    expect(result.components.find(c => c.key === "div")?.evidence).toHaveLength(3);
  });

  it("logs first and latest signal states without duplicating unchanged scans", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    const result = analyzeErr("TEST", "Non-F&O", "Daily", "Weekly", candles, [], DAY, 7 * DAY, 130 * DAY);
    if (!result) throw new Error("Expected sufficient history");
    const warning: ErrResult = { ...result, bull: { ...result.bull, stage: "EARLY WARNING", score: 40, firstSeen: 129 * DAY } };
    updateErrMemory([warning], 40);
    updateErrMemory([warning], 40);
    expect(readErrMemory()).toHaveLength(1);
    expect(readErrMemory()[0]?.history).toEqual([{ at: result.dataTime, stage: "EARLY WARNING", score: 40 }]);
    const watch: ErrResult = { ...warning, dataTime: 130 * DAY, bull: { ...warning.bull, stage: "REVERSAL WATCH", score: 60 } };
    updateErrMemory([watch], 40);
    const saved = readErrMemory()[0];
    expect(saved?.firstSeen).toBe(129 * DAY);
    expect(saved?.stage).toBe("REVERSAL WATCH");
    expect(saved?.history).toEqual([
      { at: result.dataTime, stage: "EARLY WARNING", score: 40 },
      { at: 130 * DAY, stage: "REVERSAL WATCH", score: 60 },
    ]);
  });
});