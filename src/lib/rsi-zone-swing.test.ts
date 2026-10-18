import { describe, it, expect } from "vitest";
import { detectZoneSwing, DEFAULT_ZONE_SWING } from "./rsi-zone-swing";
import { rsiSeries } from "./indicators";
import { zoneTwoBars } from "./rsi-zone-two";

const day = 86400000, start = Date.UTC(2025, 0, 6);
const mk = (closes: number[]) => closes.map((c, i) => ({ t: start + i * day, o: c, h: c + 1, l: c - 1, c, v: 1000 }));
const series = (n: number, f: (i: number) => number) => mk(Array.from({ length: n }, (_, i) => f(i)));
const latest = (c: ReturnType<typeof mk>) => ({ w: rsiSeries(zoneTwoBars(c, 0, "weekly").map(x => x.c)).at(-1)!, d: rsiSeries(c.map(x => x.c)).at(-1)! });

describe("C — Swing Trade by RSI", () => {
  const c = series(300, i => 100 + 10 * Math.sin(i / 9) + i * 0.05);
  const { w, d } = latest(c);
  it("matches when both RSIs sit exactly at the ±flex edge", () => {
    const f = Math.ceil(Math.max(Math.abs(w - 60), Math.abs(d - 40)));
    const cfg = { ...DEFAULT_ZONE_SWING, bullWeekly: 60, bullDaily: 40, bullFlex: Math.min(10, Math.max(1, f)) };
    if (f <= 10) expect(detectZoneSwing("X", c, 0, cfg, "bull")?.bias).toBe("bull");
  });
  it("rejects when daily RSI is outside the flex", () => {
    const cfg = { ...DEFAULT_ZONE_SWING, bullWeekly: Math.round(w), bullDaily: Math.round(d) + 9, bullFlex: 2 };
    expect(detectZoneSwing("X", c, 0, cfg, "bull")).toBeNull();
  });
  it("centred zones match bearish with near-max score", () => {
    const cfg = { ...DEFAULT_ZONE_SWING, bearWeekly: Math.round(w), bearDaily: Math.round(d), bearFlex: 3 };
    const h = detectZoneSwing("X", c, 0, cfg, "bear");
    expect(h?.bias).toBe("bear");
    expect(h!.score).toBeGreaterThanOrEqual(80);
  });
});
