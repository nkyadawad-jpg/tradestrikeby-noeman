import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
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
import type { Analysis, Timeframe } from "@/lib/indicators";
import { LiveAnalysis } from "@/components/LiveAnalysis";
import { toast, Toaster } from "sonner";
import { TrendingUp, TrendingDown, Activity, Target, ShieldAlert, Trash2, LineChart, ClipboardList, BookOpen, Search, Loader2 } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Screener,
  head: () => ({
    meta: [
      { title: "Sheet 1 + Price Sheet Screener — Live NSE & Global Data" },
      {
        name: "description",
        content:
          "Screen stocks for positional and intraday trades with live Yahoo Finance data, EMA/RSI/Stochastic/MACD signals, Price Sheet setups and an R:R-gated trade journal.",
      },
      { property: "og:title", content: "Sheet 1 + Price Sheet Screener — Live Market Data" },
      {
        property: "og:description",
        content: "Live quotes, auto-detected Sheet 1 signals, Price Sheet setups and a risk-reward gated journal for positional and intraday trading.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});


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
  const [mode, setMode] = useState<Mode>("positional");
  const [macdTf, setMacdTf] = useState<Timeframe>("weekly");
  const [oscTf, setOscTf] = useState<Timeframe>("daily");
  const [symbol, setSymbol] = useState("");
  const [smm, setSmm] = useLocal<SmmState>(LS_SMM, {});
  const [trades, setTrades] = useLocal<TradeEntry[]>(LS_TRADES, []);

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

  async function fetchLive(sym = symbol) {
    const s = sym.trim();
    if (!s) { toast.error("Enter a symbol first"); return; }
    setLoading(true);
    setHits([]);
    try {
      const res = await runAnalysis({ data: { symbol: s, mode, macdTf, oscTf } });
      setLive(res);
      applyChecks(res);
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

  useEffect(() => {
    if (live) void fetchLive(live.symbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);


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

  const rrOk = rr >= 3;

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
      toast.warning(`R:R is ${rr} — Sheet 1 rule requires ≥ 3. Saved anyway.`);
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
      <header className="border-b border-border bg-panel/80 backdrop-blur sticky top-0 z-20">
        <div className="mx-auto max-w-7xl px-4 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-md bg-gold flex items-center justify-center">
              <LineChart className="h-5 w-5 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Sheet 1 + Price Sheet Screener</h1>
              <p className="text-xs text-muted-foreground font-mono">Think Like a Pro · Money Will Flow</p>
            </div>

          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Input
                value={symbol}
                onChange={e => { setSymbol(e.target.value.toUpperCase()); setHits([]); }}
                onKeyDown={e => { if (e.key === "Enter") void fetchLive(); }}
                onBlur={() => setTimeout(() => setHits([]), 150)}
                placeholder="SYMBOL (e.g. RELIANCE)"
                className="w-52 font-mono uppercase"
              />
              {hits.length > 0 && (
                <div className="absolute left-0 top-full z-30 mt-1 w-72 overflow-hidden rounded-md border border-border bg-panel shadow-lg">
                  {hits.map(h => (
                    <button
                      key={h.symbol}
                      type="button"
                      className="block w-full px-3 py-2 text-left hover:bg-background/60"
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
            <Button variant="outline" size="icon" onClick={lookup} aria-label="Search symbols">
              <Search className="h-4 w-4" />
            </Button>
            <Button onClick={() => void fetchLive()} disabled={loading} className="bg-gold text-primary-foreground hover:bg-gold/90">
              {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Activity className="mr-1 h-4 w-4" />}
              Screen
            </Button>
            <Select value={mode} onValueChange={(v) => setMode(v as Mode)}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="positional">Positional</SelectItem>
                <SelectItem value="intraday">Intraday</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">MACD</Label>
              <Select value={macdTf} onValueChange={(v) => setMacdTf(v as Timeframe)}>
                <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Oscillators</Label>
              <Select value={oscTf} onValueChange={(v) => setOscTf(v as Timeframe)}>
                <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 grid lg:grid-cols-[1fr_360px] gap-6">
        <div>
          <Tabs defaultValue="smm">
            <TabsList className="bg-panel">
              <TabsTrigger value="smm"><ClipboardList className="h-4 w-4 mr-1.5" />Sheet 1 Checklist</TabsTrigger>
              <TabsTrigger value="papa"><Activity className="h-4 w-4 mr-1.5" />Price Sheet Setups</TabsTrigger>
              <TabsTrigger value="journal"><BookOpen className="h-4 w-4 mr-1.5" />Journal ({trades.length})</TabsTrigger>
            </TabsList>


            <TabsContent value="smm" className="mt-4 space-y-4">
              <div className="flex justify-between items-center">
                <p className="text-sm text-muted-foreground">
                  {mode === "positional"
                    ? "Positional: Monthly/Weekly for Tide · Daily for Wave"
                    : "Intraday: Daily for Tide · Hourly/15m for Wave"}
                </p>
                <Button variant="ghost" size="sm" onClick={resetChecklist}>Reset</Button>
              </div>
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
            </TabsContent>

            <TabsContent value="papa" className="mt-4 grid md:grid-cols-2 gap-3">
              {PAPA_SETUPS.map(s => (
                <PapaCard key={s.id} setup={s} selected={papa === s.name} onSelect={() => setPapa(papa === s.name ? "" : s.name)} />
              ))}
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
        <aside className="space-y-4 lg:sticky lg:top-24 self-start">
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
              <NumField label="Entry" value={entry} onChange={setEntry} />
              <NumField label="Stop Loss" value={stop} onChange={setStop} />
              <NumField label="Target" value={target} onChange={setTarget} />
              <NumField label="Quantity" value={qty} onChange={setQty} />

              <div className={`rounded-md border p-3 ${rrOk ? "border-bull/40 bg-bull/10" : "border-warn/40 bg-warn/10"}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="uppercase text-muted-foreground">Risk : Reward</span>
                  {rrOk ? <Badge className="bg-bull text-primary-foreground">Take it</Badge>
                    : <Badge className="bg-warn text-primary-foreground"><ShieldAlert className="h-3 w-3 mr-1" />R:R &lt; 3</Badge>}
                </div>
                <div className={`text-2xl font-mono font-bold mt-1 ${rrOk ? "text-bull" : "text-warn"}`}>
                  1 : {rr || "—"}
                </div>
                <div className="text-[11px] text-muted-foreground mt-1 font-mono">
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
        </aside>
      </main>
      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        Sheet 1 checklist & Price Sheet setups. Educational use only — not investment advice.
      </footer>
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
