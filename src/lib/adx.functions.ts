import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeAdx, type AdxResult } from "./adx-scan";
import type { Candle } from "./indicators";

export type { AdxResult };

function dropFormingDaily(c: Candle[], now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
  if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 930) return c.slice(0, -1);
  return c;
}
const fy = (s: string) => `NSE:${s}-EQ`;

export const scanAdx = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), fno: z.boolean(), fy: z.string().max(60).optional() })).min(1).max(10),
    period: z.number().int().min(5).max(50).default(14),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { results: [] as AdxResult[], failed: 0, error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const now = Date.now(); const results: AdxResult[] = []; let failed = 0;
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, data.items.map(i => i.fy ?? fy(i.symbol))); } catch { /* use candle close */ }
    for (const it of data.items) {
      const sym = it.fy ?? fy(it.symbol);
      try {
        const daily = dropFormingDaily(await f.fetchCandles15(token, sym, 300, "D"), now);
        let h1 = await f.fetchCandles15(token, sym, 40, "60");
        const lc = h1[h1.length - 1]; if (lc && lc.t + 60 * 60_000 > now) h1 = h1.slice(0, -1);
        const r = analyzeAdx(it.symbol, it.fno, daily, h1, data.period);
        if (!r) { failed++; continue; }
        if (it.fy) r.isIndex = true;
        const q = quotes[sym]; if (q && q.lp > 0) { r.ltp = +q.lp.toFixed(2); r.ltpChg = +q.chp.toFixed(2); }
        results.push(r);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) return { results, failed, error: "Fyers session expired — reconnect Fyers." };
        failed++;
      }
    }
    return { results, failed, error: null as string | null };
  });
