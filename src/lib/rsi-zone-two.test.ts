import { describe, expect, it } from "vitest";
import { zoneTwoTest, zoneTwoBars, detectZoneTwo, DEFAULT_ZONE_TWO } from "./rsi-zone-two";
import type { Candle } from "./indicators";

describe("Zone Two approach and turn", () => {
  it("matches below-30 recovery to 40 then rejection", () => {
    expect(zoneTwoTest([22, 27, 32, 36, 40, 39], 40, 3, "bear", 6, 30)?.turned).toBe(true);
  });
  it("mirrors a bullish pullback from above 70 to 60", () => {
    expect(zoneTwoTest([78, 73, 68, 64, 60, 61], 60, 3, "bull", 6, 70)?.turned).toBe(true);
  });
  it("keeps a still-rising resistance test on watch", () => {
    expect(zoneTwoTest([25, 30, 40, 41], 40, 3, "bear", 3, 30)?.turned).toBe(false);
  });
  it("rejects wrong approach, missing earlier weakness, broken or stale zones", () => {
    expect(zoneTwoTest([70, 65, 60, 59], 60, 3, "bear", 3)).toBeNull();
    expect(zoneTwoTest([35, 38, 40, 39], 40, 3, "bear", 3, 30)).toBeNull();
    expect(zoneTwoTest([20, 30, 40, 46, 42], 40, 3, "bear", 3, 30)).toBeNull();
    expect(zoneTwoTest([20, 40, 35, 34, 33, 32, 31], 40, 3, "bear", 3, 30)).toBeNull();
  });
  it("handles empty series and insufficient history", () => {
    expect(zoneTwoTest([], 40, 3, "bear", 3)).toBeNull();
    expect(detectZoneTwo("TEST", [], Date.now(), DEFAULT_ZONE_TWO, 60, "both")).toBeNull();
  });
});
describe("completed higher-timeframe candles", () => {
  const bar = (date: string, c: number): Candle => ({t: Date.parse(date), o: c, h: c+1, l: c-1, c, v: 10});
  const now = Date.parse("2026-10-05T14:00:00Z");
  const daily = [bar("2026-09-28",100),bar("2026-09-30",102),bar("2026-10-02",103),bar("2026-10-05",105)];
  it("includes the current IST week from completed daily candles", () => {
    expect(zoneTwoBars(daily,now,"weekly").map(c=>c.c)).toEqual([103,105]);
  });
  it("includes the current month and aggregates OHLCV", () => {
    const monthly = zoneTwoBars(daily,now,"monthly");
    expect(monthly).toHaveLength(2);
    expect(monthly[0]).toMatchObject({o:100,c:102,h:103,l:99,v:20});
    expect(monthly[1]).toMatchObject({c:105});
  });
});
describe("Zone Two independent timeframe switches", () => {
  const mk = (closes: number[]): Candle[] => closes.map((c, i) => ({ t: Date.UTC(2015, 0, 1) + i * 86400000, o: c, h: c + 1, l: c - 1, c, v: 1 }));
  const series = mk(Array.from({ length: 1500 }, (_, i) => 100 + Math.sin(i / 9) * 20 + i * 0.01));
  it("returns nothing when every timeframe is switched off", () => {
    expect(detectZoneTwo("T", series, Date.now(), { ...DEFAULT_ZONE_TWO, weekly: false, daily: false, monthly: false }, 0, "both")).toBeNull();
  });
  it("defaults keep weekly and daily on, monthly off", () => {
    expect(DEFAULT_ZONE_TWO.weekly).toBe(true);
    expect(DEFAULT_ZONE_TWO.daily).toBe(true);
    expect(DEFAULT_ZONE_TWO.monthly).toBe(false);
  });
  it("a hit from a weekly-off scan records weekly off and never says weekly was required", () => {
    const cfg = { ...DEFAULT_ZONE_TWO, weekly: false, earlier: false, width: 10 };
    const hit = detectZoneTwo("T", series, Date.now(), cfg, 0, "both");
    if (hit) { expect(hit.zoneTwo?.weekly).toBe(false); expect(hit.zoneTested).not.toContain("W "); }
  });
});
