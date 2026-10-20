import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { DEFAULT_RSI_CONFIG, detectRsiSetup, type RsiConfig, type RsiHit } from "./rsi-setups";
import type { Candle } from "./indicators";
import { detectZoneTwo, DEFAULT_ZONE_TWO } from "./rsi-zone-two";
import { detectZoneSwing, DEFAULT_ZONE_SWING } from "./rsi-zone-swing";

export type { RsiHit };
export type RsiScanResult = { hits: RsiHit[]; scanned: number; failed: number; ranAt: number; error?: string };

const zone = z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]);

/** Drop today's still-forming daily candle before 15:30 IST. */
function dropForming(c: Candle[], now: number) {
  const lc = c[c.length - 1];
  if (!lc) return c;
  const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
  const sameDay = l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10);
  return sameDay && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 15 * 60 + 30 ? c.slice(0, -1) : c;
}

export const scanRsiSetups = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      symbols: z.array(z.string().min(1).max(20)).min(1).max(12),
      bias: z.enum(["bull", "bear", "both"]).default("both"),
      strategy: z.enum(["a", "b", "c"]).default("a"),
      zoneTwo: z.object({ bullWeekly: z.number().min(0).max(100), bullDaily: z.number().min(0).max(100), bullMonthly: z.number().min(0).max(100), bullEarlier: z.number().min(0).max(100), bearWeekly: z.number().min(0).max(100), bearDaily: z.number().min(0).max(100), bearMonthly: z.number().min(0).max(100), bearEarlier: z.number().min(0).max(100), width: z.number().min(1).max(10), monthly: z.boolean(), earlier: z.boolean().optional(), weekly: z.boolean().optional(), daily: z.boolean().optional() }).optional(),
      zoneSwing: z.object({ bullWeekly: z.number().min(0).max(100), bullDaily: z.number().min(0).max(100), bullFlex: z.number().min(1).max(10), bearWeekly: z.number().min(0).max(100), bearDaily: z.number().min(0).max(100), bearFlex: z.number().min(1).max(10) }).optional(),
      config: z.object({
        weekly60: zone, weekly40: zone, daily40: zone, daily50: zone, daily60: zone,
        weeklyPeakMin: z.number(), weeklyTroughMax: z.number(),
        dailyPeakMin: z.number(), dailyTroughMax: z.number(),
        minScore: z.number().min(0).max(100),
      }).partial().optional(),
    }).parse(input),
  )
  .handler(async ({ data }): Promise<RsiScanResult> => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { hits: [], scanned: 0, failed: 0, ranAt: Date.now(), error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const cfg: RsiConfig = { ...DEFAULT_RSI_CONFIG, ...(data.config ?? {}) } as RsiConfig;
    const now = Date.now();
    const hits: RsiHit[] = [];
    let scanned = 0, failed = 0;
    const syms = data.symbols.map((s) => s.trim().toUpperCase());
    let quotes: Record<string, { lp: number; chp: number; name?: string }> = {};
    try { quotes = await f.fetchQuotes(token, syms.map((s) => `NSE:${s}-EQ`)); } catch { quotes = {}; }
    for (const sym of syms) {
      try {
        const candles = dropForming(await f.fetchDailyLong(token, `NSE:${sym}-EQ`, data.strategy === "b" && data.zoneTwo?.monthly ? 1500 : 720), now);
        if (candles.length < (data.strategy === "c" ? 60 : 160)) { failed++; continue; }
        scanned++;
        const hit = data.strategy === "c" ? detectZoneSwing(sym, candles, now, { ...DEFAULT_ZONE_SWING, ...(data.zoneSwing ?? {}) }, data.bias) : data.strategy === "b" ? detectZoneTwo(sym, candles, now, data.zoneTwo ? { ...DEFAULT_ZONE_TWO, ...data.zoneTwo } : DEFAULT_ZONE_TWO, cfg.minScore, data.bias) : detectRsiSetup(sym, sym, candles, now, cfg);
        if (hit && (data.bias === "both" || hit.bias === data.bias)) {
          const q = quotes[`NSE:${sym}-EQ`];
          if (q?.lp) {
            hit.price = +q.lp.toFixed(2);
            hit.changePct = +q.chp.toFixed(2);
            if (q.name) hit.name = q.name;
          }
          hits.push(hit);
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) return { hits, scanned, failed, ranAt: now, error: "Fyers session expired — reconnect Fyers." };
        failed++;
      }
    }
    return { hits, scanned, failed, ranAt: now };
  });
