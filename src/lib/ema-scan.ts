// EMA Confluence engine: 5/13/26 momentum + 20/50/200 structure + RSI/MACD divergence. Completed candles only.
import { ema, rsiSeries, macd, type Candle } from "./indicators";

export type EmaSignal = {
  symbol: string; timeframe: string; direction: "LONG" | "SHORT"; setup: string;
  verdict: "STRONG" | "GOOD" | "WATCH"; score: number;
  price: number; entry: number; stop: number; t1: number; t2: number; rr: number;
  rsi: number; volRatio: number; htfAligned: boolean;
  e5: number; e13: number; e26: number; e20: number; e50: number; e200: number;
  checks: { label: string; ok: boolean }[]; reasons: string[]; asOf: number;
  ltp?: number | null; ltpChg?: number | null;
  mtf?: { category: string; htfTest: string; ltfTest: string; ltfMomentum: boolean } | null;
};

const r2 = (x: number) => +x.toFixed(2);

function atr(c: Candle[], p = 14) {
  let s = 0; const n = c.length;
  for (let i = n - p; i < n; i++) { const a = c[i]!, b = c[i - 1]!; s += Math.max(a.h - a.l, Math.abs(a.h - b.c), Math.abs(a.l - b.c)); }
  return s / p;
}

/** Divergence over last 30 bars using two halves (swing-low/high comparison). */
function divergence(price: number[], osc: number[], bull: boolean) {
  const p = price.slice(-30), o = osc.slice(-30), h = 15;
  if (bull) {
    const i1 = p.slice(0, h).indexOf(Math.min(...p.slice(0, h))), i2 = h + p.slice(h).indexOf(Math.min(...p.slice(h)));
    return p[i2]! < p[i1]! && o[i2]! > o[i1]!;
  }
  const i1 = p.slice(0, h).indexOf(Math.max(...p.slice(0, h))), i2 = h + p.slice(h).indexOf(Math.max(...p.slice(h)));
  return p[i2]! > p[i1]! && o[i2]! < o[i1]!;
}

function trendOf(c: Candle[]) {
  const cl = c.map(x => x.c), n = cl.length - 1;
  if (n < 60) return 0;
  const a = ema(cl, 20)[n]!, b = ema(cl, 50)[n]!;
  return cl[n]! > a && a > b ? 1 : cl[n]! < a && a < b ? -1 : 0;
}

