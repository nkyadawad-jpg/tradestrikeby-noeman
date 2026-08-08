// Pure TA math + SMM signal detection. Client-safe, no browser or node APIs.

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

export type Analysis = {
  symbol: string;
  name: string;
  currency: string;
  price: number;
  prevClose: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  weekHigh52: number;
  weekLow52: number;
  asOf: number;
  timeframe: string;
  tideTf: string;
  waveTf: string;
  ema: Record<string, number>;
  rsi: number;
  stoch: { k: number; d: number };
  macd: { line: number; signal: number; hist: number; prevHist: number };
  volume: number;
  avgVolume: number;
  volRatio: number;
  atr: number;
  support: number;
  resistance: number;
  fibRetracement: number;
  candlePattern: string;
  autoChecks: Record<string, boolean>;
  suggested: { entry: number; stop: number; target: number; rr: number; side: "long" | "short" };
  reasons: string[];
};

export function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) { out.push(NaN); continue; }
    if (i === period - 1) { out.push(prev); continue; }
    prev = values[i]! * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function rsiSeries(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i]! - closes[i - 1]!;
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i]! - closes[i - 1]!;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

function sma(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function stochastic(candles: Candle[], period = 14, smoothD = 3) {
  const ks: number[] = new Array(candles.length).fill(NaN);
  for (let i = period - 1; i < candles.length; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const hh = Math.max(...slice.map(c => c.h));
    const ll = Math.min(...slice.map(c => c.l));
    ks[i] = hh === ll ? 50 : ((candles[i]!.c - ll) / (hh - ll)) * 100;
  }
  const valid = ks.map(v => (Number.isFinite(v) ? v : 0));
  const ds = sma(valid, smoothD);
  return { k: ks, d: ds };
}

export function macd(closes: number[], fast = 12, slow = 26, sig = 9) {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const line = closes.map((_, i) => (Number.isFinite(ef[i]!) && Number.isFinite(es[i]!) ? ef[i]! - es[i]! : NaN));
  const compact = line.filter(v => Number.isFinite(v)) as number[];
  const sigCompact = ema(compact, sig);
  const offset = line.length - compact.length;
  const signal = line.map((_, i) => (i >= offset ? sigCompact[i - offset]! : NaN));
  const hist = line.map((v, i) => v - signal[i]!);
  return { line, signal, hist };
}

function atr14(candles: Candle[]) {
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i]!, p = candles[i - 1]!;
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
  }
  const last = trs.slice(-14);
  return last.reduce((a, b) => a + b, 0) / (last.length || 1);
}

function detectCandle(candles: Candle[]): string {
  const n = candles.length;
  const c = candles[n - 1]!, p = candles[n - 2]!, p2 = candles[n - 3];
  const body = Math.abs(c.c - c.o);
  const range = c.h - c.l || 1e-9;
  const upper = c.h - Math.max(c.c, c.o);
  const lower = Math.min(c.c, c.o) - c.l;
  const bull = c.c > c.o;
  const pBull = p.c > p.o;

  if (body / range < 0.1) return "Doji — indecision";
  if (lower > body * 2 && upper < body) return bull ? "Hammer" : "Hanging Man";
  if (upper > body * 2 && lower < body) return "Inverted Hammer / Shooting Star";
  if (bull && !pBull && c.c > p.o && c.o < p.c) return "Bullish Engulfing";
  if (!bull && pBull && c.c < p.o && c.o > p.c) return "Bearish Engulfing";
  if (p2) {
    const p2Bear = p2.c < p2.o, p2Bull = p2.c > p2.o;
    const pSmall = Math.abs(p.c - p.o) / (p.h - p.l || 1) < 0.35;
    if (p2Bear && pSmall && bull && c.c > p2.c - Math.abs(p2.c - p2.o) / 2) return "Morning Star";
    if (p2Bull && pSmall && !bull && c.c < p2.c - Math.abs(p2.c - p2.o) / 2) return "Evening Star";
    const three = candles.slice(-3);
    if (three.every(x => x.c > x.o)) return "Three White Soldiers";
    if (three.every(x => x.c < x.o)) return "Three Black Crows";
  }
  if (body / range > 0.6) return bull ? "Strong Bullish Candle" : "Strong Bearish Candle";
  return bull ? "Bullish Candle" : "Bearish Candle";
}

