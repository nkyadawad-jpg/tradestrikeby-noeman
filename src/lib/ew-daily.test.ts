import { describe, expect, test } from "vitest";
import { analyzeElliottDaily, impulseRules, validImpulseStart } from "./ew-daily";
import type { Candle } from "./indicators";

describe("Elliott daily rules", () => {
  test("wave 2 zone", () => {
    expect(validImpulseStart(100, 120, 110, "bull").valid).toBe(true);
    expect(validImpulseStart(100, 120, 98, "bull").valid).toBe(false);
  });
  test("wave 4 overlap fails impulse", () => {
    expect(impulseRules([100, 120, 110, 150, 118], "bull").find(r => r.rule.includes("Wave 4"))!.pass).toBe(false);
  });
  test("synthetic chart runs without throwing", () => {
    const c: Candle[] = []; let p = 100;
    for (let i = 0; i < 300; i++) { p += Math.sin(i / 9) * 2 + 0.1; c.push({ t: i * 86400000, o: p - 0.5, h: p + 1, l: p - 1, c: p, v: 1000 }); }
    const r = analyzeElliottDaily("TEST", "fno", c);
    for (const s of r) { expect(s.rr).toBeGreaterThan(0); expect(s.score).toBeLessThanOrEqual(100); }
  });
});
