import { describe, it, expect } from "vitest";
import { analyzeErr, buildCtx, evaluate, pivots, wilson } from "./err-scan";
import type { Candle } from "./indicators";
const D = 86400_000;
function series(n: number, f: (i: number) => number, vol = 1000): Candle[] {
  return Array.from({ length: n }, (_, i) => { const c = f(i), o = f(i - 1); return { t: i * D, o, h: Math.max(o, c) * 1.005, l: Math.min(o, c) * 0.995, c, v: vol }; });
}
const wave = (i: number) => 200 - i * 0.4 + 8 * Math.sin(i / 4);
describe("early reversal radar", () => {
  it("is non-repainting: evaluation at bar i ignores later candles", () => {
    const c = series(260, wave), i = 200;
    const a = evaluate(buildCtx(c, [], D, 7 * D), i, "BULL"), b = evaluate(buildCtx(c.slice(0, i + 1), [], D, 7 * D), i, "BULL");
    expect(a.score).toBe(b.score); expect(a.trigger).toBe(b.trigger);
  });
  it("pivots need k bars on both sides", () => {
    const c = series(50, wave); expect(pivots(c, 3).every(p => p.i <= 46)).toBe(true);
  });
  it("marks missing volume and HTF as unavailable, not favourable", () => {
    const r = analyzeErr("X", "Index", "Daily", "Weekly", series(260, wave, 0), [], D, 7 * D, 260 * D)!;
    expect(r.volumeAvailable).toBe(false); expect(r.completeness).toBeLessThan(100);
    expect(r.bull.components.find(c => c.key === "mtf")!.points).toBe(0);
    expect(r.bull.score).toBeLessThanOrEqual(100);
  });
  it("wilson interval bounds", () => { const [l, h] = wilson(5, 10); expect(l).toBeLessThan(50); expect(h).toBeGreaterThan(50); });
});
