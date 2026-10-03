import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeEws, type EwsResult } from "./ews-scan";
import { resample, type Candle } from "./indicators";

export type { EwsResult };

const CACHE = new Map<string, { at: number; c: Candle[] }>();
const TTL = 15 * 60_000;
async function cached(key: string, load: () => Promise<Candle[]>) {
  const hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.c;
  const c = await load(); CACHE.set(key, { at: Date.now(), c }); return c;
}
function dropFormingDaily(c: Candle[], now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
  if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 930) return c.slice(0, -1);
  return c;
}
const fy = (s: string) => `NSE:${s}-EQ`;

export const scanEws = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({ items: z.array(z.object({ symbol: z.string().min(1).max(40), fno: z.boolean() })).min(1).max(10) }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { results: [] as EwsResult[], failed: 0, error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const now = Date.now(); const results: EwsResult[] = []; let failed = 0;
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, data.items.map(i => fy(i.symbol))); } catch { /* candle close fallback */ }
    for (const it of data.items) {
      try {
        const daily = dropFormingDaily(await cached(`D:${it.symbol}`, () => f.fetchDailyLong(token, fy(it.symbol), 1440)), now);
        const weekly = resample(daily, "weekly").slice(0, -1);
        let h1 = await cached(`60:${it.symbol}`, () => f.fetchCandles15(token, fy(it.symbol), 95, "60"));
        const lc = h1[h1.length - 1]; if (lc && lc.t + 60 * 60_000 > now) h1 = h1.slice(0, -1);
        const h4 = resample(h1, "4hourly").slice(0, -1);
        const r = analyzeEws(it.symbol, it.fno, weekly, h4, h1);
        if (!r) continue; // no tradeable 4H impulse or insufficient data — never forced
        const q = quotes[fy(it.symbol)]; if (q && q.lp > 0) { r.ltp = +q.lp.toFixed(2); r.ltpChg = +q.chp.toFixed(2); }
        results.push(r);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) return { results, failed, error: "Fyers session expired — reconnect Fyers." };
        failed++;
      }
    }
    return { results, failed, error: null as string | null };
  });
