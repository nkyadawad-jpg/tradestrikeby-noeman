import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { SMM_ITEMS, PAPA_SETUPS, type PapaSetup } from "@/lib/screener-data";
import { getAnalysis, searchSymbols, type SearchHit } from "@/lib/market.functions";
import { TF_LABEL, type Analysis, type Timeframe } from "@/lib/indicators";
import { LiveAnalysis } from "@/components/LiveAnalysis";
import { OptionTradeModule } from "@/components/OptionTradeModule";
import { ChainScanner } from "@/components/ChainScanner";
import { PapaScanner } from "@/components/PapaScanner";
import { RsiScanner } from "@/components/RsiScanner";
import { OptionBreakoutScanner } from "@/components/OptionBreakoutScanner";
import { HighProbScanner } from "@/components/HighProbScanner";
import { MomentumHunter } from "@/components/MomentumHunter";
import { EmaConfluence } from "@/components/EmaConfluence";
import { IndexStrike } from "@/components/IndexStrike";
import { FnoStrike } from "@/components/FnoStrike";
import { PositionalIntelligence } from "@/components/PositionalIntelligence";
import { ExportButtons } from "@/components/ExportButtons";
import { INDEX_REFS } from "@/lib/index-data";
import { appendScanLog, clearScanLog, deleteScanLog, readScanLog, subscribeScanLog, type ScanLogEntry } from "@/lib/trade-log";
import { toast, Toaster } from "sonner";
import { TrendingUp, TrendingDown, Activity, Target, ShieldAlert, Trash2, LineChart, SlidersHorizontal, ChevronDown, ClipboardList, BookOpen, Search, Loader2, CandlestickChart, Layers, Radar } from "lucide-react";