function pivot(values: number[], mode: "high" | "low") {
  return mode === "high" ? Math.max(...values) : Math.min(...values);
}

export type Timeframe = "daily" | "weekly" | "monthly";

function bucketKey(t: number, tf: Timeframe): string {
  const d = new Date(t);
  if (tf === "monthly") return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
  // ISO-ish week bucket
  const day = d.getUTCDay();
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - ((day + 6) % 7));
  return `${monday.getUTCFullYear()}-${monday.getUTCMonth()}-${monday.getUTCDate()}`;
}

/** Aggregate candles into weekly or monthly buckets. Daily returns the input. */
export function resample(candles: Candle[], tf: Timeframe): Candle[] {
  if (tf === "daily") return candles;
  const out: Candle[] = [];
  let key = "";
  for (const c of candles) {
    const k = bucketKey(c.t, tf);
    const cur = out[out.length - 1];
    if (k !== key || !cur) {
      out.push({ ...c });
      key = k;
    } else {
      cur.h = Math.max(cur.h, c.h);
      cur.l = Math.min(cur.l, c.l);
      cur.c = c.c;
      cur.v += c.v;
    }
  }
  return out;
}

export function analyze(
  symbol: string,
  name: string,
  currency: string,
  meta: { price: number; prevClose: number; dayHigh: number; dayLow: number; weekHigh52: number; weekLow52: number; volume: number; asOf: number },
  candles: Candle[],
  mode: "positional" | "intraday",
  tf: { macd: Timeframe; osc: Timeframe } = { macd: "daily", osc: "daily" },
): Analysis {
  const closes = candles.map(c => c.c);
  const n = closes.length;
  const last = closes[n - 1]!;
  const emaPeriods = [5, 13, 26, 50, 100, 200];
  const emaMap: Record<string, number> = {};
  const emaSeries: Record<number, number[]> = {};
  for (const p of emaPeriods) {
    if (n > p + 1) {
      const s = ema(closes, p);
      emaSeries[p] = s;
      emaMap[String(p)] = +s[n - 1]!.toFixed(2);
    }
  }

  // MACD on its own timeframe, oscillators (Stochastic + RSI) on theirs.
  const macdCandles = resample(candles, tf.macd);
  const oscCandles = resample(candles, tf.osc);
  const macdUsable = macdCandles.length > 40 ? macdCandles : candles;
  const oscUsable = oscCandles.length > 20 ? oscCandles : candles;

  const rsiS = rsiSeries(oscUsable.map(c => c.c));
  const rsi = +(rsiS[rsiS.length - 1] ?? 50).toFixed(1);
  const st = stochastic(oscUsable);
  const mk = macd(macdUsable.map(c => c.c));
  const atr = atr14(candles);


  const vols = candles.map(c => c.v).filter(v => v > 0);
  const avgVolume = vols.slice(-20).reduce((a, b) => a + b, 0) / (vols.slice(-20).length || 1);
  const volume = candles[n - 1]!.v || meta.volume;
  const volRatio = avgVolume ? +(volume / avgVolume).toFixed(2) : 0;

  const swing = candles.slice(-60);
  const resistance = +pivot(swing.map(c => c.h), "high").toFixed(2);
  const support = +pivot(swing.map(c => c.l), "low").toFixed(2);
  const fibRetracement = resistance === support ? 0 : +(((resistance - last) / (resistance - support)) * 100).toFixed(1);

  const pattern = detectCandle(candles);
  const reasons: string[] = [];
  const A: Record<string, boolean> = {};

  // Tide via MACD histogram slope, on the selected MACD timeframe
  const mn = macdUsable.length;
  const hist = mk.hist[mn - 1]!, prevHist = mk.hist[mn - 2]!;
  const tideUp = hist > prevHist;
  const tfLabel = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
  if (tideUp) { A["tide_up"] = true; reasons.push(`${tfLabel[tf.macd]} MACD histogram upticking (${hist.toFixed(2)}) → Tide Up`); }
  else { A["tide_down"] = true; reasons.push(`${tfLabel[tf.macd]} MACD histogram downticking (${hist.toFixed(2)}) → Tide Down`); }

  // Wave via stochastic crossover on the selected oscillator timeframe
  const on = oscUsable.length;
  const k = st.k[on - 1] ?? 50, d = st.d[on - 1] ?? 50;
  const kPrev = st.k[on - 2] ?? 50, dPrev = st.d[on - 2] ?? 50;

  const crossUp = kPrev <= dPrev && k > d;
  const crossDown = kPrev >= dPrev && k < d;
  if (tideUp && (crossUp || k > d)) { A["wave_buy"] = true; reasons.push(`Stochastic %K ${k.toFixed(0)} above %D ${d.toFixed(0)} with Tide Up → Wave Buy`); }
  if (!tideUp && (crossDown || k < d)) { A["wave_sell"] = true; reasons.push(`Stochastic %K ${k.toFixed(0)} below %D ${d.toFixed(0)} with Tide Down → Wave Sell`); }

  // Candles
  const bullMap: Record<string, string> = {
    "Hammer": "cs_hammer", "Bullish Engulfing": "cs_piercing_bull", "Morning Star": "cs_morning",
    "Strong Bullish Candle": "cs_white", "Bullish Candle": "cs_white", "Three White Soldiers": "cs_white",
  };
  const bearMap: Record<string, string> = {
    "Hanging Man": "cs_hanging", "Bearish Engulfing": "cs_piercing_bear", "Evening Star": "cs_evening",
    "Inverted Hammer / Shooting Star": "cs_inv_hammer", "Strong Bearish Candle": "cs_red",
    "Bearish Candle": "cs_red", "Three Black Crows": "cs_red",
  };
  if (bullMap[pattern]) { A[bullMap[pattern]!] = true; reasons.push(`${pattern} on latest candle`); }
  if (bearMap[pattern]) { A[bearMap[pattern]!] = true; reasons.push(`${pattern} on latest candle`); }

  // Volume
  const lastBull = candles[n - 1]!.c > candles[n - 1]!.o;
  if (volRatio > 1.5) {
    if (lastBull) { A["vol_green"] = true; reasons.push(`Volume ${volRatio}× 20-period average on a green candle`); }
    else { A["vol_red"] = true; reasons.push(`Volume ${volRatio}× 20-period average on a red candle`); }
  }

  // EMA structure
  const e5 = emaSeries[5], e13 = emaSeries[13];
  if (e5 && e13) {
    for (let i = n - 3; i < n; i++) {
      if (i < 1) continue;
      if (e5[i - 1]! <= e13[i - 1]! && e5[i]! > e13[i]!) { A["ema_5_13"] = true; reasons.push("5 EMA crossed above 13 EMA in last 3 candles"); }
      if (e5[i - 1]! >= e13[i - 1]! && e5[i]! < e13[i]!) { A["ema_5_13_neg"] = true; reasons.push("5 EMA crossed below 13 EMA in last 3 candles"); }
    }
  }
  if (emaMap["50"]) {
    if (last > emaMap["50"]) { A["ema_above_50"] = true; reasons.push(`Price ${last.toFixed(2)} above 50 EMA ${emaMap["50"]}`); }
    else { A["ema_below_50"] = true; reasons.push(`Price ${last.toFixed(2)} below 50 EMA ${emaMap["50"]}`); }
  }
  const longTerm = emaMap["200"] ?? emaMap["100"];
  if (longTerm) {
    if (last > longTerm) { A["ema_above_200"] = true; reasons.push(`Price above long-term EMA ${longTerm} → bull regime`); }
    else { A["ema_below_200"] = true; reasons.push(`Price below long-term EMA ${longTerm} → bear regime`); }
  }

  // RSI zones + divergence
  if (rsi > 60) { A["rsi_above_60"] = true; reasons.push(`RSI ${rsi} in bullish momentum zone`); }
  if (rsi < 40) { A["rsi_below_40"] = true; reasons.push(`RSI ${rsi} in bearish momentum zone`); }
  const win = 20;
  if (oscUsable.length > win + 15) {
    const pSlice = oscUsable.map(c => c.c).slice(-win), rSlice = rsiS.slice(-win);

    const half = Math.floor(win / 2);
    const pLow1 = Math.min(...pSlice.slice(0, half)), pLow2 = Math.min(...pSlice.slice(half));
    const rLow1 = Math.min(...rSlice.slice(0, half)), rLow2 = Math.min(...rSlice.slice(half));
    const pHigh1 = Math.max(...pSlice.slice(0, half)), pHigh2 = Math.max(...pSlice.slice(half));
    const rHigh1 = Math.max(...rSlice.slice(0, half)), rHigh2 = Math.max(...rSlice.slice(half));
    if (pLow2 < pLow1 && rLow2 > rLow1) { A["rsi_bull_div"] = true; A["div_with"] = true; reasons.push("Bullish RSI divergence: price lower low, RSI higher low"); }
    if (pHigh2 > pHigh1 && rHigh2 < rHigh1) { A["rsi_bear_div"] = true; reasons.push("Bearish RSI divergence: price higher high, RSI lower high"); }
  }

  // Fib retracement health
  if (fibRetracement >= 0 && fibRetracement <= 50) { A["fib_healthy"] = true; reasons.push(`Retracement ${fibRetracement}% from swing high — healthy`); }
  else if (fibRetracement > 61.8) { A["fib_watch"] = true; reasons.push(`Retracement ${fibRetracement}% — beyond 61.8%, caution`); }

  // Suggested trade with ATR stop and 1:3 minimum
  const bullishBias = (A["tide_up"] && A["wave_buy"]) || rsi > 60;
  const side: "long" | "short" = bullishBias ? "long" : "short";
  const stopRaw = side === "long" ? Math.min(candles[n - 1]!.l, last - 1.5 * atr) : Math.max(candles[n - 1]!.h, last + 1.5 * atr);
  const risk = Math.abs(last - stopRaw) || atr;
  const natural = side === "long" ? resistance : support;
  const minTarget = side === "long" ? last + 3 * risk : last - 3 * risk;
  const target = side === "long" ? Math.max(natural, minTarget) : Math.min(natural, minTarget);

  return {
    symbol, name, currency,
    price: +meta.price.toFixed(2),
    prevClose: +meta.prevClose.toFixed(2),
    changePct: meta.prevClose ? +(((meta.price - meta.prevClose) / meta.prevClose) * 100).toFixed(2) : 0,
    dayHigh: +meta.dayHigh.toFixed(2), dayLow: +meta.dayLow.toFixed(2),
    weekHigh52: +meta.weekHigh52.toFixed(2), weekLow52: +meta.weekLow52.toFixed(2),
    asOf: meta.asOf,
    timeframe: mode === "positional" ? "Daily candles · 2y" : "15m candles · 1mo",
    tideTf: mode === "positional" ? "Weekly/Monthly (MACD proxy on daily)" : "Daily (MACD proxy on 15m)",
    waveTf: mode === "positional" ? "Daily Stochastic" : "15m Stochastic",
    ema: emaMap,
    rsi,
    stoch: { k: +k.toFixed(1), d: +d.toFixed(1) },
    macd: { line: +(mk.line[n - 1] ?? 0).toFixed(3), signal: +(mk.signal[n - 1] ?? 0).toFixed(3), hist: +hist.toFixed(3), prevHist: +prevHist.toFixed(3) },
    volume: Math.round(volume), avgVolume: Math.round(avgVolume), volRatio,
    atr: +atr.toFixed(2),
    support, resistance, fibRetracement,
    candlePattern: pattern,
    autoChecks: A,
    suggested: {
      entry: +last.toFixed(2),
      stop: +stopRaw.toFixed(2),
      target: +target.toFixed(2),
      rr: +(Math.abs(target - last) / risk).toFixed(2),
      side,
    },
    reasons,
  };
}
