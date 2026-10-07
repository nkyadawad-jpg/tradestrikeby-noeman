import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { checkOpen15, immediateOtmCall, DEFAULT_OPEN15, type Open15Check } from "./obo-open15";
import { FNO_INDICES } from "./fno-universe";

export type Open15Row = Open15Check & {
  underlying: string; isIndex: boolean; spot: number;
  option: { symbol: string; strike: number; ltp: number; volume: number; oi: number | null; expiry: string } | null;
};

const dropForming = (c: { t: number }[], now: number) => {
  const l = c[c.length - 1]; return l && l.t + 15 * 60_000 > now ? c.slice(0, -1) : c;
};

export const scanOpen15 = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    symbols: z.array(z.string().min(1).max(20)).min(1).max(15),
    rsiMin: z.number().min(50).max(80).optional(), volMult: z.number().min(0).max(5).optional(), bodyMin: z.number().min(0).max(1).optional(),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { rows: [] as Open15Row[], missing: [] as { sym: string; reason: string }[], error: "Fyers not connected — click Connect Fyers and log in (daily)." };
    const cfg = { ...DEFAULT_OPEN15, ...Object.fromEntries(Object.entries({ rsiMin: data.rsiMin, volMult: data.volMult, bodyMin: data.bodyMin }).filter(([, v]) => v != null)) };
    const rows: Open15Row[] = []; const missing: { sym: string; reason: string }[] = [];
    const now = Date.now();
    for (const sym of data.symbols) {
      const isIndex = FNO_INDICES.includes(sym);
      const under = f.toFyersUnderlying(sym);
      try {
        const c = dropForming(await f.fetchCandles15(token, under, 10), now) as Awaited<ReturnType<typeof f.fetchCandles15>>;
        const chk = checkOpen15(c, cfg, isIndex);
        if (!chk) { missing.push({ sym, reason: "No completed opening 15M candle yet" }); continue; }
        let spot = c[c.length - 1]?.c ?? chk.close;
        let option: Open15Row["option"] = null;
        if (chk.ok) {
          try {
            const ch = await f.fetchChain(token, under, 4);
            if (ch.spot) spot = ch.spot;
            const strike = immediateOtmCall(ch.rows.map(r => r.strike), spot);
            const r = ch.rows.find(x => x.strike === strike && x.type === "CE");
            if (r) option = { symbol: r.symbol, strike: r.strike, ltp: r.ltp, volume: r.volume, oi: r.oi, expiry: ch.expiries[0]?.label ?? "—" };
          } catch { /* option chain unavailable */ }
        }
        rows.push({ ...chk, underlying: sym, isIndex, spot, option });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16\b|-15\b|-8\b|401|403/i.test(msg)) return { rows, missing, error: "Fyers session expired — reconnect Fyers." };
        missing.push({ sym, reason: msg.slice(0, 100) });
      }
    }
    return { rows, missing, error: null as string | null };
  });
