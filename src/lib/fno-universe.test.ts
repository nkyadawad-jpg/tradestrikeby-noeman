import { describe, expect, it } from "vitest";
import { FNO_LIST_AS_OF, FNO_STOCKS, isFnoStock } from "./fno-universe";

describe("shared NSE F&O stock universe", () => {
  it("matches the 1 January 2027 active-contract list without duplicates", () => {
    expect(FNO_LIST_AS_OF).toBe("01 Jan 2027");
    expect(FNO_STOCKS).toHaveLength(224);
    expect(new Set(FNO_STOCKS).size).toBe(FNO_STOCKS.length);
  });

  it("includes newly active names and excludes names without an active stock future", () => {
    for (const symbol of ["ACUTAAS", "APARINDS", "COROMANDEL", "CUB", "CUPID", "DATAPATTNS", "GROWW", "HBLENGINE", "ICICILIFE", "KARURVYSYA", "LENSKART", "LLOYDSME", "NAVINFLUOR", "SYRMA", "TDPOWERSYS", "WOCKPHARMA"]) {
      expect(isFnoStock(symbol)).toBe(true);
    }
    for (const symbol of ["BAJAJHLDNG", "ICICIPRULI", "IEX", "INOXWIND", "IREDA"]) {
      expect(isFnoStock(symbol)).toBe(false);
    }
    expect(isFnoStock(" acutaas ")).toBe(true);
  });
});