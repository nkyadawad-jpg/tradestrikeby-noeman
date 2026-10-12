import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeSymbol, type HpSetup, type Style, type Universe } from "./hp-scan";
import { FNO_STOCKS } from "./fno-universe";
import { PA_UNIVERSE_500 } from "./pa-universe";

export type { HpSetup };

/** Indices with their Fyers symbols. */
export const HP_INDICES: { label: string; fy: string }[] = [
  { label: "NIFTY 50", fy: "NSE:NIFTY50-INDEX" }, { label: "BANK NIFTY", fy: "NSE:NIFTYBANK-INDEX" },
  { label: "FINNIFTY", fy: "NSE:FINNIFTY-INDEX" }, { label: "MIDCAP NIFTY", fy: "NSE:MIDCPNIFTY-INDEX" },
  { label: "NIFTY IT", fy: "NSE:NIFTYIT-INDEX" }, { label: "NIFTY AUTO", fy: "NSE:NIFTYAUTO-INDEX" },
  { label: "NIFTY PHARMA", fy: "NSE:NIFTYPHARMA-INDEX" }, { label: "NIFTY METAL", fy: "NSE:NIFTYMETAL-INDEX" },
  { label: "NIFTY FMCG", fy: "NSE:NIFTYFMCG-INDEX" }, { label: "NIFTY REALTY", fy: "NSE:NIFTYREALTY-INDEX" },
  { label: "NIFTY ENERGY", fy: "NSE:NIFTYENERGY-INDEX" }, { label: "NIFTY PSU BANK", fy: "NSE:NIFTYPSUBANK-INDEX" },
  { label: "NIFTY PVT BANK", fy: "NSE:NIFTYPVTBANK-INDEX" }, { label: "NIFTY MEDIA", fy: "NSE:NIFTYMEDIA-INDEX" },
  { label: "NIFTY NEXT 50", fy: "NSE:NIFTYNXT50-INDEX" }, { label: "SENSEX", fy: "BSE:SENSEX-INDEX" },
];
/** Short codes for HP_INDICES (same order) — usable wherever a symbol regex forbids spaces. */
export const HP_INDEX_CODES = ["NIFTY","BANKNIFTY","FINNIFTY","MIDCPNIFTY","NIFTYIT","NIFTYAUTO","NIFTYPHARMA","NIFTYMETAL","NIFTYFMCG","NIFTYREALTY","NIFTYENERGY","NIFTYPSUBANK","NIFTYPVTBANK","NIFTYMEDIA","NIFTYNXT50","SENSEX"] as const;
export const HP_FNO = Array.from(new Set(FNO_STOCKS));
const fnoSet = new Set(HP_FNO);
export const HP_OTHER = PA_UNIVERSE_500.filter(s => !fnoSet.has(s));

const RES_MIN: Record<string, number> = { "5": 5, "15": 15, "60": 60 };

export const scanHighProb = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({
    items: z.array(z.object({ symbol: z.string().min(1).max(40), universe: z.enum(["index", "fno", "other"]) })).min(1).max(20),
    styles: z.array(z.enum(["intraday", "swing", "positional"])).min(1),
    minRR: z.number().min(1).max(10).default(2),
  }).parse(i))
  .handler(async ({ data }) => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) throw new Error("Fyers not connected — click Connect Fyers and log in (daily).");
    const need = new Set<string>(["D"]);
    for (const s of data.styles) { if (s === "intraday") { need.add("5"); need.add("15"); need.add("60"); } if (s === "swing") { need.add("15"); need.add("60"); } if (s === "positional") need.add("60"); }
    const days: Record<string, number> = { "5": 5, "15": 14, "60": 75, D: 365 };
    const setups: HpSetup[] = []; const missing: { symbol: string; reason: string }[] = [];
    const now = Date.now();
    for (const it of data.items) {
      const fy = it.universe === "index" ? (HP_INDICES.find(x => x.label === it.symbol)?.fy ?? it.symbol) : `NSE:${it.symbol}-EQ`;
      try {
        const tf: Record<string, Awaited<ReturnType<typeof f.fetchCandles15>>> = {};
        for (const r of need) {
          let c = await f.fetchCandles15(token, fy, days[r]!, r);
          // Drop the still-forming candle — confirmed signals use completed bars only.
          const lc = c[c.length - 1];
          if (lc) {
            if (r === "D") { const ist = new Date(now + 5.5 * 3600_000); const lIst = new Date(lc.t + 5.5 * 3600_000);
              if (lIst.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 15 * 60 + 30) c = c.slice(0, -1); }
            else if (lc.t + RES_MIN[r]! * 60_000 > now) c = c.slice(0, -1);
          }
          tf[r] = c;
        }
        if (!tf["D"]?.length) { missing.push({ symbol: it.symbol, reason: "DATA UNAVAILABLE — no daily candles" }); continue; }
        for (const st of data.styles as Style[]) {
          setups.push(...analyzeSymbol(it.symbol, it.universe as Universe, st, { tf5: tf["5"], tf15: tf["15"], tf60: tf["60"], d: tf["D"] }, data.minRR));
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/token|auth|-16|-15|-8/i.test(msg)) throw new Error("Fyers session expired — reconnect Fyers.");
        missing.push({ symbol: it.symbol, reason: `DATA UNAVAILABLE — ${msg.slice(0, 120)}` });
      }
    }
    return { setups, missing, at: now };
  });