export function analyzeEma(symbol: string, tfLabel: string, c: Candle[], htf: Candle[], minScore = 50): EmaSignal[] {
  if (c.length < 210) return [];
  const cl = c.map(x => x.c), n = cl.length - 1, last = c[n]!;
  const E = (p: number) => ema(cl, p);
  const s5 = E(5), s13 = E(13), s26 = E(26), s20 = E(20), s50 = E(50), s200 = E(200);
  const rsi = rsiSeries(cl), m = macd(cl), A = atr(c);
  const vols = c.slice(-21, -1).map(x => x.v), avgV = vols.reduce((a, b) => a + b, 0) / (vols.length || 1);
  const volRatio = avgV ? last.v / avgV : 0;
  const htfTrend = trendOf(htf);
  const out: EmaSignal[] = [];

  for (const bull of [true, false]) {
    const sg = bull ? 1 : -1, gt = (a: number, b: number) => (bull ? a > b : a < b);
    const structure = gt(cl[n]!, s200[n]!) && gt(s20[n]!, s50[n]!) && gt(s50[n]!, s200[n]!);
    const aboveStruct = gt(cl[n]!, s50[n]!) && gt(cl[n]!, s200[n]!);
    const momentum = gt(s5[n]!, s13[n]!) && gt(s13[n]!, s26[n]!);
    let cross = false;
    for (let i = n - 2; i <= n; i++) if (!gt(s5[i - 1]!, s13[i - 1]!) && gt(s5[i]!, s13[i]!)) cross = true;
    // Retest: a candle in last 5 touched EMA20/50 and latest closed back on the right side
    let retest = false, retestEma = "";
    for (let i = n - 4; i <= n; i++) {
      for (const [nm, s] of [["20 EMA", s20], ["50 EMA", s50]] as const) {
        const touched = bull ? c[i]!.l <= s[i]! * 1.003 : c[i]!.h >= s[i]! * 0.997;
        if (touched && gt(cl[n]!, s[n]!)) { retest = true; retestEma = nm; }
      }
    }
    const rsiOk = bull ? rsi[n]! >= 50 && rsi[n]! <= 72 : rsi[n]! <= 50 && rsi[n]! >= 28;
    const macdOk = gt(m.hist[n]!, 0) || gt(m.hist[n]!, m.hist[n - 1]!);
    const rsiDiv = divergence(cl, rsi, bull), macdDiv = divergence(cl, m.hist, bull);
    const candleOk = bull ? last.c > last.o : last.c < last.o;
    const volOk = volRatio >= 1.2;
    const htfOk = htfTrend === sg;

    const checks = [
      { label: "20 > 50 > 200 structure", ok: structure, w: 20 },
      { label: "5 > 13 > 26 momentum", ok: momentum, w: 15 },
      { label: "Fresh 5/13 crossover (3 bars)", ok: cross, w: 10 },
      { label: `Retest of ${retestEma || "20/50 EMA"}`, ok: retest, w: 15 },
      { label: "RSI in momentum zone", ok: rsiOk, w: 8 },
      { label: "MACD histogram supportive", ok: macdOk, w: 7 },
      { label: "RSI divergence", ok: rsiDiv, w: 5 },
      { label: "MACD divergence", ok: macdDiv, w: 5 },
      { label: "Confirming candle", ok: candleOk, w: 5 },
      { label: "Volume ≥ 1.2× avg", ok: volOk, w: 5 },
      { label: "Higher timeframe aligned", ok: htfOk, w: 5 },
    ];
    if (!aboveStruct && !rsiDiv && !macdDiv) continue; // wrong side of structure and no reversal evidence
    const score = checks.reduce((s, x) => s + (x.ok ? x.w : 0), 0);
    if (score < minScore) continue;

    const setup = retest && structure ? "EMA Breakout + Retest" : cross && structure ? "Fresh Crossover in Trend"
      : structure && momentum ? "Trend Continuation" : rsiDiv || macdDiv ? "Divergence Reversal" : "EMA Momentum";
    const swing = bull ? Math.min(...c.slice(-10).map(x => x.l)) : Math.max(...c.slice(-10).map(x => x.h));
    const anchor = retest ? (retestEma === "50 EMA" ? s50[n]! : s20[n]!) : s26[n]!;
    let stop = bull ? Math.min(swing, anchor - 0.5 * A) : Math.max(swing, anchor + 0.5 * A);
    if (Math.abs(last.c - stop) < 0.5 * A) stop = last.c - sg * A;
    const risk = Math.abs(last.c - stop);
    const entry = last.c, t1 = entry + sg * 2 * risk, t2 = entry + sg * 3 * risk;
    const reasons = checks.filter(x => x.ok).map(x => x.label);
    out.push({
      symbol, timeframe: tfLabel, direction: bull ? "LONG" : "SHORT", setup,
      verdict: score >= 75 ? "STRONG" : score >= 60 ? "GOOD" : "WATCH", score,
      price: r2(last.c), entry: r2(entry), stop: r2(stop), t1: r2(t1), t2: r2(t2), rr: 2,
      rsi: +rsi[n]!.toFixed(1), volRatio: +volRatio.toFixed(2), htfAligned: htfOk,
      e5: r2(s5[n]!), e13: r2(s13[n]!), e26: r2(s26[n]!), e20: r2(s20[n]!), e50: r2(s50[n]!), e200: r2(s200[n]!),
      checks: checks.map(({ label, ok }) => ({ label, ok })), reasons, asOf: last.t,
    });
  }
  return out;
}

export type EmaMtf = { category: string; htfTest: string; ltfTest: string; ltfMomentum: boolean };

/** Weekly positional sub-category: weekly 50/200 EMA test (testing/completed) + daily 20 EMA test or daily 5/13/26 confluence. */
export function weeklyCombo(sig: EmaSignal, weekly: Candle[], daily: Candle[]): EmaMtf | null {
  const bull = sig.direction === "LONG", gt = (a: number, b: number) => (bull ? a > b : a < b);
  const test = (c: Candle[], p: number, look: number) => {
    const cl = c.map(x => x.c), s = ema(cl, p), n = cl.length - 1;
    if (n < p + 5) return "";
    let touched = false;
    for (let i = n - look + 1; i <= n; i++) if (bull ? c[i]!.l <= s[i]! * 1.01 : c[i]!.h >= s[i]! * 0.99) touched = true;
    if (!touched) return "";
    const dist = Math.abs(cl[n]! - s[n]!) / s[n]!;
    if (!gt(cl[n]!, s[n]!)) return dist < 0.01 ? "testing" : "";
    return dist <= 0.015 ? "testing" : "completed";
  };
  let htfTest = "";
  for (const p of [200, 50]) { const r = test(weekly, p, 3); if (r) { htfTest = `Weekly ${p} EMA ${r}`; break; } }
  if (!htfTest) return null;
  const d20 = test(daily, 20, 5);
  const dl = daily.map(x => x.c), n = dl.length - 1;
  const a = ema(dl, 5)[n]!, b = ema(dl, 13)[n]!, c = ema(dl, 26)[n]!;
  const ltfMomentum = gt(a, b) && gt(b, c);
  if (!d20 && !ltfMomentum) return null;
  const ltfTest = d20 ? `Daily 20 EMA ${d20}` : "";
  const category = d20 && ltfMomentum ? "Weekly EMA test + Daily 20 EMA + 5/13/26" : d20 ? "Weekly EMA test + Daily 20 EMA" : "Weekly EMA test + Daily 5/13/26";
  return { category, htfTest, ltfTest, ltfMomentum };
}
