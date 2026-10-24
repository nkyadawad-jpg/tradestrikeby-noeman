/** Server-only Fyers API v3 helpers. Access token lives in an httpOnly cookie set by the login callback. */
import { createHash } from "node:crypto";
import type { Candle } from "@/lib/indicators";

export const FYERS_API = "https://api-t1.fyers.in";
export const FYERS_REDIRECT = "https://tradestrikeby-noeman.lovable.app/api/public/fyers-callback";
export const TOKEN_COOKIE = "fyers_at";
export const STATE_COOKIE = "fyers_state";

export function fyersCreds() {
  const appId = process.env["FYERS_APP_ID"];
  const secret = process.env["FYERS_SECRET_ID"];
  if (!appId || !secret) throw new Error("Fyers App ID / Secret not configured");
  return { appId, secret };
}

export function appIdHash(appId: string, secret: string) {
  return createHash("sha256").update(`${appId}:${secret}`).digest("hex");
}

/** Seconds until next 06:00 IST (Fyers tokens expire daily). */
export function secondsUntilTokenExpiry(now = Date.now()) {
  const IST = 5.5 * 3600_000;
  const d = new Date(now + IST);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 6, 0, 0) - IST;
  const target = next > now ? next : next + 86400_000;
  return Math.max(60, Math.floor((target - now) / 1000));
}

export class FyersError extends Error {
  constructor(message: string, public status?: number) { super(message); }
}

/** Global throttle: Fyers allows ~10 req/s and ~200 req/min. Stay well under (≈3/s). */
const MIN_GAP_MS = 340;
let nextSlot = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait) await sleep(wait);
}

async function fyersGet(token: string, path: string, query: Record<string, string>) {
  const { appId } = fyersCreds();
  const url = `${FYERS_API}${path}?${new URLSearchParams(query)}`;
  for (let attempt = 0; ; attempt++) {
    await throttle();
    const res = await fetch(url, { headers: { Authorization: `${appId}:${token}` } });
    const text = await res.text();
    if ((res.status === 429 || /error code: 1015/i.test(text)) && attempt < 4) {
      const backoff = 1500 * 2 ** attempt;
      nextSlot = Math.max(nextSlot, Date.now() + backoff);
      await sleep(backoff);
      continue;
    }
    let json: any;
    try { json = JSON.parse(text); } catch {
      if (res.status === 429) throw new FyersError("Fyers rate limit hit — wait a minute and scan again", 429);
      throw new FyersError(`Fyers ${res.status}: ${text.slice(0, 200)}`, res.status);
    }
    if (!res.ok || json.s !== "ok") {
      const msg = json?.message ?? `HTTP ${res.status}`;
      throw new FyersError(`Fyers: ${msg}`, res.status === 200 ? json?.code : res.status);
    }
    return json;
  }
}

export type ChainRow = {
  symbol: string; strike: number; type: "CE" | "PE"; ltp: number; chgPct: number;
  bid: number; ask: number; volume: number; oi: number | null; oiChg: number | null;
  priceChangePct?: number | null;
};
export type Chain = { spot: number; rows: ChainRow[]; expiries: { label: string; ts: string }[] };

export async function fetchChain(token: string, underlying: string, strikecount: number, expiryTs?: string): Promise<Chain> {
  const q: Record<string, string> = { symbol: underlying, strikecount: String(strikecount) };
  if (expiryTs) q.timestamp = expiryTs;
  const j = await fyersGet(token, "/data/options-chain-v3", q);
  const list: any[] = j.data?.optionsChain ?? [];
  const under = list.find((x) => !x.option_type);
  const rows: ChainRow[] = list.filter((x) => x.option_type === "CE" || x.option_type === "PE").map((x) => ({
    symbol: x.symbol, strike: Number(x.strike_price), type: x.option_type, ltp: Number(x.ltp ?? 0),
    chgPct: Number(x.ltpchp ?? 0), bid: Number(x.bid ?? 0), ask: Number(x.ask ?? 0),
    priceChangePct: x.ltpchp != null && Number.isFinite(Number(x.ltpchp)) ? Number(x.ltpchp) : null,
    volume: Number(x.volume ?? 0), oi: x.oi != null ? Number(x.oi) : null, oiChg: x.oich != null ? Number(x.oich) : null,
  }));
  const expiries = (j.data?.expiryData ?? []).map((e: any) => ({ label: String(e.date), ts: String(e.expiry) }));
  return { spot: Number(under?.ltp ?? 0), rows, expiries };
}

const ymd = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);

