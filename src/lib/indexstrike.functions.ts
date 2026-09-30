import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeIndex, type IsSignal, type IsOption } from "./indexstrike";
import type { Candle } from "./indicators";

export type { IsSignal };

/** The only four indices this module analyses. `chain` = option-chain underlying on Fyers. */
export const IS_INDICES = [
  { label: "NIFTY 50", fy: "NSE:NIFTY50-INDEX" },
  { label: "SENSEX", fy: "BSE:SENSEX-INDEX" },
  { label: "NIFTY MIDCAP SELECT", fy: "NSE:MIDCPNIFTY-INDEX" },
  { label: "NIFTY NEXT 50", fy: "NSE:NIFTYNXT50-INDEX" },
] as const;

const dropForming = (c: Candle[], min: number, now: number) => {
  const l = c[c.length - 1]; return l && l.t + min * 60_000 > now ? c.slice(0, -1) : c;
};

export const scanIndexStrike = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({ indices: z.array(z.string().max(30)).min(1).max(4), options: z.boolean() }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const now = Date.now();
    const list = IS_INDICES.filter(x => data.indices.includes(x.label));
    const signals: IsSignal[] = []; const missing: { index: string; reason: string }[] = [];
    let quotes: Record<string, { lp: number; chp: number }> = {};
    try { quotes = await f.fetchQuotes(token, list.map(x => x.fy)); } catch { /* use candle close */ }
    for (const ix of list) {
      try {
        const c5 = dropForming(await f.fetchCandles15(token, ix.fy, 7, "5"), 5, now);
        const c15 = dropForming(await f.fetchCandles15(token, ix.fy, 14, "15"), 15, now);
        const s = analyzeIndex(ix.label, c5, c15);
        if (!s) { missing.push({ index: ix.label, reason: "Not enough completed 5M/15M candles" }); continue; }
        const q = quotes[ix.fy];
        if (q && q.lp > 0) { s.ltp = +q.lp.toFixed(2); s.ltpChg = +q.chp.toFixed(2); }
        if (data.options && s.action !== "NO TRADE") {
          try {
            const ch = await f.fetchChain(token, ix.fy, 4);
            const type = s.action === "BUY CALL" ? "CE" : "PE";
            const spot = ch.spot || s.price;
            const strikes = [...new Set(ch.rows.map(r => r.strike))].sort((a, b) => a - b);
            const ai = strikes.reduce((b, k, i) => Math.abs(k - spot) < Math.abs(strikes[b]! - spot) ? i : b, 0);
            const itm = type === "CE" ? ai - 1 : ai + 1, otm = type === "CE" ? ai + 1 : ai - 1;
            const opts: IsOption[] = [];
            for (const [tag, i] of [["ITM", itm], ["ATM", ai], ["OTM", otm]] as const) {
              const r = ch.rows.find(x => x.strike === strikes[i] && x.type === type); if (!r) continue;
              const spreadPct = r.bid > 0 && r.ask > 0 ? +(((r.ask - r.bid) / ((r.ask + r.bid) / 2)) * 100).toFixed(2) : null;
              opts.push({ symbol: r.symbol, strike: r.strike, type, tag, ltp: r.ltp, oi: r.oi, oiChg: r.oiChg, volume: r.volume, spreadPct,
                liquid: r.volume > 1000 && (spreadPct == null || spreadPct <= 3) });
            }
            s.options = opts.sort((a, b) => Number(b.liquid) - Number(a.liquid) || b.volume - a.volume);
            if (opts.length && !opts.some(o => o.liquid)) s.warnings.push("No liquid contract found near ATM — check spreads before buying.");
          } catch (e) { s.warnings.push(`Option chain unavailable: ${(e instanceof Error ? e.message : String(e)).slice(0, 80)}`); }
        }
        signals.push(s);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) throw new Error("Fyers session expired — reconnect Fyers.");
        missing.push({ index: ix.label, reason: msg.slice(0, 120) });
      }
    }
    return { signals, missing, at: now };
  });
