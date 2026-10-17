import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeErr, ERR_DEFAULTS, type ErrResult } from "./err-scan";
import { resample, type Candle } from "./indicators";

export type { ErrResult };

import { errCompleted } from "./err-candles";

export const scanErr = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), kind: z.enum(["F&O", "Non-F&O", "Index"]), fy: z.string().max(60).optional() })).min(1).max(8),
    mode: z.enum(["positional", "intraday"]),
    rsiLen: z.number().int().min(5).max(30).default(14),
    volLen: z.number().int().min(5).max(60).default(20),
    validity: z.number().int().min(5).max(60).default(20),
    warn: z.number().min(10).max(90).default(40), watch: z.number().min(20).max(95).default(60), high: z.number().min(30).max(100).default(75),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { results: [] as ErrResult[], failed: [] as string[], error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const now = Date.now(), results: ErrResult[] = [], failed: string[] = [];
    const cfg = { ...ERR_DEFAULTS, rsiLen: data.rsiLen, volLen: data.volLen, validity: data.validity, bands: { warn: data.warn, watch: data.watch, high: data.high } };
    const fyOf = (it: { symbol: string; fy?: string }) => it.fy ?? `NSE:${it.symbol}-EQ`;
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, data.items.map(fyOf)); } catch { /* show candle close */ }
    for (const it of data.items) {
      const sym = fyOf(it);
      try {
        let r: ErrResult | null;
        if (data.mode === "positional") {
          const d = errCompleted(await f.fetchCandles15(token, sym, 730, "D"), 86400_000, now);
          let lower: Candle[] = [];
          try { lower = errCompleted(await f.fetchCandles15(token, sym, 100, "60"), 3600_000, now); } catch { failed.push(`${it.symbol}: 1H trigger history unavailable`); }
          r = analyzeErr(it.symbol, it.kind, "Daily", "Weekly", d, errCompleted(resample(d, "weekly"), 7 * 86400_000, now), 86400_000, 7 * 86400_000, now, cfg, lower, 3600_000, "1H");
        } else {
          const m15 = errCompleted(await f.fetchCandles15(token, sym, 25, "15"), 15 * 60_000, now);
          const h1 = errCompleted(await f.fetchCandles15(token, sym, 60, "60"), 60 * 60_000, now);
          let lower: Candle[] = [];
          try { lower = errCompleted(await f.fetchCandles15(token, sym, 25, "5"), 5 * 60_000, now); } catch { failed.push(`${it.symbol}: 5m trigger history unavailable`); }
          r = analyzeErr(it.symbol, it.kind, "15m", "1H", m15, h1, 15 * 60_000, 60 * 60_000, now, cfg, lower, 5 * 60_000, "5m");
        }
        if (!r) { failed.push(`${it.symbol}: insufficient history`); continue; }
        const q = quotes[sym]; if (q && q.lp > 0) { r.ltp = +q.lp.toFixed(2); r.ltpChg = +q.chp.toFixed(2); }
        results.push(r);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) return { results, failed, error: "Fyers session expired — reconnect Fyers." };
        failed.push(`${it.symbol}: data unavailable`);
      }
    }
    return { results, failed, error: null as string | null };
  });