/** 15-minute candles for the last `days` calendar days. */
export async function fetchCandles15(token: string, symbol: string, days = 12, resolution = "15", offsetDays = 0): Promise<Candle[]> {
  const now = Date.now();
  const j = await fyersGet(token, "/data/history", {
    symbol, resolution, date_format: "1",
    range_from: ymd(now - (days + offsetDays) * 86400_000), range_to: ymd(now - offsetDays * 86400_000), cont_flag: "1",
  });
  return (j.candles ?? []).map((c: number[]) => ({ t: c[0] * 1000, o: c[1], h: c[2], l: c[3], c: c[4], v: c[5] ?? 0 }));
}

/** Map app symbol to Fyers underlying. */
export function toFyersUnderlying(sym: string) {
  const s = sym.toUpperCase().trim();
  const idx: Record<string, string> = {
    NIFTY: "NSE:NIFTY50-INDEX", NIFTY50: "NSE:NIFTY50-INDEX", BANKNIFTY: "NSE:NIFTYBANK-INDEX",
    FINNIFTY: "NSE:FINNIFTY-INDEX", MIDCPNIFTY: "NSE:MIDCPNIFTY-INDEX", SENSEX: "BSE:SENSEX-INDEX", BANKEX: "BSE:BANKEX-INDEX", NIFTYNXT50: "NSE:NIFTYNXT50-INDEX",
    NIFTYIT: "NSE:NIFTYIT-INDEX", NIFTYAUTO: "NSE:NIFTYAUTO-INDEX", NIFTYPHARMA: "NSE:NIFTYPHARMA-INDEX", NIFTYMETAL: "NSE:NIFTYMETAL-INDEX",
    NIFTYFMCG: "NSE:NIFTYFMCG-INDEX", NIFTYREALTY: "NSE:NIFTYREALTY-INDEX", NIFTYENERGY: "NSE:NIFTYENERGY-INDEX", NIFTYPSUBANK: "NSE:NIFTYPSUBANK-INDEX",
    NIFTYPVTBANK: "NSE:NIFTYPVTBANK-INDEX", NIFTYMEDIA: "NSE:NIFTYMEDIA-INDEX",
  };
  return idx[s] ?? `NSE:${s}-EQ`;
}

/** Daily candles over a long window, fetched in ≤360-day chunks (Fyers caps daily ranges at 366 days). */
export async function fetchDailyLong(token: string, symbol: string, totalDays = 1080): Promise<Candle[]> {
  const now = Date.now();
  const out: Candle[] = [];
  for (let end = 0; end < totalDays; end += 360) {
    const to = now - end * 86400_000, from = now - Math.min(end + 360, totalDays) * 86400_000;
    const j = await fyersGet(token, "/data/history", { symbol, resolution: "D", date_format: "1", range_from: ymd(from), range_to: ymd(to), cont_flag: "1" });
    const cs = (j.candles ?? []).map((c: number[]) => ({ t: c[0] * 1000, o: c[1], h: c[2], l: c[3], c: c[4], v: c[5] ?? 0 }));
    out.unshift(...cs);
    if (!cs.length) break;
  }
  const seen = new Set<number>();
  return out.filter(c => (seen.has(c.t) ? false : (seen.add(c.t), true))).sort((a, b) => a.t - b.t);
}

/** Live last-traded prices from Fyers quotes (up to 50 symbols per call). */
export async function fetchQuotes(token: string, symbols: string[]): Promise<Record<string, { lp: number; chp: number; name?: string }>> {
  const out: Record<string, { lp: number; chp: number; name?: string }> = {};
  for (let i = 0; i < symbols.length; i += 50) {
    const j = await fyersGet(token, "/data/quotes", { symbols: symbols.slice(i, i + 50).join(",") });
    for (const d of j.d ?? []) if (d?.v?.lp != null) out[d.n] = {
      lp: Number(d.v.lp),
      chp: Number(d.v.chp ?? 0),
      name: d.v.short_name ? String(d.v.short_name) : d.v.description ? String(d.v.description) : undefined,
    };
  }
  return out;
}

/** Market depth snapshot (includes OI for derivatives). Returns null fields when Fyers omits them. */
export async function fetchDepth(token: string, symbol: string) {
  const j = await fyersGet(token, "/data/depth", { symbol, ohlcv_flag: "1" });
  const d = j.d?.[symbol];
  if (!d) return null;
  const n = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return { ltp: n(d.ltp), chp: n(d.chp), ch: n(d.ch), oi: n(d.oi), pdoi: n(d.pdoi), volume: n(d.v ?? d.volume), buyQty: n(d.totalbuyqty), sellQty: n(d.totalsellqty), expiry: d.expiry ? String(d.expiry) : null };
}
