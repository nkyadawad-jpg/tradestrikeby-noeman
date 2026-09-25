/** Options Structure Breakout engine — pure, runs on the OPTION CONTRACT's own OHLCV. No look-ahead. */
import { rsiSeries, ema, type Candle } from "./indicators";

export type OboConfig = {
  pivot: number;            // bars each side for swing detection
  mode: "early" | "confirmed";
  freshMax: number;         // %
  extendedMax: number;      // %
  callRsi: number;          // 60
  putRsi: number;           // 60 on PE premium chart (= underlying weakness)
  watchRsi: number;         // 50
  minVolRatio: number;      // 1.2
  maxSpreadPct: number;     // 3
  minVolume: number;        // contracts traded today
  lookback: number;         // bars scanned for a recent break
};
export const DEFAULT_OBO: OboConfig = {
  pivot: 3, mode: "confirmed", freshMax: 3, extendedMax: 6, callRsi: 60, putRsi: 60, watchRsi: 50,
  minVolRatio: 1.2, maxSpreadPct: 3, minVolume: 1000, lookback: 6,
};

export type Side = "CE" | "PE";
export type Stage = "DEVELOPING" | "15M BREAK" | "CONFIRMED" | "RSI EARLY" | "WAIT" | "FAILED";

export type OboContract = {
  underlying: string; spot: number; atm: number; symbol: string; strike: number; side: Side;
  expiry: string; ltp: number; chgPct: number; bid: number; ask: number; volume: number;
  oi: number | null; oiChg: number | null; moneyness: "ATM" | "ITM" | "OTM";
};

export type OboHit = OboContract & {
  status: "ok"; label: string; stage: Stage; mode: "early" | "confirmed"; candleState: "15M CLOSED" | "CONFIRMED" | "LIVE DEVELOPING";
  trend1h: string; structure15: string; level: number; price: number; rsi15: number; rsi1h: number;
  rsiClass: string; volRatio: number; distPct: number; freshness: string; liquidity: string; spreadPct: number;
  score: number; breakdown: { k: string; pts: number; max: number }[]; invalidation: number; target: number | null;
  signalTime: number | null; minsSinceOpen: number | null; why: string[]; reason: string;
  candles: Candle[]; trend: { i1: number; v1: number; i2: number; v2: number } | null;
  swingHighs: number[]; swingLows: number[]; breakIdx: number | null; rsi: number[]; intrabarWarning: string | null;
  ema20: number | null; ema50: number | null; ema200: number | null;
  bb: { "5m": BbCheck | null; "15m": BbCheck | null; "1h": BbCheck | null };
};
export type OboMissing = OboContract & { status: "unavailable"; reason: string };

export type BbCheck = { upper: number; mid: number; lower: number; close: number; state: "Above upper" | "Upper challenged" | "Inside" | "Lower challenged"; ok: boolean };

/** Bollinger Band (20, 2) on the latest COMPLETED candle. "ok" = the option premium challenged the upper band (high ≥ upper). */
export function bbCheck(c: Candle[], period = 20, mult = 2): BbCheck | null {
  if (c.length < period) return null;
  const w = c.slice(-period).map(x => x.c);
  const mid = w.reduce((a, b) => a + b, 0) / period;
  const sd = Math.sqrt(w.reduce((a, b) => a + (b - mid) ** 2, 0) / period);
  const upper = mid + mult * sd, lower = mid - mult * sd, last = c[c.length - 1]!;
  const state = last.c > upper ? "Above upper" : last.h >= upper ? "Upper challenged" : last.l <= lower ? "Lower challenged" : "Inside";
  return { upper: r2(upper), mid: r2(mid), lower: r2(lower), close: r2(last.c), state, ok: state === "Above upper" || state === "Upper challenged" };
}

const lastNum = (a: number[]) => { const v = a[a.length - 1]; return v === undefined || Number.isNaN(v) ? null : r2(v); };

