export type OptionBuildupInput = {
  symbol: string;
  strike: number;
  type: "CE" | "PE";
  oi: number | null;
  oiChg: number | null;
  priceChangePct?: number | null;
};

export type OptionBuildup = OptionBuildupInput & {
  state: "Long build-up" | "Short build-up" | "Short covering" | "Long unwinding" | "No fresh buildup" | "Data unavailable";
};

/** Premium change and OI change must refer to the same FYERS daily comparison. */
export function classifyOptionBuildup(row: OptionBuildupInput): OptionBuildup {
  const price = row.priceChangePct;
  const oi = row.oiChg;
  const state = price == null || oi == null || !Number.isFinite(price) || !Number.isFinite(oi)
    ? "Data unavailable"
    : price === 0 || oi === 0 ? "No fresh buildup"
    : oi > 0 ? (price > 0 ? "Long build-up" : "Short build-up")
    : price > 0 ? "Short covering" : "Long unwinding";
  return { ...row, state };
}

export function optionBuildupSummary(rows: OptionBuildupInput[]) {
  const contracts = rows.map(classifyOptionBuildup).sort((a, b) => (b.oiChg ?? -Infinity) - (a.oiChg ?? -Infinity));
  return {
    contracts,
    highestLong: contracts.find(row => row.state === "Long build-up") ?? null,
    highestShort: contracts.find(row => row.state === "Short build-up") ?? null,
  };
}