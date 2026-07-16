export type Signal = "buy" | "sell" | "neutral" | "watch" | "healthy";

export type SMMItem = {
  id: string;
  section: string;
  label: string;
  detail?: string;
  signal: Signal;
  weight?: number;
};

export const SMM_ITEMS: SMMItem[] = [
  // Step 1 - Tide
  { id: "tide_up", section: "Tide (Higher TF) — MACD Monthly/Weekly", label: "Slope up OR flat after down / MACD uptick", detail: "Trend is Up", signal: "buy", weight: 2 },
  { id: "tide_down", section: "Tide (Higher TF) — MACD Monthly/Weekly", label: "Slope down OR flat after up / MACD downtick", detail: "Trend is Down", signal: "sell", weight: 2 },
  // Step 2 - Wave
  { id: "wave_buy", section: "Wave (Current TF) — Stochastic Weekly/Daily", label: "Tide = Buy AND Stochastic Positive Crossover", signal: "buy", weight: 2 },
  { id: "wave_sell", section: "Wave (Current TF) — Stochastic Weekly/Daily", label: "Tide = Sell AND Stochastic Negative Crossover", signal: "sell", weight: 2 },
  // Candlesticks - Bearish
  { id: "cs_red", section: "Candlestick — Bearish", label: "Bearish Red Candle", signal: "sell" },
  { id: "cs_piercing_bear", section: "Candlestick — Bearish", label: "Bearish Piercing or Engulf", signal: "sell" },
  { id: "cs_inv_hammer", section: "Candlestick — Bearish", label: "Inverted Hammer (strong if at Top)", signal: "sell" },
  { id: "cs_evening", section: "Candlestick — Bearish", label: "Evening Star", signal: "sell" },
  { id: "cs_hanging", section: "Candlestick — Bearish", label: "Hanging Man", signal: "sell" },
  // Candlesticks - Bullish
  { id: "cs_white", section: "Candlestick — Bullish", label: "Bullish White Candle", signal: "buy" },
  { id: "cs_piercing_bull", section: "Candlestick — Bullish", label: "Bullish Piercing or Engulf", signal: "buy" },
  { id: "cs_hammer", section: "Candlestick — Bullish", label: "Hammer (strong if at Bottom)", signal: "buy" },
  { id: "cs_morning", section: "Candlestick — Bullish", label: "Morning Star", signal: "buy" },
  // Volume
  { id: "vol_green", section: "Volume on Significant Candle", label: "Green candle with heavy volume (>50% above avg)", signal: "buy" },
  { id: "vol_red", section: "Volume on Significant Candle", label: "Red/Black candle with heavy volume", signal: "sell" },
  // EMA (5,13,26,50,100,200)
  { id: "ema_5_13", section: "EMA Crossovers (5/13/26/50/100/200)", label: "5 EMA positive crossover with 13/26 EMA (last 3 candles)", signal: "buy" },
  { id: "ema_5_13_neg", section: "EMA Crossovers (5/13/26/50/100/200)", label: "5 EMA negative crossover with 13/26 EMA (last 3 candles)", signal: "sell" },
  { id: "ema_above_50", section: "EMA Crossovers (5/13/26/50/100/200)", label: "Price above 50 EMA (short-term bullish structure)", signal: "buy" },
  { id: "ema_below_50", section: "EMA Crossovers (5/13/26/50/100/200)", label: "Price below 50 EMA (short-term bearish structure)", signal: "sell" },
  { id: "ema_above_200", section: "EMA Crossovers (5/13/26/50/100/200)", label: "Price above 100/200 EMA (long-term bull regime)", signal: "buy", weight: 2 },
  { id: "ema_below_200", section: "EMA Crossovers (5/13/26/50/100/200)", label: "Price below 100/200 EMA (long-term bear regime)", signal: "sell", weight: 2 },
  // RSI
  { id: "rsi_above_60", section: "RSI (14)", label: "RSI above 60 — bullish momentum zone", signal: "buy" },
  { id: "rsi_below_40", section: "RSI (14)", label: "RSI below 40 — bearish momentum zone", signal: "sell" },
  { id: "rsi_bull_div", section: "RSI (14)", label: "Bullish divergence (price lower low, RSI higher low)", signal: "buy", weight: 2 },
  { id: "rsi_bear_div", section: "RSI (14)", label: "Bearish divergence (price higher high, RSI lower high)", signal: "sell", weight: 2 },
  // Chart Patterns Bullish
  { id: "cp_ihs", section: "Chart Patterns — Bullish", label: "Inverted Head & Shoulders", signal: "buy" },
  { id: "cp_dbot", section: "Chart Patterns — Bullish", label: "Double Bottom", signal: "buy" },
  { id: "cp_rbot", section: "Chart Patterns — Bullish", label: "Rounding Bottom", signal: "buy" },
  { id: "cp_flag", section: "Chart Patterns — Bullish", label: "Breakout of Flag", signal: "buy" },
  { id: "cp_falsebd", section: "Chart Patterns — Bullish", label: "False Breakdown", signal: "buy" },
  // Chart Patterns Bearish
  { id: "cp_hs", section: "Chart Patterns — Bearish", label: "Head & Shoulders", signal: "sell" },
  { id: "cp_dtop", section: "Chart Patterns — Bearish", label: "Double Top", signal: "sell" },
  { id: "cp_rtop", section: "Chart Patterns — Bearish", label: "Rounding Top", signal: "sell" },
  { id: "cp_flagbd", section: "Chart Patterns — Bearish", label: "Breakdown of a Flag", signal: "sell" },
  { id: "cp_falsebo", section: "Chart Patterns — Bearish", label: "False Breakout", signal: "sell" },
  // Fib
  { id: "fib_healthy", section: "Fib Retracement (continuation only)", label: "Up to 50% retracement", signal: "healthy" },
  { id: "fib_watch", section: "Fib Retracement (continuation only)", label: "61.8% or more retracement", signal: "watch" },
  // Divergence Stoch/RSI
  { id: "div_with", section: "Divergence (Stochastic and/or RSI)", label: "In direction of trade (bullish div for long, bearish for short)", signal: "buy", weight: 2 },
  { id: "div_against", section: "Divergence (Stochastic and/or RSI)", label: "Opposite direction of trade", signal: "watch" },
];

