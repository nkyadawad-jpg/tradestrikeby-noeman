import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeInvest, type IiResult } from "./invest-scan";
import type { Candle } from "./indicators";
import { FNO_STOCKS } from "./fno-universe";
import { PA_UNIVERSE_500 } from "./pa-universe";
import { NSE_ALL } from "./nse-all";

export type { IiResult };

const fno = new Set(FNO_STOCKS);
/** Investable universe: Nifty 500 constituents plus all F&O stocks (deduplicated). */
export const II_UNIVERSE: { symbol: string; group: "fno" | "other" }[] = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500]))
  .map(s => ({ symbol: s, group: fno.has(s) ? "fno" as const : "other" as const }));
const core = new Set(II_UNIVERSE.map(x => x.symbol));
/** Every NSE-listed equity: core universe first, then all remaining listed companies. */
export const II_ALL: { symbol: string; group: "fno" | "other" | "listed" }[] = [
  ...II_UNIVERSE, ...Array.from(new Set(NSE_ALL)).filter(s => !core.has(s)).map(s => ({ symbol: s, group: "listed" as const })),
];

let benchCache: { at: number; c: Candle[] } | null = null;

export const scanInvest = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), group: z.enum(["fno", "other", "listed"]) })).min(1).max(10),
    horizon: z.enum(["3m", "6m", "1y", "lt"]),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const now = Date.now();
    let bench: Candle[] | null = null;
    if (benchCache && now - benchCache.at < 3600_000) bench = benchCache.c;
    else { try { bench = await f.fetchDailyLong(token, "NSE:NIFTY50-INDEX", 400); benchCache = { at: now, c: bench }; } catch { bench = null; } }
    const results: IiResult[] = []; const missing: { symbol: string; reason: string }[] = [];
    for (const it of data.items) {
      try {
        const d = await f.fetchDailyLong(token, `NSE:${it.symbol}-EQ`, 1080);
        if (d.length < 200) { missing.push({ symbol: it.symbol, reason: "DATA_ERROR — less than 200 daily candles" }); continue; }
        const r = analyzeInvest(it.symbol, it.group, data.horizon, d, bench, now);
        if (r) results.push(r);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) throw new Error("Fyers session expired — reconnect Fyers.");
        missing.push({ symbol: it.symbol, reason: `DATA_ERROR — ${msg.slice(0, 120)}` });
      }
    }
    return { results, missing, at: now };
  });
