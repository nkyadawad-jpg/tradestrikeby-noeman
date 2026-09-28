import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeElliottDaily, type EwSetup } from "./ew-daily";
import { HP_INDICES } from "./hp.functions";

export type { EwSetup };

export const scanElliottDaily = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), universe: z.enum(["index", "fno", "other"]) })).min(1).max(12),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const now = Date.now();
    const setups: EwSetup[] = []; const missing: { symbol: string; reason: string }[] = [];
    for (const it of data.items) {
      const fy = it.universe === "index" ? (HP_INDICES.find(x => x.label === it.symbol)?.fy ?? it.symbol) : `NSE:${it.symbol}-EQ`;
      try {
        let c = await f.fetchDailyLong(token, fy, 720);
        const lc = c[c.length - 1];
        if (lc) {
          const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
          if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 15 * 60 + 30) c = c.slice(0, -1);
        }
        if (c.length < 120) { missing.push({ symbol: it.symbol, reason: "Not enough daily history" }); continue; }
        setups.push(...analyzeElliottDaily(it.symbol, it.universe, c));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) throw new Error("Fyers session expired — reconnect Fyers.");
        missing.push({ symbol: it.symbol, reason: `DATA UNAVAILABLE — ${msg.slice(0, 120)}` });
      }
    }
    return { setups, missing, at: now };
  });
