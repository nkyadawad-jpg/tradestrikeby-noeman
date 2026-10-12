import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { scanRbb, type RbbConfig, type RbbResult, type TfData } from "./rbb-scan";
import type { Candle } from "./indicators";
import { resample } from "./indicators";

export type { RbbResult, RbbConfig };
export type RbbScanResult = { results: RbbResult[]; failed: number; error: string | null };

/** Drop today's still-forming daily candle before 15:30 IST. */
function dropFormingDaily(c: Candle[], now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
  if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 930) return c.slice(0, -1);
  return c;
}

const condSchema = z.object({
  id: z.string(), kind: z.enum(["bb", "rsi", "ema", "confluence"]),
  band: z.enum(["upper", "middle", "lower"]).optional(),
  cond: z.string(),
  tf: z.enum(["monthly", "weekly", "daily", "hourly"]),
  period: z.number().min(2).max(300),
  sd: z.number().min(0.5).max(5).optional(),
  source: z.enum(["close", "open", "high", "low", "typical"]).optional(),
  tolPct: z.number().min(0.1).max(10).optional(),
  level: z.number().min(0).max(100).optional(),
  level2: z.number().min(0).max(100).optional(),
  tol: z.number().min(0.5).max(15).optional(),
  lookback: z.number().int().min(1).max(20).optional(),
  mode: z.string().optional(),
});

export const scanRbbServer = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), fno: z.boolean(), fy: z.string().max(60).optional() })).min(1).max(10),
    config: z.object({
      groupJoin: z.enum(["AND", "OR"]),
      showPartial: z.boolean(),
      withinMidPct: z.number().optional(), withinUpPct: z.number().optional(), withinLoPct: z.number().optional(),
      squeeze: z.boolean().optional(), expansion: z.boolean().optional(),
      groups: z.array(z.object({ id: z.string(), label: z.string(), join: z.enum(["AND", "OR"]), conds: z.array(condSchema) })).min(1).max(6),
    }),
  }).parse(i))
  .handler(async ({ data }): Promise<RbbScanResult> => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { results: [], failed: 0, error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const cfg = data.config as unknown as RbbConfig;
    const now = Date.now();
    const results: RbbResult[] = [];
    let failed = 0;
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, data.items.map(i => i.fy ?? `NSE:${i.symbol}-EQ`)); } catch { /* candle close fallback */ }
    for (const it of data.items) {
      const sym = it.fy ?? `NSE:${it.symbol}-EQ`;
      try {
        const daily = dropFormingDaily(await f.fetchDailyLong(token, sym, 1080), now);
        let h1 = await f.fetchCandles15(token, sym, 120, "60");
        const lc = h1[h1.length - 1]; if (lc && lc.t + 60 * 60_000 > now) h1 = h1.slice(0, -1);
        const tfData: TfData = {
          daily,
          weekly: resample(daily, "weekly"),
          monthly: resample(daily, "monthly"),
          hourly: h1,
        };
        const r = scanRbb(it.symbol, it.fno, !!it.fy, tfData, cfg);
        if (!r) { failed++; continue; }
        const q = quotes[sym];
        if (q && q.lp > 0) { r.ltp = +q.lp.toFixed(2); r.ltpChg = +q.chp.toFixed(2); }
        results.push(r);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) return { results, failed, error: "Fyers session expired — reconnect Fyers." };
        failed++;
      }
    }
    results.sort((a, b) => b.score - a.score || b.matched - a.matched);
    return { results, failed, error: null };
  });
