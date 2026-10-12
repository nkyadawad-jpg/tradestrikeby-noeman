import { describe, expect, it } from "vitest";
import { bollinger, bbCond, rsiCond, emaCond, scanRbb, type RbbConfig, type TfData } from "./rbb-scan";
import type { Candle } from "./indicators";

/** Build synthetic candles: flat then a strong rise. */
function mkCandles(n: number, start: number, step: number, t0 = 1_700_000_000_000): Candle[] {
  const out: Candle[] = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    p += step;
    out.push({ t: t0 + i * 86_400_000, o: p - step, h: p + Math.abs(step), l: p - Math.abs(step) * 1.5, c: p, v: 1000 + i });
  }
  return out;
}

describe("bollinger", () => {
  it("computes mid/upper/lower bands with correct period", () => {
    const vals = Array.from({ length: 30 }, (_, i) => 100 + i);
    const { mid, up, lo, width } = bollinger(vals, 20, 2);
    expect(Number.isNaN(mid[18])).toBe(true);
    expect(mid[19]).toBeCloseTo(109.5, 5);
    expect(up[19]!).toBeGreaterThan(mid[19]!);
    expect(lo[19]!).toBeLessThan(mid[19]!);
    expect(width[19]!).toBeGreaterThan(0);
  });
});

describe("scanRbb conditions", () => {
  const rising = mkCandles(300, 100, 0.5); // steady uptrend
  const falling = mkCandles(300, 250, -0.5); // steady downtrend
  const data: TfData = { daily: rising, weekly: rising, monthly: rising, hourly: rising };
  const bearData: TfData = { daily: falling, weekly: falling, monthly: falling, hourly: falling };

  const cfg = (conds: RbbConfig["groups"][number]["conds"]): RbbConfig => ({
    groupJoin: "AND", showPartial: true, groups: [{ id: "g1", label: "G", join: "AND", conds }],
  });

  it("bullish conditions full-match on a rising series", () => {
    const r = scanRbb("TEST", true, false, data, cfg([
      rsiCond("above", 60, "daily"),
      bbCond("middle", "close_above", "daily"),
      emaCond("price_above", 50, "daily"),
      emaCond("slope_rising", 20, "daily"),
    ]));
    expect(r).not.toBeNull();
    expect(r!.status === "FULL MATCH" || r!.status === "TRIGGERED").toBe(true);
    expect(r!.matched).toBe(r!.total);
  });

  it("bearish conditions full-match on a falling series", () => {
    const r = scanRbb("TEST", true, false, bearData, cfg([
      rsiCond("below", 40, "daily"),
      bbCond("middle", "close_below", "daily"),
      emaCond("price_below", 50, "daily"),
    ]));
    expect(r).not.toBeNull();
    expect(r!.status === "FULL MATCH" || r!.status === "TRIGGERED").toBe(true);
  });

  it("conflicting conditions produce PARTIAL MATCH, never FULL", () => {
    const r = scanRbb("TEST", true, false, data, cfg([
      rsiCond("above", 60, "daily"),   // true on rising
      rsiCond("below", 40, "daily"),   // false on rising
    ]));
    expect(r).not.toBeNull();
    expect(r!.status).toBe("PARTIAL MATCH");
    expect(r!.matched).toBe(1);
    expect(r!.verdicts.filter(v => !v.pass).length).toBe(1);
  });

  it("OR group passes when any condition passes", () => {
    const c: RbbConfig = { groupJoin: "AND", showPartial: true, groups: [{ id: "g1", label: "G", join: "OR", conds: [rsiCond("below", 10, "daily"), rsiCond("above", 60, "daily")] }] };
    const r = scanRbb("TEST", true, false, data, c);
    expect(r!.status === "FULL MATCH" || r!.status === "TRIGGERED").toBe(true);
  });

  it("reports INSUFFICIENT DATA instead of inventing values", () => {
    const short: TfData = { daily: mkCandles(40, 100, 0.5), weekly: [], monthly: [], hourly: [] };
    const r = scanRbb("TEST", false, false, short, cfg([emaCond("price_above", 200, "daily")]));
    expect(r).not.toBeNull();
    expect(r!.verdicts[0]!.detail).toBe("INSUFFICIENT DATA");
    expect(r!.insufficient.length).toBeGreaterThan(0);
  });

  it("returns null when daily history is too short", () => {
    expect(scanRbb("TEST", false, false, { daily: mkCandles(10, 100, 1) }, cfg([rsiCond("above", 60, "daily")]))).toBeNull();
  });

  it("exposes RSI/BB/EMA values per timeframe", () => {
    const r = scanRbb("TEST", true, false, data, cfg([rsiCond("above", 50, "daily")]));
    expect(r!.rsi.daily).toBeGreaterThan(50);
    expect(r!.bb.daily!.mid).toBeGreaterThan(0);
    expect(r!.bb.daily!.distMid).toBeGreaterThan(0);
    expect(r!.ema.daily!.e200).toBeGreaterThan(0);
  });
});
