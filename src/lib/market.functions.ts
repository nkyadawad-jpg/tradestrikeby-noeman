import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { analyze, type Analysis, type Candle } from "./indicators";

const YF = "https://query1.finance.yahoo.com";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

export type SearchHit = { symbol: string; name: string; exchange: string; type: string };

export const searchSymbols = createServerFn({ method: "GET" })
  .inputValidator((input) => z.object({ q: z.string().min(1).max(40) }).parse(input))
  .handler(async ({ data }): Promise<SearchHit[]> => {
    const url = `${YF}/v1/finance/search?q=${encodeURIComponent(data.q)}&quotesCount=10&newsCount=0`;
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    if (!res.ok) return [];
    const json = (await res.json()) as { quotes?: Array<Record<string, unknown>> };
    return (json.quotes ?? [])
      .filter((q) => typeof q["symbol"] === "string" && q["quoteType"] !== "OPTION")
      .map((q) => ({
        symbol: String(q["symbol"]),
        name: String(q["longname"] ?? q["shortname"] ?? q["symbol"]),
        exchange: String(q["exchDisp"] ?? q["exchange"] ?? ""),
        type: String(q["quoteType"] ?? ""),
      }))
      .slice(0, 8);
  });

const TF = z.enum(["hourly", "4hourly", "daily", "weekly", "monthly", "yearly"]);

export const getAnalysis = createServerFn({ method: "GET" })
  .inputValidator((input) =>
    z
      .object({
        symbol: z.string().min(1).max(30),
        mode: z.enum(["positional", "intraday"]),
        viewTf: TF.default("daily"),
        macdTf: TF.default("weekly"),
        oscTf: TF.default("daily"),
        rrTarget: z.number().min(0.5).max(20).default(3),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<Analysis> => {
    const raw = data.symbol.trim().toUpperCase();
    // Bare Indian tickers default to NSE.
    const candidates = raw.includes(".") || raw.startsWith("^") ? [raw] : [`${raw}.NS`, `${raw}.BO`, raw];
    const tfs = [data.viewTf, data.macdTf, data.oscTf];
    const needsIntraday = tfs.includes("hourly") || tfs.includes("4hourly");
    const needsLongHistory = tfs.includes("monthly") || tfs.includes("yearly");
    const range = needsIntraday ? "2y" : data.mode === "positional" ? (needsLongHistory ? "max" : "5y") : "3mo";
    const interval = needsIntraday ? "60m" : data.mode === "positional" ? "1d" : "15m";

    let payload: Record<string, unknown> | undefined;
    let used = raw;
    const attempts: string[] = [];
    for (const sym of candidates) {
      const url = `${YF}/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`;
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      attempts.push(`${sym}:${res.status}`);
      if (!res.ok) continue;
      const json = (await res.json()) as { chart?: { result?: Array<Record<string, unknown>> } };
      const result = json.chart?.result?.[0];
      if (result) {
        payload = result;
        used = sym;
        break;
      }
    }
    if (!payload) throw new Error(
      attempts.some((a) => a.endsWith(":429"))
        ? "Yahoo Finance is rate-limiting requests from the server right now. A data-provider API key is needed for reliable quotes."
        : `No data found for "${raw}". Try the full ticker, e.g. RELIANCE.NS or AAPL.`,
    );

    const meta = payload["meta"] as Record<string, unknown>;
    const ts = (payload["timestamp"] as number[] | undefined) ?? [];
    const q = ((payload["indicators"] as Record<string, unknown>)["quote"] as Array<Record<string, Array<number | null>>>)[0]!;

    const candles: Candle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q["open"]?.[i], h = q["high"]?.[i], l = q["low"]?.[i], c = q["close"]?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      candles.push({ t: ts[i]! * 1000, o, h, l, c, v: q["volume"]?.[i] ?? 0 });
    }
    if (candles.length < 40) throw new Error(`Not enough history for ${used} to run the Double Screen Check analysis.`);

    const price = Number(meta["regularMarketPrice"] ?? candles[candles.length - 1]!.c);
    const prevClose = Number(meta["chartPreviousClose"] ?? meta["previousClose"] ?? candles[candles.length - 2]!.c);

    return analyze(
      used,
      String(meta["longName"] ?? meta["shortName"] ?? used),
      String(meta["currency"] ?? "INR"),
      {
        price,
        prevClose,
        dayHigh: Number(meta["regularMarketDayHigh"] ?? candles[candles.length - 1]!.h),
        dayLow: Number(meta["regularMarketDayLow"] ?? candles[candles.length - 1]!.l),
        weekHigh52: Number(meta["fiftyTwoWeekHigh"] ?? 0),
        weekLow52: Number(meta["fiftyTwoWeekLow"] ?? 0),
        volume: Number(meta["regularMarketVolume"] ?? 0),
        asOf: Number(meta["regularMarketTime"] ?? Date.now() / 1000) * 1000,
      },
      candles,
      data.mode,
      { view: data.viewTf, macd: data.macdTf, osc: data.oscTf },
      data.rrTarget,
    );
  });
