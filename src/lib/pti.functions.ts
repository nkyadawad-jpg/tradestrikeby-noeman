import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzePti, outcomeOf, DEFAULT_PTI_CONFIG, type PtiResult, type Outcome } from "./pti-scan";
import { resample, type Candle } from "./indicators";

export type { PtiResult, Outcome };

function dropFormingDaily(c: Candle[], now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
  if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 930) return c.slice(0, -1);
  return c;
}
const authErr = (m: string) => /token|auth|-16|-15|-8/i.test(m);
const fy = (s: string) => `NSE:${s}-EQ`;

const weights = z.object({ tide: z.number(), wave: z.number(), rsi: z.number(), entry: z.number(), ema: z.number(), volume: z.number(), divergence: z.number(), pattern: z.number() });

export const scanPti = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), fno: z.boolean() })).min(1).max(10),
    config: z.object({ squeezePct: z.number().min(0.1).max(5), volMult: z.number().min(1).max(5), weights }).optional(),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { results: [] as PtiResult[], failed: 0, error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const now = Date.now(), cfg = data.config ?? DEFAULT_PTI_CONFIG;
    const results: PtiResult[] = []; let failed = 0;
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, data.items.map(i => fy(i.symbol))); } catch { /* fallback to candle close */ }
    for (const it of data.items) {
      try {
        const daily = dropFormingDaily(await f.fetchDailyLong(token, fy(it.symbol), 700), now);
        const weekly = resample(daily, "weekly").slice(0, -1);
        let h1 = await f.fetchCandles15(token, fy(it.symbol), 95, "60");
        const lc = h1[h1.length - 1]; if (lc && lc.t + 60 * 60_000 > now) h1 = h1.slice(0, -1);
        const h4 = resample(h1, "4hourly").slice(0, -1);
        const r = analyzePti(it.symbol, it.fno, daily, weekly, h4, h1, cfg);
        if (!r) { failed++; continue; }
        const q = quotes[fy(it.symbol)]; if (q && q.lp > 0) { r.ltp = +q.lp.toFixed(2); r.ltpChg = +q.chp.toFixed(2); }
        results.push(r);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (authErr(msg)) return { results, failed, error: "Fyers session expired — reconnect Fyers." };
        failed++;
      }
    }
    return { results, failed, error: null as string | null };
  });

export const trackPtiOutcomes = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ id: z.string(), symbol: z.string().min(1).max(40), at: z.number(), price: z.number(), dir: z.enum(["BULL", "BEAR"]), invalidation: z.number() })).min(1).max(15),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { outcomes: {} as Record<string, Outcome>, error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const outcomes: Record<string, Outcome> = {};
    for (const it of data.items) {
      try {
        const days = Math.min(350, Math.ceil((Date.now() - it.at) / 86400_000) + 5);
        const d = dropFormingDaily(await f.fetchCandles15(token, fy(it.symbol), days, "D"), Date.now());
        outcomes[it.id] = outcomeOf(d, it.at, it.price, it.dir, it.invalidation);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (authErr(msg)) return { outcomes, error: "Fyers session expired — reconnect Fyers." };
      }
    }
    return { outcomes, error: null as string | null };
  });
