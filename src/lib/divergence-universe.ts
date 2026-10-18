import { FNO_STOCKS, isFnoStock } from "./fno-universe";
import { NSE_ALL } from "./nse-all";
import { HP_INDICES, HP_INDEX_CODES } from "./hp.functions";
import type { DivInstrument } from "./divergence.functions";
export type DivUniverse = "250" | "500" | "1000" | "fno" | "indices" | "custom";
export function divergenceUniverse(universe: DivUniverse, custom: string): DivInstrument[] {
  const indices: DivInstrument[] = HP_INDICES.map(x => ({ symbol: x.label, fy: x.fy, kind: "Index" }));
  const stock = (symbol: string): DivInstrument => ({ symbol, fy: `NSE:${symbol}-EQ`, kind: isFnoStock(symbol) ? "F&O" : "Non-F&O" });
  if (universe === "indices") return indices;
  if (universe === "fno") return FNO_STOCKS.map(stock);
  if (universe !== "custom") return [...new Set([...FNO_STOCKS, ...NSE_ALL])].slice(0, Number(universe)).map(stock);
  const result: DivInstrument[] = [];
  for (const raw of custom.toUpperCase().split(/[,\n]+/).map(x => x.trim()).filter(Boolean)) {
    const idx = HP_INDICES.findIndex((x, i) => x.label.replace(/\s/g, "") === raw.replace(/\s/g, "") || HP_INDEX_CODES[i] === raw || x.fy === raw);
    if (idx >= 0 && indices[idx]) { result.push(indices[idx]); continue; }
    if (/^(NSE|BSE):[A-Z0-9&_.-]+-EQ$/.test(raw)) {
      const symbol = raw.startsWith("BSE:") ? raw : raw.slice(4, -3);
      result.push({ symbol, fy: raw, kind: raw.startsWith("NSE:") && isFnoStock(symbol) ? "F&O" : "Non-F&O" });
    } else if (/^[A-Z0-9&_.-]+$/.test(raw)) result.push(stock(raw));
  }
  return [...new Map(result.map(x => [x.fy, x])).values()].slice(0, 1000);
}