export type PapaSetup = {
  id: number;
  name: string;
  bias: "bull" | "bear" | "neutral";
  observation: string;
  trigger: string;
  supportive: string;
  stopLoss: string;
  target: string;
};

export const PAPA_SETUPS: PapaSetup[] = [
  { id: 1, name: "Double Top", bias: "bear", observation: "Neutral/Bearish candle patterns at previous Resistance levels", trigger: "Weapon of Bulls (previous high) is taken out", supportive: "Bearish divergences on Oscillators, Bapu ki Tapli, ADX at unsustainable levels, High Volume", stopLoss: "High of Weapon", target: "Same as Double Bottom rules (mirror)" },
  { id: 2, name: "Double Bottom", bias: "bull", observation: "Neutral/Bullish candle patterns at previous Support levels", trigger: "Weapon of Bears (previous low) is taken out", supportive: "Bullish divergences, Bhagwan ka Prasad, ADX at unsustainable levels, High Volume", stopLoss: "Low of Weapon", target: "Same as Double Top rules (mirror)" },
  { id: 3, name: "Three White Soldiers", bias: "bull", observation: "Three white soldiers, price dips in range of 2nd soldier's high/low", trigger: "Buying signals / Bullish candles", supportive: "—", stopLoss: "Low of 1st candle", target: "As per Major Resistance or Chart Pattern" },
  { id: 4, name: "Three Black Crows", bias: "bear", observation: "Three black crows, price dips in range of 2nd crow's high/low", trigger: "Selling signals / Bearish candles", supportive: "—", stopLoss: "High of 1st candle", target: "As per Major Support or Chart Pattern" },
  { id: 5, name: "Bulls Counter Attack", bias: "bull", observation: "Price opens below major Support levels", trigger: "Price enters again above the breakdown level", supportive: "Lower BB Challenge Failed, High Volume", stopLoss: "Low of counter attack candle", target: "As per Major Resistance or Chart Pattern" },
  { id: 6, name: "Bears Counter Attack", bias: "bear", observation: "Price opens above major Resistance levels", trigger: "Price enters again below the breakout level", supportive: "Upper BB Challenge Failed, High Volume", stopLoss: "High of counter attack candle", target: "As per Major Support or Chart Pattern" },
  { id: 7, name: "Sandwich Pattern", bias: "neutral", observation: "Alternate Green/Red candles in ranging price levels", trigger: "Sandwich Breakout candle closes above previous or Breakdown candle closes below previous", supportive: "—", stopLoss: "Low of Sandwich Breakout candle or High of Breakdown candle", target: "As per Major Support/Resistance" },
  { id: 8, name: "Rounding Bottom", bias: "bull", observation: "Multiple big red candles with no strong follow-up, forming neutral patterns", trigger: "Strong Breakout candle closing above sideways range", supportive: "—", stopLoss: "Low of candles in range at Bottom", target: "As per Major Resistance or Chart Pattern" },
  { id: 9, name: "Rounding Top", bias: "bear", observation: "Multiple big green candles with no strong follow-up, forming neutral patterns", trigger: "Strong Breakdown candle closing below sideways range", supportive: "—", stopLoss: "High of candles in range at Top", target: "As per Major Support or Chart Pattern" },
  { id: 10, name: "Genuine Breakout", bias: "bull", observation: "Shakeout at Major Resistance before actual Breakout candle", trigger: "Follow-up candle closes above the Breakout level", supportive: "—", stopLoss: "Low of the Breakout candle", target: "As per Major Resistance or Chart Pattern" },
  { id: 11, name: "Genuine Breakdown", bias: "bear", observation: "Shakeout at Major Support before actual Breakdown candle", trigger: "Follow-up candle closes below the Breakdown level", supportive: "Ungali Setup", stopLoss: "High of the Breakdown candle", target: "As per Major Support or Chart Pattern" },
  { id: 12, name: "Fake Breakout", bias: "bear", observation: "Generally no shakeout before Breakout; price re-enters below Breakout level with Bearish candles", trigger: "Follow-up candle closes below Breakout level", supportive: "Bearish divergences, Bapu ki Tapli, ADX unsustainable, High Volume", stopLoss: "High of Breakout candle", target: "As per Major Support or Chart Pattern" },
  { id: 13, name: "Fake Breakdown", bias: "bull", observation: "Generally no shakeout before Breakdown; price re-enters above Breakdown level with Bullish candles", trigger: "Follow-up candle closes above Breakdown level", supportive: "Bullish divergences, Bhagwan ka Prasad, ADX unsustainable, High Volume", stopLoss: "Low of Breakdown candle", target: "As per Major Resistance or Chart Pattern" },
  { id: 14, name: "Gap Up", bias: "bull", observation: "Price opens directly above Major Resistance and sustains the gap", trigger: "Enter if strong follow-up to opening action after 30–60 min of market open", supportive: "Ungali Setup", stopLoss: "Low of Breakout candle or below Gap-up level", target: "As per Major Resistance or Chart Pattern" },
  { id: 15, name: "Gap Down", bias: "bear", observation: "Price opens directly below Major Support and sustains the gap", trigger: "Enter if strong follow-up to opening action", supportive: "Ungali Setup", stopLoss: "High of Breakdown candle or above Gap-down level", target: "As per Major Support or Chart Pattern" },
];
