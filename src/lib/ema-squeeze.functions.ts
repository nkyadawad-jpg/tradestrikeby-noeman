import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeSqueeze, type SqueezeSignal } from "./ema-squeeze";
import { resample, type Candle } from "./indicators";

export type { SqueezeSignal };
const TFS = { "5": { res: "5", days: 20, label: "5-Min" }, "15": { res: "15", days: 45, label: "15-Min" }, "60": { res: "60", days: 90, label: "1-Hour" }, "240": { res: "240", days: 95, label: "4-Hour" }, D: { res: "D", days: 400, label: "Daily" }, W: { res: "W", days: 1080, label: "Weekly" } } as const;

function dropFormingIntraday(c: Candle[], mins: number, now: number) {
  const lc = c[c.length - 1];
  return lc && lc.t + mins * 60_000 > now ? c.slice(0, -1) : c;
}
function dropFormingDaily(c: Candle[], now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
  if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 930) return c.slice(0, -1);
  return c;
}

export const scanEmaSqueeze = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), fno: z.boolean() })).min(1).max(12),
    tf: z.enum(["5", "15", "60", "240", "D", "W"]),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { signals: [] as SqueezeSignal[], failed: 0, error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const now = Date.now(), cfg = TFS[data.tf];
    const signals: SqueezeSignal[] = []; let failed = 0;
    const fy = (s: string) => `NSE:${s}-EQ`;
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, data.items.map(i => fy(i.symbol))); } catch { /* candle close fallback */ }
    for (const it of data.items) {
      try {
        let c: Candle[];
        if (data.tf === "D" || data.tf === "W") {
          const d = dropFormingDaily(await f.fetchDailyLong(token, fy(it.symbol), cfg.days), now);
          c = data.tf === "W" ? resample(d, "weekly").slice(0, -1) : d;
        } else {
          const res = data.tf === "240" ? "60" : cfg.res;
          let raw = dropFormingIntraday(await f.fetchCandles15(token, fy(it.symbol), cfg.days, res), Number(res), now);
          if (data.tf === "240") raw = resample(raw, "4hourly").slice(0, -1);
          c = raw;
        }
        const s = analyzeSqueeze(it.symbol, it.fno, cfg.label, c);
        if (s) { const q = quotes[fy(it.symbol)]; if (q && q.lp > 0) { s.ltp = +q.lp.toFixed(2); s.ltpChg = +q.chp.toFixed(2); } signals.push(s); }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) return { signals, failed, error: "Fyers session expired — reconnect Fyers." };
        failed++;
      }
    }
    return { signals, failed, error: null as string | null };
  });
