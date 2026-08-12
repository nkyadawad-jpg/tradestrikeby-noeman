/** NSE index symbols available for index-level trade analysis. */
export type IndexRef = { label: string; symbol: string };

export const INDEX_REFS: IndexRef[] = [
  { label: "Nifty 50", symbol: "^NSEI" },
  { label: "Nifty Midcap Select", symbol: "NIFTY_MID_SELECT.NS" },
  { label: "Nifty IT", symbol: "^CNXIT" },
  { label: "Nifty Pharma", symbol: "^CNXPHARMA" },
  { label: "Nifty Auto", symbol: "^CNXAUTO" },
  { label: "Nifty Fin Services", symbol: "NIFTY_FIN_SERVICE.NS" },
];
