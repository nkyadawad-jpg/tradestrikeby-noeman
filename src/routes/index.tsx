import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PAPA_SETUPS, type PapaSetup } from "@/lib/screener-data";
import { getAnalysis } from "@/lib/market.functions";
import { type Analysis } from "@/lib/indicators";
import { LiveAnalysis } from "@/components/LiveAnalysis";
import { AppThemeSelect, useAppTheme } from "@/components/AppTheme";
import { MarketWelcome } from "@/components/MarketWelcome";
import { ChartPatternSheet } from "@/components/ChartPatternSheet";
import { StickyNotes } from "@/components/StickyNotes";
import { RsiScanner } from "@/components/RsiScanner";
import { AdxSetup } from "@/components/AdxSetup";
import { RbbScanner } from "@/components/RbbScanner";
import { OptionBreakoutScanner } from "@/components/OptionBreakoutScanner";
import { Open15Strategy } from "@/components/Open15Strategy";
import { HhhlScanner } from "@/components/HhhlScanner";
import { HighProbScanner } from "@/components/HighProbScanner";
import { MomentumHunter } from "@/components/MomentumHunter";
import { EmaConfluence } from "@/components/EmaConfluence";
import { IndexStrike } from "@/components/IndexStrike";
import { FnoStrike } from "@/components/FnoStrike";
import { PositionalIntelligence } from "@/components/PositionalIntelligence";
import { ElliottWaveStrike } from "@/components/ElliottWaveStrike";
import { EarlyReversalRadar } from "@/components/EarlyReversalRadar";
import { EmaStrike } from "@/components/EmaStrike";
import { DivergenceScanner } from "@/components/DivergenceScanner";
import { AskAnalyst } from "@/components/AskAnalyst";
import { MarketIntelligence } from "@/components/MarketIntelligence";
import { ModuleExplanation } from "@/components/ModuleExplanation";
import { MODULE_GUIDES, ELLIOTT_DAILY_GUIDE } from "@/lib/module-guides";
import { toast, Toaster } from "sonner";
import { TrendingUp, Activity, LineChart, Search, CandlestickChart, Radar, Home, X, StickyNote } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Screener,
  head: () => ({ meta: [
    { title: "TradeStrike.Ai — Market Research | Founded by NOEMAN YADAWAD" },
    { name: "description", content: "TradeStrike.Ai, created and founded by NOEMAN YADAWAD: Market Intelligence & Insights, official institutional activity, Indian stocks and indices, derivatives research, divergence, EMA, RSI and ADX setups. Educational analysis, not investment advice." },
    { property: "og:title", content: "TradeStrike.Ai — Created & Founded by NOEMAN YADAWAD" },
    { property: "og:description", content: "Indian market research and technical setups with clear risk levels. Educational use only; trading involves risk and outcomes are not guaranteed." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
});

const MODULE_IDS = ["home", "notes", "patterns", "papa", "obo", "mh", "ii", "ews", "aa", "hp", "ema", "isi", "fsi", "rsi", "adx", "rbb", "err", "ems", "div", "mii"];

function Screener() {
  const { theme } = useAppTheme();
  const [activeTab, setActiveTab] = useState("home");
  const [papa, setPapa] = useState("");
  const [live, setLive] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const runAnalysis = useServerFn(getAnalysis);
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    if (requested && MODULE_IDS.includes(requested)) setActiveTab(requested);
  }, []);

  async function fetchLive(symbol: string) {
    setLoading(true);
    try {
      setLive(await runAnalysis({ data: { symbol, mode: "positional", viewTf: "daily", macdTf: "weekly", oscTf: "daily", rrTarget: 3 } }));
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not fetch data"); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Toaster theme={theme} position="top-right" richColors />
      <header className="sticky top-0 z-20 border-b border-border bg-panel/95 backdrop-blur">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-5">
          <Button variant="ghost" className="h-auto justify-start gap-3 px-0 hover:bg-transparent" onClick={() => setActiveTab("home")} aria-label="TradeStrike.Ai home">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-gold"><LineChart className="h-5 w-5 text-primary-foreground" /></span>
            <span className="text-left"><span className="block text-base font-semibold sm:text-lg">TradeStrike.Ai</span><span className="block text-[10px] font-normal text-muted-foreground sm:text-xs">Created & founded by NOEMAN YADAWAD</span></span>
          </Button>
          <AppThemeSelect />
        </div>
      </header>
      {activeTab === "home" && <MarketWelcome onExplore={() => setActiveTab("adx")} />}
      <main className="mx-auto max-w-screen-2xl px-3 py-5 sm:px-5">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <div className="module-rail w-full rounded-md border border-border bg-panel">
            <TabsList className="flex h-auto flex-wrap justify-start gap-0.5 rounded-none bg-transparent p-1">
              <TabsTrigger value="home" className="h-9 px-3 text-xs"><Home className="mr-1.5 h-3.5 w-3.5" />Home</TabsTrigger>
              <TabsTrigger value="notes" className="h-9 px-3 text-xs data-[state=active]:text-gold"><StickyNote className="mr-1.5 h-3.5 w-3.5" />Sticky Notes</TabsTrigger>
              <TabsTrigger value="patterns" className="h-9 px-3 text-xs"><LineChart className="mr-1.5 h-3.5 w-3.5" />Chart pattern sheet</TabsTrigger>
              <TabsTrigger value="mii" className="h-9 px-3 text-xs data-[state=active]:text-gold"><Activity className="mr-1.5 h-3.5 w-3.5" />Market Intelligence & Insights</TabsTrigger>
                <TabsTrigger value="papa" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Activity className="mr-1.5 h-3.5 w-3.5" />Price Sheet</TabsTrigger>
                <TabsTrigger value="obo" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><CandlestickChart className="mr-1.5 h-3.5 w-3.5" />Option Breakouts</TabsTrigger>
                <TabsTrigger value="mh" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />Momentum Hunter</TabsTrigger>
                <TabsTrigger value="ii" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />Positional Trade Intelligence (TIDE)</TabsTrigger>
                <TabsTrigger value="ews" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Radar className="mr-1.5 h-3.5 w-3.5" />Elliott Wave Strike</TabsTrigger>
                <TabsTrigger value="aa" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Search className="mr-1.5 h-3.5 w-3.5" />Ask Analyst</TabsTrigger>
                <TabsTrigger value="hp" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Radar className="mr-1.5 h-3.5 w-3.5" />High-Prob Setups</TabsTrigger>
                <TabsTrigger value="ema" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />EMA Confluence</TabsTrigger>
                <TabsTrigger value="isi" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />IndexStrike Intraday</TabsTrigger>
                <TabsTrigger value="fsi" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />FNO Strike Intraday</TabsTrigger>
                <TabsTrigger value="rsi" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Activity className="mr-1.5 h-3.5 w-3.5" />RSI Setups</TabsTrigger>
                <TabsTrigger value="adx" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Activity className="mr-1.5 h-3.5 w-3.5" />ADX Setup</TabsTrigger>
                <TabsTrigger value="rbb" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Radar className="mr-1.5 h-3.5 w-3.5" />RSI + BB + EMA</TabsTrigger>
                <TabsTrigger value="err" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><Radar className="mr-1.5 h-3.5 w-3.5" />Early Reversal Radar</TabsTrigger>
                <TabsTrigger value="ems" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:border data-[state=active]:border-gold/30 data-[state=active]:text-gold"><TrendingUp className="mr-1.5 h-3.5 w-3.5" />EMA Strike</TabsTrigger>
                 <TabsTrigger value="div" className="h-9 shrink-0 whitespace-nowrap rounded px-3 text-xs data-[state=active]:text-gold"><Activity className="mr-1.5 h-3.5 w-3.5" />Divergence Scanner</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="notes" className="mt-4"><StickyNotes /></TabsContent>
          <TabsContent value="mii" className="mt-4"><MarketIntelligence /></TabsContent>
          <TabsContent value="patterns" className="mt-4"><ChartPatternSheet /></TabsContent>
          <TabsContent value="div" className="mt-4"><DivergenceScanner /></TabsContent>
          <TabsContent value="papa" className="mt-4 grid gap-3 md:grid-cols-2">
            {PAPA_SETUPS.map(setup => <PapaCard key={setup.id} setup={setup} selected={papa === setup.name} onSelect={() => setPapa(papa === setup.name ? "" : setup.name)} />)}
          </TabsContent>
            <TabsContent value="adx" className="mt-4">
              <AdxSetup />
            </TabsContent>
            <TabsContent value="err" className="mt-4">
              <EarlyReversalRadar />
            </TabsContent>
            <TabsContent value="ems" className="mt-4">
              <EmaStrike />
            </TabsContent>
            <TabsContent value="rbb" className="mt-4">
              <RbbScanner />
            </TabsContent>

            <TabsContent value="rsi" className="mt-4">
              <RsiScanner onScreen={(sym) => { void fetchLive(sym); }} />
            </TabsContent>



            <TabsContent value="obo" className="mt-4">
              <Tabs defaultValue="breakout">
                <TabsList className="mb-3">
                  <TabsTrigger value="breakout" className="text-xs">A — Structure Breakouts</TabsTrigger>
                  <TabsTrigger value="open15" className="text-xs">B — 15-Min Opening Strategy</TabsTrigger>
                  <TabsTrigger value="hhhl" className="text-xs">C — HH:HL 1:6 TP</TabsTrigger>
                </TabsList>
                <TabsContent value="breakout"><OptionBreakoutScanner /></TabsContent>
                <TabsContent value="open15"><Open15Strategy /></TabsContent>
                <TabsContent value="hhhl"><HhhlScanner /></TabsContent>
              </Tabs>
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
            <TabsContent value="ews" className="mt-4">
              <ElliottWaveStrike />
            </TabsContent>
            <TabsContent value="aa" className="mt-4">
              <AskAnalyst />
            </TabsContent>

            <TabsContent value="hp" className="mt-4">
              <HighProbScanner />
            </TabsContent>

        </Tabs>
        {activeTab === "home" && <p className="mt-5 text-sm text-muted-foreground">Stock & index research · Intraday and positional setups</p>}
        {activeTab === "rsi" && live && <section className="mt-5"><div className="mb-2 flex justify-end"><Button variant="ghost" size="sm" onClick={() => setLive(null)}><X className="h-4 w-4" />Close stock analysis</Button></div><LiveAnalysis data={live} loading={loading} onRefresh={() => void fetchLive(live.symbol)} onApply={() => toast.info("Use the RSI setup levels for your research")} onUseSetup={() => toast.info("Use the RSI poster for entry, targets and invalidation")} /></section>}
        {MODULE_GUIDES[activeTab] && <ModuleExplanation guide={MODULE_GUIDES[activeTab]} />}
        {activeTab === "hp" && <ModuleExplanation guide={ELLIOTT_DAILY_GUIDE} />}
      </main>
      <footer className="border-t border-border px-4 py-6 text-center text-xs leading-relaxed text-muted-foreground">
        <p>TradeStrike.Ai · Created & founded by NOEMAN YADAWAD</p>
        <p className="mt-1">Educational research only · Not investment advice · Capital at risk · No guaranteed returns</p>
      </footer>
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