const r2 = (n: number) => Math.round(n * 100) / 100;
const IST = 5.5 * 3600_000;
const istMins = (t: number) => { const d = new Date(t + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const istDay = (t: number) => new Date(t + IST).toISOString().slice(0, 10);

/** Group 15m bars into 1H bars anchored at 09:15 IST. */
export function to1h(c: Candle[]): Candle[] {
  const out: Candle[] = [];
  let key = "";
  for (const b of c) {
    const k = `${istDay(b.t)}-${Math.floor((istMins(b.t) - 555) / 60)}`;
    if (k !== key) { out.push({ ...b }); key = k; continue; }
    const l = out[out.length - 1]!;
    l.h = Math.max(l.h, b.h); l.l = Math.min(l.l, b.l); l.c = b.c; l.v += b.v;
  }
  return out;
}

/** Swing indices confirmed only with `p` bars to the right (no look-ahead beyond `upto`). */
function swings(c: Candle[], p: number, upto: number) {
  const hi: number[] = [], lo: number[] = [];
  for (let i = p; i <= upto - p; i++) {
    let h = true, l = true;
    for (let j = i - p; j <= i + p; j++) {
      if (j === i) continue;
      if (c[j]!.h >= c[i]!.h) h = false;
      if (c[j]!.l <= c[i]!.l) l = false;
    }
    if (h) hi.push(i);
    if (l) lo.push(i);
  }
  return { hi, lo };
}

/** Resistance as known at bar `i` using only bars < i. */
function resistanceAt(c: Candle[], i: number, p: number) {
  const { hi } = swings(c, p, i - 1);
  const recent = hi.slice(-3);
  if (recent.length >= 2) {
    const a = recent[recent.length - 2]!, b = recent[recent.length - 1]!;
    if (c[b]!.h < c[a]!.h) {
      const slope = (c[b]!.h - c[a]!.h) / (b - a);
      return { level: c[b]!.h + slope * (i - b), kind: "descending trendline", trend: { i1: a, v1: c[a]!.h, i2: b, v2: c[b]!.h } };
    }
    return { level: c[b]!.h, kind: "previous swing-high resistance", trend: null };
  }
  if (recent.length === 1) return { level: c[recent[0]!]!.h, kind: "previous swing-high resistance", trend: null };
  const w = c.slice(Math.max(0, i - 20), i);
  return w.length ? { level: Math.max(...w.map(x => x.h)), kind: "range high", trend: null } : null;
}

const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

const LABELS: Record<Side, Record<Stage, string>> = {
  CE: {
    DEVELOPING: "🟢 CALL — BREAKOUT DEVELOPING", "15M BREAK": "🟢 CALL — 15M BREAKOUT", CONFIRMED: "🟢 CALL — BREAKOUT CONFIRMED",
    "RSI EARLY": "🟡 CALL — RSI EARLY MOMENTUM", WAIT: "🟡 CALL — WAIT FOR CONFIRMATION", FAILED: "🔴 CALL — FAILED BREAKOUT",
  },
  PE: {
    DEVELOPING: "🔴 PUT — BREAKDOWN DEVELOPING", "15M BREAK": "🔴 PUT — 15M BREAKDOWN", CONFIRMED: "🔴 PUT — BREAKDOWN CONFIRMED",
    "RSI EARLY": "🟡 PUT — RSI EARLY MOMENTUM", WAIT: "🟡 PUT — WAIT FOR CONFIRMATION", FAILED: "🟢 PUT — FAILED BREAKDOWN",
  },
};

export function analyzeContract(k: OboContract, all: Candle[], cfg: OboConfig, now = Date.now()): OboHit | OboMissing {
  if (all.length < 40) return { ...k, status: "unavailable", reason: "OPTION DATA UNAVAILABLE — fewer than 40 real 15M bars" };
  const lastLive = all[all.length - 1]!.t + 15 * 60_000 > now;
  const c = lastLive ? all.slice(0, -1) : all;           // completed candles only
  const live = lastLive ? all[all.length - 1]! : null;
  const n = c.length, last = c[n - 1]!;
  const closes = c.map(x => x.c);
  const rsi = rsiSeries(closes, 14);
  const h1 = to1h(c);
  const rsi1 = rsiSeries(h1.map(x => x.c), 14);
  const e1 = ema(h1.map(x => x.c), 20);
  const h1s = swings(h1, 2, h1.length - 1);
  const hl = h1s.lo.slice(-2);
  const higherLows = hl.length === 2 && h1[hl[1]!]!.l > h1[hl[0]!]!.l;
  const rsi1h = rsi1[rsi1.length - 1] ?? 50;
  const above1 = h1[h1.length - 1]!.c > (e1[e1.length - 1] ?? Infinity);
  const h1Bull = above1 && (higherLows || rsi1h >= 50);
  const h1Improving = !h1Bull && rsi1h >= 45 && (rsi1[rsi1.length - 1]! > (rsi1[rsi1.length - 3] ?? 99));
  const trend1h = h1Bull ? "Bullish (above 1H EMA20" + (higherLows ? ", higher lows)" : ")") : h1Improving ? "Improving" : "Weak / down";

  // find most recent structure break within lookback
  let breakIdx: number | null = null, lvlInfo: ReturnType<typeof resistanceAt> = null;
  for (let i = Math.max(30, n - cfg.lookback); i < n; i++) {
    const r = resistanceAt(c, i, cfg.pivot);
    if (!r) continue;
    if (c[i]!.c > r.level && c[i - 1]!.c <= r.level * 1.0001) { breakIdx = i; lvlInfo = r; }
  }
  const cur = lvlInfo ?? resistanceAt(c, n, cfg.pivot);
  if (!cur) return { ...k, status: "unavailable", reason: "No objective structure found on option chart" };
  const level = r2(breakIdx !== null ? lvlInfo!.level : cur.level);
  const vol20 = avg(c.slice(Math.max(0, n - 21), n - 1).map(x => x.v));
  const rng20 = avg(c.slice(Math.max(0, n - 21), n - 1).map(x => x.h - x.l));
  const bc = breakIdx !== null ? c[breakIdx]! : last;
  const volRatio = r2(vol20 > 0 ? bc.v / vol20 : 0);
  const bodyFrac = bc.h > bc.l ? Math.abs(bc.c - bc.o) / (bc.h - bc.l) : 0;
  const expansion = rng20 > 0 && bc.h - bc.l > 1.2 * rng20;
  const rsiNow = r2(rsi[n - 1] ?? 50);
  const rsiPrev = rsi[Math.max(0, (breakIdx ?? n - 1) - 3)] ?? 50;
  const thr = k.side === "CE" ? cfg.callRsi : cfg.putRsi;
  const rsiCross = rsiPrev < thr && rsiNow >= thr;
  const rsiClass = rsiNow >= thr ? (k.side === "CE" ? "STRONG MOMENTUM CONFIRMATION" : "STRONG BEARISH MOMENTUM (PE premium RSI > " + thr + ")")
    : rsiNow >= cfg.watchRsi ? (k.side === "CE" ? "EARLY MOMENTUM / WATCH" : "EARLY BEARISH MOMENTUM / WATCH") : (k.side === "CE" ? "WEAK MOMENTUM" : "WEAK BEARISH MOMENTUM");

  const after = breakIdx !== null ? c.slice(breakIdx + 1) : [];
  const failed = after.some(x => x.c < level);
  const confirmedNext = after.length >= 1 && after[0]!.c > level;
  const wickOnly = breakIdx !== null && bodyFrac < 0.35;
  const spreadPct = r2(k.ask > 0 && k.bid > 0 ? ((k.ask - k.bid) / ((k.ask + k.bid) / 2)) * 100 : 99);
  const liquid = k.volume >= cfg.minVolume && spreadPct <= cfg.maxSpreadPct;
  const liquidity = liquid ? "Liquid" : k.volume < cfg.minVolume ? "Low volume" : "Wide spread";
  const distPct = r2(((last.c - level) / level) * 100);
  const freshness = distPct <= cfg.freshMax ? "FRESH" : distPct <= cfg.extendedMax ? "EXTENDED / WATCH" : "LATE ENTRY RISK";
  const rsiUp = rsiNow > (rsi[n - 4] ?? rsiNow);
  const nearLevel = distPct < 0 && distPct >= -3;

  let stage: Stage;
  if (breakIdx !== null && (failed || wickOnly)) stage = "FAILED";
  else if (breakIdx !== null) {
    const aligned = rsiNow >= thr && volRatio >= cfg.minVolRatio && (h1Bull || h1Improving);
    if (cfg.mode === "confirmed" && !confirmedNext) stage = "WAIT";
    else if (aligned && (cfg.mode === "early" || confirmedNext)) stage = "CONFIRMED";
    else if (rsiNow >= cfg.watchRsi && rsiNow < thr) stage = "RSI EARLY";
    else stage = "15M BREAK";
  } else if (nearLevel && rsiUp) stage = "DEVELOPING";
  else return { ...k, status: "unavailable", reason: "No breakout structure active" };

  // scoring
  const bd = [
    { k: "1H structure", pts: h1Bull ? 20 : h1Improving ? 10 : 0, max: 20 },
    { k: "15M breakout", pts: breakIdx === null ? (nearLevel ? 8 : 0) : stage === "FAILED" ? 0 : (confirmedNext ? 25 : 18) - (expansion ? 0 : 4), max: 25 },
    { k: "RSI confirmation", pts: rsiNow >= thr ? (rsiCross ? 15 : 12) : rsiNow >= cfg.watchRsi ? 6 : 0, max: 15 },
    { k: "Volume expansion", pts: volRatio >= 2 ? 15 : volRatio >= cfg.minVolRatio ? 10 : volRatio >= 1 ? 4 : 0, max: 15 },
    { k: "Swing confirmation", pts: cur.kind !== "range high" ? 10 : 5, max: 10 },
    { k: "Liquidity", pts: liquid ? 10 : k.volume >= cfg.minVolume / 2 ? 4 : 0, max: 10 },
    { k: "Freshness", pts: breakIdx === null ? 3 : freshness === "FRESH" ? 5 : freshness === "EXTENDED / WATCH" ? 2 : 0, max: 5 },
  ].map(x => ({ ...x, pts: Math.max(0, x.pts) }));
  let score = bd.reduce((s, x) => s + x.pts, 0);
  if (!liquid) score = Math.min(score, 55);

  const { hi, lo } = swings(c, cfg.pivot, n - 1);
  const lowsBelow = lo.map(i => c[i]!.l).filter(v => v < level);
  const invalidation = r2(breakIdx !== null ? Math.min(bc.l, level * 0.97) : lowsBelow.length ? lowsBelow[lowsBelow.length - 1]! : last.l);
  const highsAbove = hi.map(i => c[i]!.h).filter(v => v > last.c).sort((a, b) => a - b);
  const target = highsAbove.length ? r2(highsAbove[0]!) : breakIdx !== null ? r2(level + 2 * (level - invalidation)) : null;
  const signalTime = breakIdx !== null ? bc.t : null;
  const mso = signalTime ? istMins(signalTime) - 555 : null;
  const u = k.side === "PE" ? " (PE premium rising = underlying breaking down)" : "";
  const why = [
    `${h1Bull ? "✓" : "✗"} 1H option structure: ${trend1h}, 1H RSI ${r2(rsi1h)}`,
    `✓ ${cur.kind} identified at ₹${level}`,
    breakIdx !== null ? `${stage === "FAILED" ? "✗" : "✓"} Structure broken at ₹${level}${u}` : `… Price ${Math.abs(distPct)}% below ₹${level}`,
    breakIdx !== null ? `${bodyFrac >= 0.35 ? "✓" : "✗"} 15M candle closed at ₹${r2(bc.c)} (body ${Math.round(bodyFrac * 100)}% of range)` : `${rsiUp ? "✓" : "✗"} RSI improving`,
    `${rsiNow >= thr ? "✓" : "✗"} 15M RSI ${rsiNow}${rsiCross ? ` crossed ${thr}` : ""} — ${rsiClass}`,
    `${volRatio >= cfg.minVolRatio ? "✓" : "✗"} Volume = ${volRatio}× 20-bar average`,
    `${expansion ? "✓" : "✗"} Range expansion vs 20-bar average`,
    breakIdx !== null ? `${failed ? "✗ Closed back inside structure" : confirmedNext ? "✓ Next candle held above level" : "… Awaiting confirmation candle"}` : "",
    `${freshness === "FRESH" ? "✓" : "!"} Breakout distance ${distPct}% — ${freshness}`,
    `${liquid ? "✓" : "✗"} Liquidity: vol ${k.volume.toLocaleString("en-IN")}, spread ${spreadPct}%`,
    `✓ Invalidation below ₹${invalidation}`,
  ].filter(Boolean);
  const intrabarWarning = live && live.c > level && stage !== "CONFIRMED" ? `INTRABAR EARLY WARNING: live bar trading ₹${r2(live.c)} above ₹${level} (not closed)` : null;
  return {
    ...k, status: "ok", label: LABELS[k.side][stage], stage, mode: cfg.mode,
    candleState: stage === "CONFIRMED" ? "CONFIRMED" : breakIdx !== null ? "15M CLOSED" : "LIVE DEVELOPING",
    trend1h, structure15: `${cur.kind}${breakIdx !== null ? " broken" : " being tested"}`, level, price: r2(last.c),
    rsi15: rsiNow, rsi1h: r2(rsi1h), rsiClass, volRatio, distPct, freshness, liquidity, spreadPct, score, breakdown: bd,
    invalidation, target, signalTime, minsSinceOpen: mso, why, reason: why.slice(1, 4).join(" · "),
    candles: c.slice(-80), trend: cur.trend ? { ...cur.trend, i1: cur.trend.i1 - (n - Math.min(80, n)), i2: cur.trend.i2 - (n - Math.min(80, n)) } : null,
    swingHighs: hi.map(i => i - (n - Math.min(80, n))).filter(i => i >= 0), swingLows: lo.map(i => i - (n - Math.min(80, n))).filter(i => i >= 0),
    breakIdx: breakIdx !== null ? breakIdx - (n - Math.min(80, n)) : null, rsi: rsi.slice(-80), intrabarWarning,
    ema20: lastNum(ema(closes, 20)), ema50: lastNum(ema(closes, 50)), ema200: lastNum(ema(closes, 200)),
    bb: { "5m": null, "15m": bbCheck(c), "1h": bbCheck(h1.slice(0, -1).length >= 20 && lastLive ? h1 : h1) },
  };
}
