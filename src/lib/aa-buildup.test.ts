import { describe, expect, it } from "vitest";
import { classifyOptionBuildup, optionBuildupSummary } from "./aa-buildup";

const contract = { symbol: "TEST26OCT100CE", strike: 100, type: "CE" as const, oi: 500 };
describe("option premium / OI buildup", () => {
  it.each([
    [2, 50, "Long build-up"], [-2, 50, "Short build-up"],
    [2, -50, "Short covering"], [-2, -50, "Long unwinding"],
    [0, 50, "No fresh buildup"], [2, 0, "No fresh buildup"],
    [null, 50, "Data unavailable"], [2, null, "Data unavailable"],
  ])("classifies price %s and OI %s as %s", (priceChangePct, oiChg, state) => {
    expect(classifyOptionBuildup({ ...contract, priceChangePct: priceChangePct as number | null, oiChg: oiChg as number | null }).state).toBe(state);
  });
  it("ranks each fresh buildup by absolute OI addition, not total OI or premium change", () => {
    const result = optionBuildupSummary([
      { ...contract, priceChangePct: 10, oiChg: 20 },
      { ...contract, strike: 110, priceChangePct: 1, oiChg: 100 },
      { ...contract, strike: 120, priceChangePct: -1, oiChg: 80 },
      { ...contract, strike: 130, priceChangePct: null, oiChg: 1000 },
    ]);
    expect(result.highestLong?.strike).toBe(110);
    expect(result.highestShort?.strike).toBe(120);
  });
  it("does not invent a winner when data or fresh buildup is absent", () => {
    expect(optionBuildupSummary([{ ...contract, oiChg: 50 }]).highestLong).toBeNull();
    expect(optionBuildupSummary([]).highestShort).toBeNull();
  });
});