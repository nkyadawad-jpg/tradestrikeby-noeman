/** Daily-candle fetch + PAPA scan over the F&O universe. Server-only. */

import { detectPapa, type PapaHit } from "./papa-scan";
import type { Candle } from "./indicators";

const HOSTS = ["https://query2.finance.yahoo.com", "https://query1.finance.yahoo.com"];
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

/** Liquid NSE F&O names scanned daily. */
export const PAPA_UNIVERSE = [
  "RELIANCE", "HDFCBANK", "ICICIBANK", "INFY", "TCS", "SBIN", "AXISBANK", "KOTAKBANK",
  "LT", "ITC", "BHARTIARTL", "HINDUNILVR", "MARUTI", "TATAMOTORS", "TATASTEEL", "JSWSTEEL",
  "HINDALCO", "COALINDIA", "ONGC", "NTPC", "POWERGRID", "BPCL", "IOC", "GAIL",
  "SUNPHARMA", "CIPLA", "DRREDDY", "DIVISLAB", "APOLLOHOSP", "TITAN", "ASIANPAINT", "NESTLEIND",
  "BAJFINANCE", "BAJAJFINSV", "HDFCLIFE", "SBILIFE", "INDUSINDBK", "BANKBARODA", "PNB", "CANBK",
  "WIPRO", "HCLTECH", "TECHM", "LTIM", "PERSISTENT", "ADANIENT", "ADANIPORTS", "DLF",
  "GRASIM", "ULTRACEMCO", "AMBUJACEM", "SHREECEM", "EICHERMOT", "HEROMOTOCO", "BAJAJ-AUTO", "M&M",
  "BEL", "HAL", "IRCTC", "IRFC", "ZOMATO", "PAYTM", "TRENT", "PIDILITIND",
  "VEDL", "NMDC", "SAIL", "TVSMOTOR", "MOTHERSON", "BHARATFORG", "CUMMINSIND", "ABB",
  "SIEMENS", "HAVELLS", "VOLTAS", "DIXON", "TATACONSUM", "BRITANNIA", "DABUR", "MARICO",
] as const;

async function fetchDaily(symbol: string): Promise<{ candles: Candle[]; name: string; asOf: number } | null> {
  for (const host of HOSTS) {
    const url = `${host}/v8/finance/chart/${encodeURIComponent(symbol + ".NS")}?range=1y&interval=1d`;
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
    if (candles.length < 60) return null;
    return {
      candles,
      name: String(meta["longName"] ?? meta["shortName"] ?? symbol),
      asOf: Number(meta["regularMarketTime"] ?? Date.now() / 1000) * 1000,
    };
  }
  return null;
}

export type PapaScanResult = { hits: PapaHit[]; scanned: number; failed: number; ranAt: number };

export async function runPapaScan(symbols: readonly string[], concurrency = 6): Promise<PapaScanResult> {
  const hits: PapaHit[] = [];
  let scanned = 0, failed = 0;
  let cursor = 0;
  const worker = async () => {
    while (cursor < symbols.length) {
      const sym = symbols[cursor++]!;
      const data = await fetchDaily(sym);
      if (!data) { failed++; continue; }
      scanned++;
      const hit = detectPapa(sym, data.name, data.candles, data.asOf);
      if (hit) hits.push(hit);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, symbols.length) }, worker));
  hits.sort((a, b) => b.patterns.length - a.patterns.length || Math.abs(b.rsi - 50) - Math.abs(a.rsi - 50));
  return { hits, scanned, failed, ranAt: Date.now() };
}
