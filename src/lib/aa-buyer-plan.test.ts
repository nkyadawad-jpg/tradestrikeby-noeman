import { describe, it, expect } from "vitest";
import { buildBuyerPlan, lotsFor, tradingDaysUntil } from "./aa-buyer-plan";
const rows = [24800, 24900, 25000, 25100, 25200].map(s => ({ strike: s, ceOi: s === 25200 ? 900 : 100, peOi: s === 24800 ? 900 : 100, ceChg: 0, peChg: 0 }));
const base = { price: 25020, bias: "BULLISH" as const, atr: 150, conflicts: [],
  bull: { confirm: 25080, targets: [25300, 25450], invalidation: 24900 }, bear: { confirm: 24950, targets: [24750, 24600], invalidation: 25150 },
  options: { expiry: "x", pcr: 1.3, callWall: 25200, putWall: 24800, rows, premiums: [{ strike: 25100, type: "CE" as const, ltp: 100 }] } };
describe("buyer plan", () => {
  it("call buys first OTM strike with 35% premium stop", () => { const p = buildBuyerPlan(base); expect(p.call.strike).toBe(25100); expect(p.call.premiumStop).toBe(65); expect(p.preferred).toBe("CALL"); });
  it("put buys strike at/below price", () => expect(buildBuyerPlan(base).put.strike).toBe(25000));
  it("lot sizing", () => expect(lotsFor(200000, 1.5, 35, 75)).toEqual({ risk: 3000, lots: 1 }));
  it("expiry under 2 days warns", () => { const now = Date.UTC(2026, 9, 19); const p = buildBuyerPlan({ ...base, options: { ...base.options, expiryTs: String(Date.UTC(2026, 9, 20) / 1000) } }, now); expect(p.daysToExpiry).toBe(1); expect(p.expiryNote).toMatch(/next expiry/); });
  it("trading days skip weekends", () => expect(tradingDaysUntil(Date.UTC(2026, 9, 26), Date.UTC(2026, 9, 23))).toBe(1));
  it("tight walls → no-trade", () => { const p = buildBuyerPlan({ ...base, options: { ...base.options, callWall: 25100, putWall: 24900 } }); expect(p.noTrade.some(n => /trapped/.test(n))).toBe(true); });
});