export const Route = createFileRoute("/")({
  component: Screener,
  head: () => ({
    meta: [
      { title: "TradeStrike.Ai by Noeman — Stock & Options Screener" },
      {
        name: "description",
        content:
          "TradeStrike.Ai screens stocks for positional and intraday trades: multi-timeframe EMA/RSI/MACD signals, named candle patterns, adjustable risk:reward and AI option-chain analysis.",
      },
      { property: "og:title", content: "TradeStrike.Ai by Noeman — Stock & Options Screener" },
      {
        property: "og:description",
        content: "Daily to yearly timeframe analysis, adjustable risk:reward levels, named candlestick patterns and buy-only option ideas from your option chain screenshot.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

const TF_OPTIONS: { value: Timeframe; label: string }[] = [
  { value: "hourly", label: "1-Hourly" },
  { value: "4hourly", label: "4-Hourly" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const RR_PRESETS = [1, 2, 3];

/** Tide = Daily or 4-Hourly (MACD). Wave = 1-Hourly (Stochastic/RSI). */
const TIDE_OPTIONS: Timeframe[] = ["4hourly", "daily", "weekly", "monthly", "yearly"];
const WAVE_OPTIONS: Timeframe[] = ["hourly", "4hourly", "daily", "weekly"];


type Mode = "positional" | "intraday";

type SmmState = Record<string, boolean>;

type TradeEntry = {
  id: string;
  symbol: string;
  side: "long" | "short";
  mode: Mode;
  entry: number;
  stop: number;
  target: number;
  qty: number;
  rr: number;
  score: number;
  verdict: string;
  papa?: string;
  notes?: string;
  createdAt: number;
};

const LS_SMM = "smm_state_v1";
const LS_TRADES = "trades_v1";
const LS_TECH = "tech_scores_v1";

type TechScore = { score: number; bias: "long" | "short" | "neutral" };

/** Normalise the auto-detected Double Screen Check signals into a 0-100 technical score. */
function techScoreFrom(res: Analysis): TechScore {
  let b = 0, s = 0, total = 0;
  for (const it of SMM_ITEMS) {
    const w = it.weight ?? 1;
    if (it.signal === "buy" || it.signal === "sell") total += w;
    if (!res.autoChecks[it.id]) continue;
    if (it.signal === "buy") b += w;
    else if (it.signal === "sell") s += w;
  }
  const net = b - s;
  const span = Math.max(1, total / 2);
  const score = Math.round(Math.max(0, Math.min(100, 50 + (net / span) * 50)));
  return { score, bias: net >= 2 ? "long" : net <= -2 ? "short" : "neutral" };
}


function useLocal<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setV(JSON.parse(raw));
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
  }, [key, v]);
  return [v, setV] as const;
}

function Screener() {
  const [activeTab, setActiveTab] = useState("smm");
  const [mode, setMode] = useState<Mode>("positional");
  const [viewTf, setViewTf] = useState<Timeframe>("daily");
  const [macdTf, setMacdTf] = useState<Timeframe>("weekly");
  const [oscTf, setOscTf] = useState<Timeframe>("daily");
  const [rrTarget, setRrTarget] = useState<number>(3);
  const [tfOpen, setTfOpen] = useState(false);
  const [scanLog, setScanLog] = useState<ScanLogEntry[]>([]);
  const smmRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const [symbol, setSymbol] = useState("");
  const [smm, setSmm] = useLocal<SmmState>(LS_SMM, {});
  const [trades, setTrades] = useLocal<TradeEntry[]>(LS_TRADES, []);
  const [techScores, setTechScores] = useLocal<Record<string, TechScore>>(LS_TECH, {});


  const [entry, setEntry] = useState<number | "">("");
  const [stop, setStop] = useState<number | "">("");
  const [target, setTarget] = useState<number | "">("");
  const [qty, setQty] = useState<number | "">("");
  const [side, setSide] = useState<"long" | "short">("long");
  const [papa, setPapa] = useState<string>("");
  const [notes, setNotes] = useState<string>("");

  const runAnalysis = useServerFn(getAnalysis);
  const runSearch = useServerFn(searchSymbols);
  const [live, setLive] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);

  useEffect(() => {
    setScanLog(readScanLog());
    return subscribeScanLog(() => setScanLog(readScanLog()));
  }, []);

  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get("tab");
    if (requestedTab === "obo") setActiveTab("obo");
    if (requestedTab === "hp") setActiveTab("hp");
  }, []);

  async function fetchLive(sym = symbol) {
    const s = sym.trim();
    if (!s) { toast.error("Enter a symbol first"); return; }
    setLoading(true);
    setHits([]);
    try {
      const res = await runAnalysis({ data: { symbol: s, mode, viewTf, macdTf, oscTf, rrTarget } });
      setLive(res);
      applyChecks(res);
      const base = res.symbol.replace(/\.(NS|BO)$/i, "").toUpperCase();
      setTechScores({ ...techScores, [base]: techScoreFrom(res) });
      appendScanLog([{
        kind: "double-screen",
        symbol: res.symbol,
        label: res.name,
        setup: `${TF_LABEL[macdTf]} Tide · ${TF_LABEL[oscTf]} Wave`,
        bias: res.suggested.side === "long" ? "Long" : "Short",
        price: res.price,
        rsi: res.rsi,
        score: techScoreFrom(res).score,
        notes: res.reasons.slice(0, 4).join(" | "),
      }]);
      toast.success(`${res.symbol} loaded — ${res.reasons.length} signals detected`);

    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not fetch data");
    } finally {
      setLoading(false);
    }
  }

  async function lookup() {
    const q = symbol.trim();
    if (q.length < 2) return;
    try {
      setHits(await runSearch({ data: { q } }));
    } catch {
      setHits([]);
    }
  }

  function applyChecks(res: Analysis) {
    const known = new Set(SMM_ITEMS.map(i => i.id));
    const next: SmmState = {};
    for (const [k, v] of Object.entries(res.autoChecks)) if (v && known.has(k)) next[k] = true;
    setSmm(next);
  }

  function useSuggestedSetup(res: Analysis) {
    setSide(res.suggested.side);
    setEntry(res.suggested.entry);
    setStop(res.suggested.stop);
    setTarget(res.suggested.target);
    toast.success("Setup copied into the trade panel");
  }

  /** Recompute entry/stop/target from the live setup for a given reward:risk ratio. */
  function applyRR(ratio: number, res: Analysis | null = live) {
    setRrTarget(ratio);
    if (!res) return;
    const e = res.suggested.entry;
    const s = res.suggested.stop;
    const risk = Math.abs(e - s) || res.atr;
    const long = res.suggested.side === "long";
    const natural = long ? res.resistance : res.support;
    const ratioTarget = long ? e + ratio * risk : e - ratio * risk;
    const t = long ? Math.max(natural, ratioTarget) : Math.min(natural, ratioTarget);
    setSide(res.suggested.side);
    setEntry(+e.toFixed(2));
    setStop(+s.toFixed(2));
    setTarget(+t.toFixed(2));
  }

  useEffect(() => {
    if (live) void fetchLive(live.symbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, viewTf, macdTf, oscTf]);


  const { buyScore, sellScore, verdict, hatText } = useMemo(() => {
    let b = 0, s = 0;
    for (const it of SMM_ITEMS) {
      if (!smm[it.id]) continue;
      const w = it.weight ?? 1;
      if (it.signal === "buy") b += w;
      else if (it.signal === "sell") s += w;
    }
    const net = b - s;
    const tideBuy = smm["tide_up"] && smm["wave_buy"];
    const tideSell = smm["tide_down"] && smm["wave_sell"];
    const hat = tideBuy ? "🐂 Wear a BULL HAT" : tideSell ? "🐻 Wear a BEAR HAT" : "🎩 No Hat — wait for Step 1 & 2 alignment";
    let v = "Neutral — no edge";
    if (net >= 5 && tideBuy) v = "STRONG BUY";
    else if (net >= 3) v = "Buy bias";
    else if (net <= -5 && tideSell) v = "STRONG SELL";
    else if (net <= -3) v = "Sell bias";
    else if (Math.abs(net) <= 2) v = "Neutral — no edge";
    return { buyScore: b, sellScore: s, verdict: v, hatText: hat };
  }, [smm]);

  const rr = useMemo(() => {
    if (entry === "" || stop === "" || target === "") return 0;
    const risk = Math.abs(Number(entry) - Number(stop));
    const reward = Math.abs(Number(target) - Number(entry));
    if (risk === 0) return 0;
    return +(reward / risk).toFixed(2);
  }, [entry, stop, target]);

  const riskAmount = useMemo(() => {
    if (entry === "" || stop === "" || qty === "") return 0;
    return +(Math.abs(Number(entry) - Number(stop)) * Number(qty)).toFixed(2);
  }, [entry, stop, qty]);

  const rrOk = rr >= rrTarget;

  const sections = useMemo(() => {
    const map = new Map<string, typeof SMM_ITEMS>();
    for (const it of SMM_ITEMS) {
      const arr = map.get(it.section) ?? [];
      arr.push(it);
      map.set(it.section, arr);
    }
    return Array.from(map.entries());
  }, []);

  function resetChecklist() {
    setSmm({});
    toast.success("Checklist reset");
  }

  function saveTrade() {
    if (!symbol.trim()) { toast.error("Enter a symbol"); return; }
    if (entry === "" || stop === "" || target === "" || qty === "") {
      toast.error("Fill entry, stop, target and qty"); return;
    }
    if (!rrOk) {
      toast.warning(`R:R is ${rr} — below your 1:${rrTarget} target. Saved anyway.`);
    }
    const trade: TradeEntry = {
      id: crypto.randomUUID(),
      symbol: symbol.trim().toUpperCase(),
      side, mode,
      entry: Number(entry), stop: Number(stop), target: Number(target), qty: Number(qty),
      rr, score: buyScore - sellScore, verdict,
      papa: papa || undefined,
      notes: notes || undefined,
      createdAt: Date.now(),
    };
    setTrades([trade, ...trades]);
    toast.success(`Trade logged: ${trade.symbol}`);
  }

  function deleteTrade(id: string) {
    setTrades(trades.filter(t => t.id !== id));
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Toaster theme="dark" position="top-right" richColors />
      <header className="sticky top-0 z-20 border-b border-border bg-panel/95 backdrop-blur">
        <div className="mx-auto max-w-screen-2xl space-y-2.5 px-3 py-3 sm:px-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-gold">
                <LineChart className="h-5 w-5 text-primary-foreground" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold tracking-tight sm:text-lg">TradeStrike.Ai</h1>
                <p className="truncate text-[11px] text-muted-foreground sm:text-xs">by Noeman</p>
              </div>

            </div>
            <Select value={mode} onValueChange={(v) => setMode(v as Mode)}>
              <SelectTrigger className="w-32 sm:w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="positional">Positional</SelectItem>
                <SelectItem value="intraday">Intraday</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1 min-w-0">
              <Input
                value={symbol}
                onChange={e => { setSymbol(e.target.value.toUpperCase()); setHits([]); }}
                onKeyDown={e => { if (e.key === "Enter") void fetchLive(); }}
                onBlur={() => setTimeout(() => setHits([]), 150)}
                placeholder="SYMBOL (e.g. RELIANCE)"
                className="h-11 w-full font-mono uppercase sm:h-10"
              />
              {hits.length > 0 && (
                <div className="absolute left-0 top-full z-30 mt-1 w-full max-w-sm overflow-hidden rounded-md border border-border bg-panel shadow-lg">
                  {hits.map(h => (
                    <button
                      key={h.symbol}
                      type="button"
                      className="block w-full px-3 py-2.5 text-left hover:bg-background/60"
                      onMouseDown={() => { setSymbol(h.symbol); void fetchLive(h.symbol); }}
                    >
                      <span className="font-mono text-xs font-semibold">{h.symbol}</span>
                      <span className="ml-2 text-[10px] text-muted-foreground">{h.exchange}</span>
                      <div className="line-clamp-1 text-[11px] text-muted-foreground">{h.name}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="icon" className="h-11 w-11 shrink-0 sm:h-10 sm:w-10" onClick={lookup} aria-label="Search symbols">
                <Search className="h-4 w-4" />
              </Button>
              <Button
                onClick={() => void fetchLive()}
                disabled={loading}
                className="h-11 flex-1 bg-gold text-primary-foreground hover:bg-gold/90 sm:h-10 sm:flex-none"
              >
                {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Activity className="mr-1 h-4 w-4" />}
                Screen
              </Button>
            </div>
          </div>

          {!tfOpen ? (
            <button
              type="button"
              onClick={() => setTfOpen(true)}
              className="flex w-full items-center gap-2 rounded-md border border-border bg-background/40 px-3 py-2 text-left text-[11px] text-muted-foreground hover:border-gold/50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-gold" />
              <span className="min-w-0 flex-1 truncate font-mono">
                View {TF_LABEL[viewTf]} · Tide {TF_LABEL[macdTf]} MACD · Wave {TF_LABEL[oscTf]} Stoch · R:R 1:{rrTarget}
              </span>
              <span className="shrink-0 text-gold">Change</span>
            </button>
          ) : (
            <div className="space-y-2 rounded-md border border-gold/40 bg-background/40 p-2.5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                <TfPicker label="Timeframe" value={viewTf} onChange={(v) => { setViewTf(v); setTfOpen(false); }} />
                <TfPicker label="Tide — MACD" value={macdTf} onChange={(v) => { setMacdTf(v); setTfOpen(false); }} only={TIDE_OPTIONS} />
                <TfPicker label="Wave — Stochastic" value={oscTf} onChange={(v) => { setOscTf(v); setTfOpen(false); }} only={WAVE_OPTIONS} />
                <div className="min-w-0">
                  <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Risk : Reward</Label>
                  <Select
                    value={RR_PRESETS.includes(rrTarget) ? String(rrTarget) : "custom"}
                    onValueChange={(v) => { applyRR(v === "custom" ? 4 : Number(v)); if (v !== "custom") setTfOpen(false); }}
                  >
                    <SelectTrigger className="mt-1 h-11 w-full sm:h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {RR_PRESETS.map(r => <SelectItem key={r} value={String(r)}>1 : {r}</SelectItem>)}
                      <SelectItem value="custom">Custom…</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {!RR_PRESETS.includes(rrTarget) && (
                <div className="flex items-center gap-2">
                  <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Custom R:R 1 :</Label>
                  <Input
                    type="number" step="0.1" min="0.5" max="20"
                    value={rrTarget}
                    onChange={e => applyRR(Number(e.target.value) || 1)}
                    className="h-9 w-24 font-mono"
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] text-muted-foreground">Tide = Daily / 4-Hourly · Wave = 1-Hourly</p>
                <Button variant="ghost" size="sm" className="h-8" onClick={() => setTfOpen(false)}>
                  <ChevronDown className="mr-1 h-3.5 w-3.5" /> Hide
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {INDEX_REFS.map(ix => (
              <Button
                key={ix.symbol}
                variant="outline"
                size="sm"
                className="h-8 text-[11px]"
                onClick={() => { setSymbol(ix.symbol); void fetchLive(ix.symbol); }}
              >
                {ix.label}
              </Button>
            ))}
          </div>
        </div>
      </header>


      <main className={`mx-auto grid max-w-screen-2xl gap-4 px-3 pb-28 pt-3 sm:px-4 sm:py-4 lg:pb-6 ${activeTab === "smm" ? "lg:grid-cols-[minmax(0,1fr)_340px]" : "grid-cols-1"}`}>
        <div className="min-w-0">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <div className="module-rail w-full rounded-md border border-border bg-panel">
              <TabsList className="flex h-auto flex-wrap justify-start gap-0.5 rounded-none bg-transparent p-1">
                <TabsTrigger value="smm" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><ClipboardList className="mr-1.5 h-3.5 w-3.5" />Double Screen</TabsTrigger>
                <TabsTrigger value="papa" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Activity className="mr-1.5 h-3.5 w-3.5" />Price Sheet</TabsTrigger>
                <TabsTrigger value="setups" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Radar className="mr-1.5 h-3.5 w-3.5" />PA Scan</TabsTrigger>
                <TabsTrigger value="scanner" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Layers className="mr-1.5 h-3.5 w-3.5" />Chain Scanner</TabsTrigger>
                <TabsTrigger value="options" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><CandlestickChart className="mr-1.5 h-3.5 w-3.5" />Options</TabsTrigger>
                <TabsTrigger value="obo" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><CandlestickChart className="mr-1.5 h-3.5 w-3.5" />Option Breakouts</TabsTrigger>
                <TabsTrigger value="mh" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />Momentum Hunter</TabsTrigger>
                <TabsTrigger value="ii" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />Positional Trade Intelligence (TIDE)</TabsTrigger>
                <TabsTrigger value="hp" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Radar className="mr-1.5 h-3.5 w-3.5" />High-Prob Setups</TabsTrigger>
                <TabsTrigger value="ema" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />EMA Confluence</TabsTrigger>
                <TabsTrigger value="isi" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />IndexStrike Intraday</TabsTrigger>
                <TabsTrigger value="fsi" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />FNO Strike Intraday</TabsTrigger>
                <TabsTrigger value="rsi" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Activity className="mr-1.5 h-3.5 w-3.5" />RSI Setups</TabsTrigger>
                <TabsTrigger value="log" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Layers className="mr-1.5 h-3.5 w-3.5" />Trade Log <span className="ml-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[9px]">{scanLog.length}</span></TabsTrigger>
                <TabsTrigger value="journal" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><BookOpen className="mr-1.5 h-3.5 w-3.5" />Journal <span className="ml-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[9px]">{trades.length}</span></TabsTrigger>
              </TabsList>
            </div>



            <TabsContent value="smm" className="mt-4 space-y-4">
              <div className="flex justify-between items-center">
                <p className="text-sm text-muted-foreground">
                  {mode === "positional"
                    ? "Positional: Monthly/Weekly for Tide · Daily for Wave"
                    : "Intraday: Daily for Tide · Hourly/15m for Wave"}
                </p>
                <div className="flex items-center gap-2">
                  <ExportButtons
                    targetRef={smmRef}
                    rows={() => SMM_ITEMS.map(it => ({
                      Section: it.section, Check: it.label, Detail: it.detail ?? "",
                      Signal: it.signal, Weight: it.weight ?? 1, Checked: smm[it.id] ? "Yes" : "No",
                    }))}
                    filename="double-screen-check"
                    sheet="Double Screen"
                  />
                  <Button variant="ghost" size="sm" onClick={resetChecklist}>Reset</Button>
                </div>
              </div>
              <div ref={smmRef} className="space-y-4">
              {sections.map(([sec, items]) => (
                <Card key={sec} className="bg-panel border-border">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold text-gold uppercase tracking-wide">{sec}</CardTitle>
                  </CardHeader>
                  <CardContent className="grid sm:grid-cols-2 gap-2">
                    {items.map(it => (
                      <label
                        key={it.id}
                        className="flex items-start gap-3 p-3 rounded-md border border-border bg-background/40 hover:border-gold/50 cursor-pointer transition"
                      >
                        <Checkbox
                          checked={!!smm[it.id]}
                          onCheckedChange={(c) => setSmm({ ...smm, [it.id]: !!c })}
                          className="mt-0.5"
                        />
                        <div className="flex-1">
                          <div className="text-sm">{it.label}</div>
                          {it.detail && <div className="text-xs text-muted-foreground mt-0.5">{it.detail}</div>}
                        </div>
                        <SignalBadge signal={it.signal} weight={it.weight} />
                      </label>
                    ))}
                  </CardContent>
                </Card>
              ))}
              </div>
            </TabsContent>

            <TabsContent value="papa" className="mt-4 grid gap-3 md:grid-cols-2">
              {PAPA_SETUPS.map(s => (
                <PapaCard key={s.id} setup={s} selected={papa === s.name} onSelect={() => setPapa(papa === s.name ? "" : s.name)} />
              ))}
            </TabsContent>

            <TabsContent value="scanner" className="mt-4">
              <ChainScanner
                rrTarget={rrTarget}
                techScores={techScores}
                onScreen={(s) => { setSymbol(s); void fetchLive(s); }}
              />
            </TabsContent>

            <TabsContent value="setups" className="mt-4">
              <PapaScanner onScreen={(sym) => { setSymbol(sym); void fetchLive(sym); }} />
            </TabsContent>

            <TabsContent value="rsi" className="mt-4">
              <RsiScanner onScreen={(sym) => { setSymbol(sym); void fetchLive(sym); }} />
            </TabsContent>

            <TabsContent value="options" className="mt-4">
              <OptionTradeModule

                symbol={live?.symbol ?? symbol}
                spot={live?.price}
                bias={live ? live.suggested.side : "unknown"}
                rrTarget={rrTarget}
                context={live ? `${live.viewTf} view · ${live.candlePattern} · RSI ${live.rsi} · ${live.tideTf} · ATR ${live.atr} · support ${live.support} · resistance ${live.resistance}` : undefined}
              />
            </TabsContent>


            <TabsContent value="obo" className="mt-4">
              <OptionBreakoutScanner />
            </TabsContent>

            <TabsContent value="ema" className="mt-4">
              <EmaConfluence />
            </TabsContent>
            <TabsContent value="isi" className="mt-4">
              <IndexStrike />
            </TabsContent>
            <TabsContent value="fsi" className="mt-4">
              <FnoStrike />
            </TabsContent>
            <TabsContent value="mh" className="mt-4">
              <MomentumHunter />
            </TabsContent>
            <TabsContent value="ii" className="mt-4">
              <PositionalIntelligence />
            </TabsContent>

            <TabsContent value="hp" className="mt-4">
              <HighProbScanner />
            </TabsContent>

            <TabsContent value="log" className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  Every scan is logged here and kept until you delete it.
                </p>
                <div className="flex items-center gap-2">
                  <ExportButtons
                    targetRef={logRef}
                    rows={() => scanLog.map(e => ({
                      Logged: new Date(e.createdAt).toLocaleString("en-IN"),
                      Source: e.kind, Symbol: e.symbol, Name: e.label,
                      Setup: e.setup ?? "", Patterns: e.patterns ?? "", Bias: e.bias ?? "",
                      Price: e.price ?? "", RSI: e.rsi ?? "", ADX: e.adx ?? "", BB: e.bb ?? "",
                      Score: e.score ?? "", Notes: e.notes ?? "",
                    }))}
                    filename="trade-log"
                    sheet="Trade Log"
                  />
                  <Button variant="ghost" size="sm" disabled={scanLog.length === 0}
                    onClick={() => { clearScanLog(); toast.success("Trade log cleared"); }}>
                    Clear all
                  </Button>
                </div>
              </div>
              <div ref={logRef} className="space-y-2">
                {scanLog.length === 0 ? (
                  <Card className="bg-panel border-border">
                    <CardContent className="p-10 text-center text-sm text-muted-foreground">
                      No scans logged yet. Run a screen or a PA scan.
                    </CardContent>
                  </Card>
                ) : scanLog.map(e => (
                  <Card key={e.id} className="bg-panel border-border">
                    <CardContent className="flex items-start gap-3 p-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold">{e.symbol}</span>
                          <Badge variant="outline" className="text-[10px] uppercase">{e.kind}</Badge>
                          {e.bias && <Badge variant="outline" className={e.bias === "Long" || e.bias === "Bullish" ? "border-bull text-bull text-[10px]" : "border-bear text-bear text-[10px]"}>{e.bias}</Badge>}
                          {e.setup && <Badge variant="outline" className="text-[10px]">{e.setup}</Badge>}
                          {e.patterns && <Badge variant="outline" className="border-gold/50 text-gold text-[10px] font-mono">{e.patterns}</Badge>}
                        </div>
                        <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground">{e.label}</p>
                        <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                          {new Date(e.createdAt).toLocaleString("en-IN")}
                          {e.price != null && ` · ₹${e.price}`}
                          {e.rsi != null && ` · RSI ${e.rsi}`}
                          {e.adx != null && ` · ADX ${e.adx}`}
                          {e.bb && ` · ${e.bb}`}
                          {e.score != null && ` · Score ${e.score}`}
                        </p>
                        {e.notes && <p className="mt-1 text-[11px] text-muted-foreground">{e.notes}</p>}
                      </div>
                      <Button variant="ghost" size="icon" onClick={() => deleteScanLog(e.id)} aria-label="Delete log entry">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="journal" className="mt-4">
              {trades.length === 0 ? (
                <Card className="bg-panel border-border">
                  <CardContent className="p-10 text-center text-muted-foreground text-sm">
                    No trades logged yet. Fill the entry panel and save your first setup.
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-2">
                  {trades.map(t => (
                    <Card key={t.id} className="bg-panel border-border">
                      <CardContent className="p-4 flex items-start gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-semibold">{t.symbol}</span>
                            <Badge variant="outline" className={t.side === "long" ? "border-bull text-bull" : "border-bear text-bear"}>
                              {t.side === "long" ? <TrendingUp className="h-3 w-3 mr-1" /> : <TrendingDown className="h-3 w-3 mr-1" />}
                              {t.side.toUpperCase()}
                            </Badge>
                            <Badge variant="secondary" className="text-xs">{t.mode}</Badge>
                            {t.papa && <Badge className="bg-gold text-primary-foreground text-xs">{t.papa}</Badge>}
                            <Badge variant="outline" className={t.rr >= 3 ? "border-bull text-bull" : "border-warn text-warn"}>
                              R:R {t.rr}
                            </Badge>
                          </div>
                          <div className="mt-2 grid grid-cols-4 gap-2 text-xs font-mono">
                            <Metric label="Entry" value={t.entry} />
                            <Metric label="Stop" value={t.stop} tone="bear" />
                            <Metric label="Target" value={t.target} tone="bull" />
                            <Metric label="Qty" value={t.qty} />
                          </div>
                          {t.notes && <p className="text-xs text-muted-foreground mt-2">{t.notes}</p>}
                          <p className="text-[10px] text-muted-foreground mt-1 font-mono">
                            {new Date(t.createdAt).toLocaleString()} · Score {t.score} · {t.verdict}
                          </p>
                        </div>
                        <Button variant="ghost" size="icon" onClick={() => deleteTrade(t.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>

        {/* Sidebar */}
        {activeTab === "smm" && <aside className="space-y-4 self-start lg:sticky lg:top-24">
          {live && (
            <LiveAnalysis
              data={live}
              loading={loading}
              onRefresh={() => void fetchLive(live.symbol)}
              onApply={() => { applyChecks(live); toast.success("Checklist synced to live data"); }}
              onUseSetup={() => useSuggestedSetup(live)}
            />
          )}
          <Card className="bg-panel border-border">

            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground uppercase tracking-wide">Signal</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight">
                {verdict.includes("BUY") ? <span className="text-bull">{verdict}</span>
                  : verdict.includes("SELL") ? <span className="text-bear">{verdict}</span>
                  : <span className="text-muted-foreground">{verdict}</span>}
              </div>
              <p className="text-xs text-muted-foreground mt-1">{hatText}</p>
              <Separator className="my-3" />
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="rounded-md border border-bull/40 bg-bull/10 p-3">
                  <div className="text-[10px] uppercase text-muted-foreground">Buy score</div>
                  <div className="text-xl font-mono font-bold text-bull">+{buyScore}</div>
                </div>
                <div className="rounded-md border border-bear/40 bg-bear/10 p-3">
                  <div className="text-[10px] uppercase text-muted-foreground">Sell score</div>
                  <div className="text-xl font-mono font-bold text-bear">-{sellScore}</div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-panel border-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground uppercase tracking-wide flex items-center gap-2">
                <Target className="h-4 w-4" /> Trade Setup
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <Button variant={side === "long" ? "default" : "outline"} size="sm" onClick={() => setSide("long")}
                  className={side === "long" ? "bg-bull text-primary-foreground hover:bg-bull/90" : ""}>
                  <TrendingUp className="h-4 w-4 mr-1" /> Long
                </Button>
                <Button variant={side === "short" ? "default" : "outline"} size="sm" onClick={() => setSide("short")}
                  className={side === "short" ? "bg-bear text-primary-foreground hover:bg-bear/90" : ""}>
                  <TrendingDown className="h-4 w-4 mr-1" /> Short
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
                <NumField label="Entry" value={entry} onChange={setEntry} />
                <NumField label="Stop Loss" value={stop} onChange={setStop} />
                <NumField label="Target" value={target} onChange={setTarget} />
                <NumField label="Quantity" value={qty} onChange={setQty} />
              </div>

              <div>
                <Label className="text-xs text-muted-foreground">Reward : Risk target</Label>
                <div className="mt-1 grid grid-cols-4 gap-1.5">
                  {RR_PRESETS.map(r => (
                    <Button
                      key={r}
                      size="sm"
                      variant={rrTarget === r ? "default" : "outline"}
                      className={`h-10 ${rrTarget === r ? "bg-gold text-primary-foreground hover:bg-gold/90" : ""}`}
                      onClick={() => applyRR(r)}
                    >
                      1:{r}
                    </Button>
                  ))}
                  <Input
                    type="number" step="0.1" min="0.5" max="20"
                    value={rrTarget}
                    onChange={e => applyRR(Number(e.target.value) || 1)}
                    className="h-10 font-mono"
                    aria-label="Custom reward to risk ratio"
                  />
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">Recalculates entry, stop and target from the live setup and support/resistance.</p>
              </div>

              <div className={`rounded-md border p-3 ${rrOk ? "border-bull/40 bg-bull/10" : "border-warn/40 bg-warn/10"}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase text-muted-foreground">Risk : Reward</span>
                  {rrOk ? <Badge className="bg-bull text-primary-foreground">Take it</Badge>
                    : <Badge className="bg-warn text-primary-foreground"><ShieldAlert className="mr-1 h-3 w-3" />Below 1:{rrTarget}</Badge>}
                </div>
                <div className={`mt-1 font-mono text-2xl font-bold ${rrOk ? "text-bull" : "text-warn"}`}>
                  1 : {rr || "—"}
                </div>
                <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                  Capital at risk: ₹{riskAmount.toLocaleString("en-IN")}
                </div>
              </div>


              <div>
                <Label className="text-xs text-muted-foreground">Price Sheet Setup (optional)</Label>
                <Select value={papa || "none"} onValueChange={(v) => setPapa(v === "none" ? "" : v)}>
                  <SelectTrigger className="mt-1"><SelectValue placeholder="Pick a setup" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— None —</SelectItem>
                    {PAPA_SETUPS.map(s => <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <Textarea placeholder="Notes / rationale…" value={notes} onChange={e => setNotes(e.target.value)} className="min-h-20" />

              <Button onClick={saveTrade} className="w-full bg-gold text-primary-foreground hover:bg-gold/90">
                Log Trade
              </Button>
            </CardContent>
          </Card>
        </aside>}
      </main>

      {/* Mobile sticky action bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-panel/95 px-3 py-2.5 backdrop-blur lg:hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
          <div className="min-w-0">
            <div className="truncate font-mono text-xs font-semibold">{live ? `${live.symbol} ₹${live.price}` : "No stock screened"}</div>
            <div className={`truncate text-[10px] ${rrOk ? "text-bull" : "text-warn"}`}>R:R 1:{rr || "—"} · target 1:{rrTarget}</div>
          </div>
          <Button size="sm" variant="outline" className="h-10" onClick={() => void fetchLive()} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Refresh"}
          </Button>
          <Button size="sm" className="h-10 bg-gold text-primary-foreground hover:bg-gold/90" onClick={saveTrade}>
            Log
          </Button>
        </div>
      </div>

      <footer className="border-t border-border py-6 pb-24 text-center text-xs text-muted-foreground lg:pb-6">
        TradeStrike.Ai by Noeman · Educational use only — not investment advice.
      </footer>
    </div>
  );
}

function TfPicker({ label, value, onChange, only }: { label: string; value: Timeframe; onChange: (v: Timeframe) => void; only?: Timeframe[] }) {
  const options = only ? TF_OPTIONS.filter(o => only.includes(o.value)) : TF_OPTIONS;
  return (
    <div className="min-w-0">
      <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as Timeframe)}>
        <SelectTrigger className="mt-1 h-11 w-full sm:h-9"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}


function SignalBadge({ signal, weight }: { signal: string; weight?: number }) {
  const map: Record<string, string> = {
    buy: "border-bull/50 text-bull bg-bull/10",
    sell: "border-bear/50 text-bear bg-bear/10",
    watch: "border-warn/50 text-warn bg-warn/10",
    healthy: "border-bull/50 text-bull bg-bull/10",
    neutral: "border-border text-muted-foreground",
  };
  return (
    <Badge variant="outline" className={`${map[signal] ?? map.neutral} text-[10px] font-mono uppercase`}>
      {signal}{weight && weight > 1 ? ` ×${weight}` : ""}
    </Badge>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number | ""; onChange: (v: number | "") => void }) {
  return (
    <div>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Input
        type="number" inputMode="decimal" step="0.01"
        value={value} onChange={e => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        className="mt-1 font-mono"
      />
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone?: "bull" | "bear" }) {
  return (
    <div className="rounded border border-border p-2 bg-background/40">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className={`font-semibold ${tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : ""}`}>{value}</div>
    </div>
  );
}

function PapaCard({ setup, selected, onSelect }: { setup: PapaSetup; selected: boolean; onSelect: () => void }) {
  const biasColor = setup.bias === "bull" ? "text-bull border-bull/40" : setup.bias === "bear" ? "text-bear border-bear/40" : "text-muted-foreground border-border";
  return (
    <Card
      onClick={onSelect}
      className={`bg-panel border cursor-pointer transition ${selected ? "border-gold ring-1 ring-gold" : "border-border hover:border-gold/40"}`}
    >
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm">{setup.id}. {setup.name}</CardTitle>
          <Badge variant="outline" className={`${biasColor} text-[10px] uppercase`}>{setup.bias}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-xs">
        <Row label="Observation" value={setup.observation} />
        <Row label="Trigger" value={setup.trigger} />
        {setup.supportive !== "—" && <Row label="Supportive" value={setup.supportive} />}
        <Row label="Stop Loss" value={setup.stopLoss} tone="bear" />
        <Row label="Target" value={setup.target} tone="bull" />
      </CardContent>
    </Card>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "bull" | "bear" }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : ""}>{value}</div>
    </div>
  );
}
