import { describe, expect, it } from "vitest";
import { oiLeaders } from "./AskAnalystOi";
import { optionBuildupSummary, type OptionBuildupInput } from "@/lib/aa-buildup";

const row = (symbol: string, type: "CE" | "PE", priceChangePct: number | null, oiChg: number): OptionBuildupInput => ({ symbol, type, strike: 100, oi: 1000, priceChangePct, oiChg });
const options = (rows: OptionBuildupInput[]) => ({ expiry: "test", pcr: null, callWall: null, putWall: null, callWriting: null, putWriting: null, read: "", rows: [], buildup: optionBuildupSummary(rows) });

describe("Ask Analyst highlight leaders", () => {
  it("selects long and short leaders separately for calls and puts", () => {
    const result = oiLeaders(options([
      row("CE-long", "CE", 1, 50), row("CE-other", "CE", 1, 20), row("CE-short", "CE", -1, 40),
      row("PE-long", "PE", 1, 10), row("PE-short", "PE", -1, 30), row("missing", "PE", null, 9999),
    ]));
    expect(result.map(l => l.contracts.map(c => c.symbol))).toEqual([["CE-long"], ["CE-short"], ["PE-long"], ["PE-short"]]);
  });
  it("highlights ties and never chooses unavailable or non-fresh buildup", () => {
    const result = oiLeaders(options([row("A", "CE", 1, 50), row("B", "CE", 1, 50), row("zero", "PE", 0, 80), row("cover", "PE", 1, -10)]));
    expect(result[0]?.contracts.map(c => c.symbol)).toEqual(["A", "B"]);
    expect(result.slice(1).every(l => l.contracts.length === 0)).toBe(true);
  });
});