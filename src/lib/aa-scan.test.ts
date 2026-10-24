import { expect, it } from "vitest";
import { analyzeStock } from "./aa-scan";
import type { Candle } from "./indicators";

it("produces SWIGGY technical, support/resistance and real supplied derivatives evidence", () => {
  const daily: Candle[] = Array.from({ length: 220 }, (_, i) => ({ t: Date.UTC(2025, 0, i + 1), o: 400 + i / 4, h: 410 + i / 4 + Math.sin(i) * 8, l: 390 + i / 4 + Math.sin(i) * 8, c: 402 + i / 4, v: 100000 }));
  const report = analyzeStock({ symbol: "SWIGGY", name: "SWIGGY LIMITED", daily, weekly: daily.filter((_, i) => i % 5 === 0), nifty: [], ltp: 460, chgPct: 1,
    fut: { symbol: "NSE:SWIGGY26OCTFUT", ltp: 462, chp: 1, oi: 1100, pdoi: 1000, volume: 100 },
    chain: { expiry: "27 Oct 2026", rows: [{ symbol: "SWIGGYCE", strike: 470, type: "CE", ltp: 10, oi: 1000, oiChg: 100, priceChangePct: 2 }, { symbol: "SWIGGYPE", strike: 450, type: "PE", ltp: 8, oi: 1200, oiChg: 150, priceChangePct: -2 }] } });
  expect(report?.symbol).toBe("SWIGGY");
  expect(report?.daily.supports.length).toBeGreaterThan(0);
  expect(report?.daily.resistances.length).toBeGreaterThan(0);
  expect(report?.futures?.oiChgPct).toBe(10);
  expect(report?.options?.pcr).toBe(1.2);
  expect(report?.bull.confirm).toBeGreaterThan(460);
});