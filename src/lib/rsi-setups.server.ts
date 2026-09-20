/** Daily-candle fetch (3y) + RSI positional setup scan. Server-only. */

import { detectRsiSetup, DEFAULT_RSI_CONFIG, type RsiConfig, type RsiHit } from "./rsi-setups";
import type { Candle } from "./indicators";
import { PA_UNIVERSE_500 } from "./pa-universe";

const HOSTS = ["https://query2.finance.yahoo.com", "https://query1.finance.yahoo.com"];
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

export const RSI_UNIVERSE = PA_UNIVERSE_500;

async function fetchDaily(symbol: string): Promise<{ candles: Candle[]; name: string; asOf: number } | null> {
  const withSuffix = symbol.includes(".") || symbol.startsWith("^") ? symbol : `${symbol}.NS`;
  for (const host of HOSTS) {
    const url = `${host}/v8/finance/chart/${encodeURIComponent(withSuffix)}?range=3y&interval=1d`;
    let res: Response;
    try {
      res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    } catch {
      continue;
    }
    if (!res.ok) continue;
    const json = (await res.json()) as { chart?: { result?: Array<Record<string, unknown>> } };
    const r = json.chart?.result?.[0];
    if (!r) continue;
    const meta = r["meta"] as Record<string, unknown>;
    const ts = (r["timestamp"] as number[] | undefined) ?? [];
    const q = ((r["indicators"] as Record<string, unknown>)["quote"] as Array<Record<string, Array<number | null>>>)[0]!;
    const candles: Candle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q["open"]?.[i], h = q["high"]?.[i], l = q["low"]?.[i], c = q["close"]?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      candles.push({ t: ts[i]! * 1000, o, h, l, c, v: q["volume"]?.[i] ?? 0 });
    }
    if (candles.length < 160) return null;
    return {
      candles,
      name: String(meta["longName"] ?? meta["shortName"] ?? symbol),
      asOf: Number(meta["regularMarketTime"] ?? Date.now() / 1000) * 1000,
    };
  }
  return null;
}

export type RsiScanResult = { hits: RsiHit[]; scanned: number; failed: number; ranAt: number };

export async function runRsiScan(
  symbols: readonly string[],
  bias: "bull" | "bear" | "both" = "both",
  cfg: RsiConfig = DEFAULT_RSI_CONFIG,
  concurrency = 10,
): Promise<RsiScanResult> {
  const hits: RsiHit[] = [];
  let scanned = 0, failed = 0, cursor = 0;
  const worker = async () => {
    while (cursor < symbols.length) {
      const sym = symbols[cursor++]!;
      const data = await fetchDaily(sym);
      if (!data) { failed++; continue; }
      scanned++;
      const hit = detectRsiSetup(sym, data.name, data.candles, data.asOf, cfg);
      if (hit && (bias === "both" || hit.bias === bias)) hits.push(hit);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, symbols.length) }, worker));
  hits.sort((a, b) => b.score - a.score);
  return { hits, scanned, failed, ranAt: Date.now() };
}
