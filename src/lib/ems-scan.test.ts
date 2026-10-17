import { describe, expect, it } from "vitest";
import { ema, type Candle } from "./indicators";
import { combineEms, detectEms, emsAggregate, cleanEms, lastIsForming, EMS_DEFAULT_SETTINGS as S, type EmsEvent } from "./ems-scan";

const DAY = 86_400_000, T0 = Date.UTC(2025, 0, 1) - 19_800_000;
const mk = (closes: number[], v = 1000): Candle[] => closes.map((c, i) => ({ t: T0 + i * DAY, o: c, h: c + 0.5, l: c - 0.5, c, v }));
const flat = (n: number, p = 100) => Array(n).fill(p);

describe("EMA Strike engine", () => {
  it("EMA 20 matches SMA-seeded exponential formula", () => {
    const v = Array.from({ length: 30 }, (_, i) => i + 1), e = ema(v, 20);
    let x = 10.5; for (let i = 20; i < 30; i++) x = v[i]! * (2 / 21) + x * (19 / 21);
    expect(e[19]).toBeCloseTo(10.5); expect(e[29]).toBeCloseTo(x);
  });
  it("detects breakout above EMA 20 only on the crossing candle", () => {
    const c = mk([...flat(60), 99, 99, 103]);
    expect(detectEms("X", "D", c, 20, ["breakout"], S, false).map(e => e.cond)).toEqual(["breakout"]);
    expect(detectEms("X", "D", mk([...flat(60), 103, 104, 105]), 20, ["breakout"], S, false)).toEqual([]);
  });
  it("detects breakdown below and respects % buffer", () => {
    const c = mk([...flat(60), 101, 101, 99.8]);
    expect(detectEms("X", "D", c, 20, ["breakdown"], S, false)).toHaveLength(1);
    expect(detectEms("X", "D", c, 20, ["breakdown"], { ...S, bufferPct: 1 }, false)).toHaveLength(0);
  });
  it("near EMA uses absolute % distance threshold", () => {
    const c = mk([...flat(60), 100.3]);
    expect(detectEms("X", "D", c, 20, ["near"], { ...S, nearPct: 0.5 }, false)).toHaveLength(1);
    expect(detectEms("X", "D", c, 20, ["near"], { ...S, nearPct: 0.1 }, false)).toHaveLength(0);
  });
  it("retest requires a prior crossing, then a touch that holds", () => {
    const c = mk([...flat(60, 98), 104, 106, 100]); c[c.length - 1]!.l = 98.5; c[c.length - 1]!.o = 99;
    expect(detectEms("X", "D", c, 20, ["retestBull"], S, false)).toHaveLength(1);
    const noCross = mk([...flat(60, 104), 106, 100]); noCross[noCross.length - 1]!.l = 98;
    expect(detectEms("X", "D", noCross, 20, ["retestBull"], S, false)).toHaveLength(0);
  });
  it("bullish rejection: wick below EMA, bullish close above", () => {
    const c = mk([...flat(60), 101]); Object.assign(c[c.length - 1]!, { o: 100.2, l: 98, h: 101.2 });
    expect(detectEms("X", "D", c, 20, ["rejectBull"], S, false)).toHaveLength(1);
    expect(detectEms("X", "D", c, 20, ["rejectBear"], S, false)).toHaveLength(0);
  });
  it("holding above needs N consecutive closes", () => {
    expect(detectEms("X", "D", mk([...flat(60), 101, 102, 103]), 20, ["holdAbove"], { ...S, holdCandles: 3 }, false)).toHaveLength(1);
    expect(detectEms("X", "D", mk([...flat(60), 99, 102, 103]), 20, ["holdAbove"], { ...S, holdCandles: 3 }, false)).toHaveLength(0);
  });
  it("insufficient history yields no EMA 200 events", () => {
    expect(detectEms("X", "D", mk(flat(150)), 200, ["near"], S, false)).toEqual([]);
  });
  it("intrabar results are flagged provisional", () => {
    expect(detectEms("X", "D", mk([...flat(60), 99, 103]), 20, ["breakout"], S, true)[0]!.provisional).toBe(true);
  });
  it("event ids are stable for unchanged events (duplicate prevention)", () => {
    const c = mk([...flat(60), 99, 103]);
    expect(detectEms("X", "D", c, 20, ["breakout"], S, false)[0]!.id).toBe(detectEms("X", "D", c, 20, ["breakout"], S, false)[0]!.id);
  });
  it("ANY vs ALL EMA and timeframe logic", () => {
    const e = (period: 20 | 50, tf: "D" | "W"): EmsEvent => ({ id: `${period}${tf}`, symbol: "A", tf, period, cond: "near", direction: "NEUTRAL" } as EmsEvent);
    const ev = [e(20, "D"), e(50, "D"), e(20, "W")];
    expect(combineEms(ev, [20, 50], ["D", "W"], "any", "separate", "both")).toHaveLength(3);
    expect(combineEms(ev, [20, 50], ["D", "W"], "all", "separate", "both").map(x => x.id)).toEqual(["20D", "50D"]);
    expect(combineEms(ev, [20], ["D", "W"], "any", "all", "both")).toHaveLength(3);
    expect(combineEms([e(20, "D")], [20], ["D", "W"], "any", "all", "both")).toHaveLength(0);
  });
  it("aggregates IST months/weeks and 4H session buckets", () => {
    const d = mk(flat(62));
    expect(emsAggregate(d, "M")).toHaveLength(3);
    expect(emsAggregate(d, "W").length).toBeGreaterThanOrEqual(9);
    const s = Date.UTC(2025, 0, 6, 3, 45); // 09:15 IST Monday
    const h = Array.from({ length: 7 }, (_, i) => ({ t: s + i * 3_600_000, o: 1, h: 2, l: 0.5, c: 1, v: 1 }));
    expect(emsAggregate(h, "4H")).toHaveLength(2);
  });
  it("cleans invalid/duplicate candles and flags stale data and forming bars", () => {
    const c = mk(flat(5)); c.push({ ...c[0]! }); c.push({ t: T0 + 9 * DAY, o: 1, h: 0.5, l: 1, c: 1, v: 1 });
    const r = cleanEms(c, "D", T0 + 30 * DAY);
    expect(r.duplicates).toBe(1); expect(r.invalid).toBe(1); expect(r.stale).toBe(true);
    expect(lastIsForming(mk(flat(3)), "D", T0 + 2 * DAY + 3_600_000 * 12)).toBe(true);
    expect(lastIsForming(mk(flat(3)), "D", T0 + 3 * DAY)).toBe(false);
  });
});
