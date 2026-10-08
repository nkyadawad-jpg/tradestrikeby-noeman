import { isFnoStock } from "@/lib/fno-universe";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, TrendingUp, TrendingDown } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { scanHighProb, HP_INDICES, HP_FNO, HP_OTHER, type HpSetup } from "@/lib/hp.functions";
import { NSE_ALL } from "@/lib/nse-all";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";
import { ElliottDailyScanner } from "@/components/ElliottDailyScanner";

type StyleSel = "intraday" | "swing" | "positional" | "all";
type Uni = "index" | "fno" | "other" | "nse";
const BATCH = 6;

const qTone: Record<HpSetup["quality"], string> = {
  "HIGH-CONFLUENCE": "border-bull text-bull", CONFIRMED: "border-bull/60 text-bull", DEVELOPING: "border-warn text-warn",
  WATCHLIST: "border-border text-muted-foreground", REJECTED: "border-bear text-bear",
};
const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));

export function HighProbScanner() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanHighProb);
  const [connected, setConnected] = useState(false);
  const [unis, setUnis] = useState<Record<Uni, boolean>>({ index: true, fno: true, other: false, nse: false });
  const [otherSize, setOtherSize] = useState(250);
  const [nseSize, setNseSize] = useState(250);
  const [style, setStyle] = useState<StyleSel>("swing");
  const [cat, setCat] = useState<"all" | "pattern" | "elliott" | "ewd">("all");
  const [dir, setDir] = useState<"both" | "bull" | "bear">("both");
  const [minRR, setMinRR] = useState(2);
  const [showRejected, setShowRejected] = useState(false);
  const [hpF, setHpF] = useState({
    ema20: false, ema50: false, ema200: false, rsiMin: "", rsiMax: "", bb15: false, bb60: false, bbD: false,
    minScore: "", minQ: "ANY" as "ANY" | "HIGH-CONFLUENCE" | "CONFIRMED" | "DEVELOPING" | "WATCHLIST",
  });
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [setups, setSetups] = useState<HpSetup[]>([]);
  const [missing, setMissing] = useState<{ symbol: string; reason: string }[]>([]);
  const [open, setOpen] = useState<HpSetup | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  async function run() {
    const items: { symbol: string; universe: Uni }[] = [
      ...(unis.index ? HP_INDICES.map(i => ({ symbol: i.label, universe: "index" as const })) : []),
      ...(unis.fno ? HP_FNO.map(s => ({ symbol: s, universe: "fno" as const })) : []),
      ...(unis.other ? HP_OTHER.slice(0, otherSize).map(s => ({ symbol: s, universe: "other" as const })) : []),
      ...(unis.nse ? NSE_ALL.slice(0, nseSize).map(s => ({ symbol: s, universe: "other" as const })) : []),
    ];
    const seen = new Set<string>();
    const deduped = items.filter(it => (seen.has(it.symbol) ? false : (seen.add(it.symbol), true)));
    if (!deduped.length) { toast.error("Pick at least one universe"); return; }
    if (unis.nse && nseSize >= 1000) toast.info("Large NSE scan — this can take well over an hour. Results appear as they arrive; you can stop anytime.");
    const styles = style === "all" ? ["intraday", "swing", "positional"] as const : [style] as const;
    setBusy(true); setSetups([]); setMissing([]); setProg({ done: 0, total: deduped.length });
    try {
      for (let i = 0; i < deduped.length; i += BATCH) {
        const r = await scan({ data: { items: deduped.slice(i, i + BATCH), styles: [...styles], minRR } });
        setSetups(p => [...p, ...r.setups]); setMissing(p => [...p, ...r.missing]);
        setProg({ done: Math.min(deduped.length, i + BATCH), total: deduped.length });
      }
      toast.success("Scan complete");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); }
  }

  const QRANK: Record<string, number> = { "HIGH-CONFLUENCE": 4, CONFIRMED: 3, DEVELOPING: 2, WATCHLIST: 1, REJECTED: 0 };
  const passHp = (s: HpSetup) => {
    const bull = s.direction === "bull";
    if (hpF.ema20 && !(s.ema.e20 != null && (bull ? s.price > s.ema.e20 : s.price < s.ema.e20))) return false;
    if (hpF.ema50 && !(s.ema.e50 != null && (bull ? s.price > s.ema.e50 : s.price < s.ema.e50))) return false;
    if (hpF.ema200 && !(s.ema.e200 != null && (bull ? s.price > s.ema.e200 : s.price < s.ema.e200))) return false;
    if (hpF.rsiMin !== "" && (s.rsiBase == null || s.rsiBase < Number(hpF.rsiMin))) return false;
    if (hpF.rsiMax !== "" && (s.rsiBase == null || s.rsiBase > Number(hpF.rsiMax))) return false;
    const bbOk = (b: HpSetup["bb"]["15m"]) => b == null ? false : bull ? b.ok : b.state === "Lower challenged";
    if (hpF.bb15 && !bbOk(s.bb["15m"])) return false;
    if (hpF.bb60 && !bbOk(s.bb["1h"])) return false;
    if (hpF.bbD && !bbOk(s.bb.d)) return false;
    if (hpF.minScore !== "" && s.score < Number(hpF.minScore)) return false;
    if (hpF.minQ !== "ANY" && QRANK[s.quality] < QRANK[hpF.minQ]) return false;
    return true;
  };
  const filtered = useMemo(() => setups.filter(s => (cat === "all" || s.category === cat) && (dir === "both" || s.direction === dir)), [setups, cat, dir]);
  const preF = filtered.filter(s => s.quality !== "REJECTED");
  const actionable = preF.filter(passHp).sort((a, b) => qr(b) - qr(a) || b.score - a.score || b.rr - a.rr);
  const rejected = filtered.filter(s => s.quality === "REJECTED");
  const filteredOut = preF.length - actionable.length;
  const bulls = actionable.filter(s => s.direction === "bull").length, bears = actionable.filter(s => s.direction === "bear").length;
  const count = (fn: (s: HpSetup) => boolean) => actionable.filter(fn).length;

  const rows = () => actionable.map((s, i) => ({
    Rank: i + 1, Symbol: s.symbol, Universe: s.universe, Category: s.category, Style: s.style, Direction: s.direction, Setup: s.setup,
    Timeframe: s.timeframe, Price: s.price, Entry: s.entry, Stop: s.stop, T1: s.t1, T2: s.t2, T3: s.t3, RR: s.rr,
    "Weekly RSI": s.rsi.w, "Daily RSI": s.rsi.d, "Rel Vol": s.relVol, Wave: s.wave ?? "",
    "Point 0": s.elliott?.points.find(p => p.label === "0")?.price ?? "", "Point 1": s.elliott?.points.find(p => p.label === "1")?.price ?? "",
    "Point 2": s.elliott?.points.find(p => p.label === "2")?.price ?? "", "Retracement %": s.elliott?.retracementPct ?? "",
    "Wave trigger": s.elliott?.trigger ?? "", "Wave confirmation": s.elliott?.confirmation ?? "", Guidance: s.guidance,
    Quality: s.quality, Timing: s.timing, Score: s.score, Invalidation: s.invalidation,
  }));

  if (cat === "ewd") return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs"><span className="text-muted-foreground">Module:</span>
        <Select value={cat} onValueChange={v => setCat(v as typeof cat)}>
          <SelectTrigger className="h-9 w-72"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Patterns + Elliott</SelectItem><SelectItem value="pattern">A — Chart patterns</SelectItem><SelectItem value="elliott">B — Elliott waves</SelectItem><SelectItem value="ewd">C — Elliott wave daily time frame</SelectItem></SelectContent>
        </Select>
      </div>
      <ElliottDailyScanner />
    </div>
  );

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm uppercase tracking-wide text-gold">High-Probability Multi-Timeframe Scanner</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Chart patterns + Elliott Waves on real Fyers candles (5M · 15M · 1H · 4H · Daily · Weekly). Only setups with R:R ≥ 1:{minRR} are actionable.</p>
            </div>
            {connected ? <Badge className="bg-bull text-primary-foreground">Fyers connected</Badge> : (
              <Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />Connect Fyers</a></Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {([["index", `Indices (${HP_INDICES.length})`], ["fno", `F&O stocks (${HP_FNO.length})`], ["other", "Non-F&O"], ["nse", `All NSE listed (${NSE_ALL.length})`]] as [Uni, string][]).map(([k, l]) => (
              <Button key={k} size="sm" variant={unis[k] ? "default" : "outline"} className={unis[k] ? "bg-gold text-primary-foreground hover:bg-gold/90" : ""} onClick={() => setUnis(p => ({ ...p, [k]: !p[k] }))}>{l}</Button>
            ))}
            {unis.other && (
              <Select value={String(otherSize)} onValueChange={v => setOtherSize(Number(v))}>
                <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
                <SelectContent>{[100, 250, HP_OTHER.length].map(n => <SelectItem key={n} value={String(n)}>{n === HP_OTHER.length ? `Max available (${n})` : `Top ${n}`}</SelectItem>)}</SelectContent>
              </Select>
            )}
            {unis.nse && (
              <Select value={String(nseSize)} onValueChange={v => setNseSize(Number(v))}>
                <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
                <SelectContent>{[250, 500, 1000, NSE_ALL.length].map(n => <SelectItem key={n} value={String(n)}>{n === NSE_ALL.length ? `All ${n} (very slow)` : `First ${n}`}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Select value={style} onValueChange={v => setStyle(v as StyleSel)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="intraday">Intraday (5M → 15M → 1H)</SelectItem>
                <SelectItem value="swing">Swing (15M → 1H → 4H → D)</SelectItem>
                <SelectItem value="positional">Positional (4H → D → W)</SelectItem>
                <SelectItem value="all">All styles</SelectItem>
              </SelectContent>
            </Select>
            <Select value={cat} onValueChange={v => setCat(v as typeof cat)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Patterns + Elliott</SelectItem><SelectItem value="pattern">A — Chart patterns</SelectItem><SelectItem value="elliott">B — Elliott waves</SelectItem><SelectItem value="ewd">C — Elliott wave daily time frame</SelectItem></SelectContent>
            </Select>
            <Select value={dir} onValueChange={v => setDir(v as typeof dir)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="both">Bullish + Bearish</SelectItem><SelectItem value="bull">Bullish only</SelectItem><SelectItem value="bear">Bearish only</SelectItem></SelectContent>
            </Select>
            <label className="flex items-center gap-2 rounded-md border border-border px-2 text-xs">Min R:R 1:<Input type="number" min={1} step={0.5} value={minRR} onChange={e => setMinRR(Math.max(1, Number(e.target.value) || 2))} className="h-8 border-0 p-0 font-mono" /></label>
            <Button onClick={run} disabled={busy || !connected} className="h-10 bg-gold text-primary-foreground hover:bg-gold/90">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}{busy ? `Scanning ${prog.done}/${prog.total}` : "Scan / Refresh"}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">Full F&amp;O scans take several minutes (Fyers rate limits). Results appear as each batch finishes. Change filters anytime — no rescan needed.</p>
        </CardContent>
      </Card>

      {(setups.length > 0 || missing.length > 0) && (
        <div ref={ref} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {[
              ["Market bias", bulls === bears ? "Neutral" : bulls > bears ? "Bullish" : "Bearish", bulls > bears ? "text-bull" : bears > bulls ? "text-bear" : ""],
              ["Actionable", String(actionable.length), ""],
              ["High-confluence", String(count(s => s.quality === "HIGH-CONFLUENCE")), "text-bull"],
              ["Chart patterns", String(count(s => s.category === "pattern")), ""],
              ["Elliott waves", String(count(s => s.category === "elliott")), ""],
              ["Wave 3 alerts", String(count(s => s.setup.startsWith("Wave 3"))), "text-gold"],
              ["Breakouts", String(count(s => s.direction === "bull" && s.timing !== "FORMING")), "text-bull"],
              ["Breakdowns", String(count(s => s.direction === "bear" && s.timing !== "FORMING")), "text-bear"],
            ].map(([l, v, t]) => (
              <div key={l} className="rounded-md border border-border bg-panel p-2">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{l}</div>
                <div className={`font-mono text-sm font-semibold ${t}`}>{v}</div>
              </div>
            ))}
          </div>

          <Card className="bg-panel border-border">
            <CardHeader className="flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm uppercase tracking-wide text-gold">Top opportunities ({actionable.length})</CardTitle>
              <ExportButtons targetRef={ref} rows={rows} filename="high-prob-setups" />
            </CardHeader>
            <CardContent>
              <SetupTable list={actionable} onOpen={setOpen} />
              {!actionable.length && <p className="py-6 text-center text-xs text-muted-foreground">No setup meets the confirmation and R:R rules right now. No forced trades.</p>}
            </CardContent>
          </Card>

          <Card className="bg-panel border-border">
            <CardHeader className="flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm uppercase tracking-wide text-muted-foreground">Rejected ({rejected.length}) · Data unavailable ({missing.length})</CardTitle>
              <Button size="sm" variant="outline" onClick={() => setShowRejected(v => !v)}>{showRejected ? "Hide" : "Show"}</Button>
            </CardHeader>
            {showRejected && (
              <CardContent className="space-y-3">
                <SetupTable list={rejected} onOpen={setOpen} />
                {missing.length > 0 && <ul className="space-y-0.5 font-mono text-[11px] text-muted-foreground">{missing.map((m, i) => <li key={i}>{m.symbol}: {m.reason}</li>)}</ul>}
              </CardContent>
            )}
          </Card>
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">Educational analysis only — not investment advice. Patterns and wave counts are probabilistic; no setup is guaranteed. Always use your own stop-loss and position sizing.</p>

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {open && <Detail s={open} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const QR = { "HIGH-CONFLUENCE": 4, CONFIRMED: 3, DEVELOPING: 2, WATCHLIST: 1, REJECTED: 0 } as const;
const qr = (s: HpSetup) => QR[s.quality];

function SetupTable({ list, onOpen }: { list: HpSetup[]; onOpen: (s: HpSetup) => void }) {
  if (!list.length) return null;
  return (
    <div className="max-h-[560px] overflow-auto rounded-md border border-border">
      <table className="w-full min-w-[1100px] text-xs">
        <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr>{["#", "Symbol", "Dir", "Setup", "TF", "Price", "Entry", "Stop", "T1", "T2", "R:R", "RSI W/D", "Vol", "Quality", "Timing", "Score"].map(h => <th key={h} className="px-2 py-2 text-left">{h}</th>)}</tr>
        </thead>
        <tbody>
          {list.map((s, i) => (
            <tr key={`${s.symbol}-${s.style}-${s.category}-${s.direction}-${i}`} onClick={() => onOpen(s)} className="cursor-pointer border-t border-border hover:bg-muted/40">
              <td className="px-2 py-1.5 font-mono">{i + 1}</td>
              <td className="px-2 py-1.5 font-mono font-semibold">{s.symbol}<div className="text-[10px] font-normal text-muted-foreground">{s.universe === "index" ? "Index" : isFnoStock(s.symbol) ? "F&O" : "Non-F&O"} · {s.style}</div></td>
              <td className="px-2 py-1.5">{s.direction === "bull" ? <TrendingUp className="h-4 w-4 text-bull" /> : <TrendingDown className="h-4 w-4 text-bear" />}</td>
              <td className="px-2 py-1.5">{s.setup}{s.wave && <div className="text-[10px] text-muted-foreground">{s.wave}</div>}</td>
              <td className="px-2 py-1.5 text-[10px] text-muted-foreground">{s.timeframe}</td>
              <td className="px-2 py-1.5 font-mono">{fmt(s.price)}</td>
              <td className="px-2 py-1.5 font-mono">{fmt(s.entry)}</td>
              <td className="px-2 py-1.5 font-mono text-bear">{fmt(s.stop)}</td>
              <td className="px-2 py-1.5 font-mono text-bull">{fmt(s.t1)}</td>
              <td className="px-2 py-1.5 font-mono text-bull">{fmt(s.t2)}</td>
              <td className={`px-2 py-1.5 font-mono font-semibold ${s.rr >= 3 ? "text-bull" : s.rr >= 2 ? "text-gold" : "text-bear"}`}>1:{s.rr}</td>
              <td className="px-2 py-1.5 font-mono">{fmt(s.rsi.w)} / {fmt(s.rsi.d)}</td>
              <td className="px-2 py-1.5 font-mono">{s.relVol == null ? "N/A" : `${s.relVol}×`}</td>
              <td className="px-2 py-1.5"><Badge variant="outline" className={`text-[10px] ${qTone[s.quality]}`}>{s.quality}</Badge></td>
              <td className="px-2 py-1.5 text-[10px]">{s.timing}</td>
              <td className="px-2 py-1.5 font-mono font-semibold">{s.score}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Detail({ s }: { s: HpSetup }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2 font-mono">
          {s.symbol} · {s.setup}
          <Badge variant="outline" className={qTone[s.quality]}>{s.quality}</Badge>
          <Badge variant="outline">{s.timing}</Badge>
        </DialogTitle>
      </DialogHeader>
      <HpPoster s={s} />
      {s.elliott && <ElliottGuidePanel s={s} />}
      <Chart s={s} />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {[["Entry", s.entry], ["Stop", s.stop], ["T1", s.t1], ["T2", s.t2], ["T3", s.t3], ["R:R", null]].map(([l, v]) => (
          <div key={l as string} className="rounded-md border border-border p-2">
            <div className="text-[10px] uppercase text-muted-foreground">{l}</div>
            <div className="font-mono text-sm font-semibold">{l === "R:R" ? `1:${s.rr}` : fmt(v as number)}</div>
          </div>
        ))}
      </div>
      <div className="font-mono text-[11px] text-muted-foreground">
        RSI — W {fmt(s.rsi.w)} · D {fmt(s.rsi.d)} · 4H {fmt(s.rsi.h4)} · 1H {fmt(s.rsi.h1)} · 15M {fmt(s.rsi.m15)} · 5M {fmt(s.rsi.m5)} · Vol {s.relVol == null ? "N/A" : `${s.relVol}×`}
      </div>
      <div className="font-mono text-[11px] text-muted-foreground">
        Pattern-TF RSI {fmt(s.rsiBase)} · EMA 20 {fmt(s.ema.e20)} · 50 {fmt(s.ema.e50)} · 200 {fmt(s.ema.e200)} ({s.direction === "bull" ? "price above = bull" : "price below = bear"})
      </div>
      <div className="font-mono text-[11px] text-muted-foreground">
        Bollinger — 15M {s.bb["15m"]?.state ?? "—"} · 1H {s.bb["1h"]?.state ?? "—"} · Daily {s.bb.d?.state ?? "—"}
      </div>
      {s.rejectReason && <p className="text-xs font-semibold text-bear">{s.rejectReason}</p>}
      <div>
        <div className="mb-1 text-[10px] uppercase tracking-wide text-gold">Why this setup — score {s.score}/100</div>
        <table className="w-full text-xs">
          <tbody>{s.breakdown.map(b => (
            <tr key={b.k} className="border-t border-border"><td className="py-1 pr-2 font-semibold">{b.k}</td><td className="py-1 pr-2 font-mono">{b.pts}/{b.max}</td><td className="py-1 text-muted-foreground">{b.why}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <ul className="space-y-0.5 text-xs">{s.confirmations.map((c, i) => <li key={i}>✓ {c}</li>)}</ul>
      <p className="text-xs"><span className="font-semibold text-bear">Invalidation:</span> {s.invalidation}</p>
    </>
  );
}

function ElliottGuidePanel({ s }: { s: HpSetup }) {
  const e = s.elliott;
  if (!e) return null;
  const activePoint = e.sequence === "wave3" ? "2" : "4";
  const nextWave = e.sequence === "wave3" ? "3" : "5";
  return (
    <section className="border-y border-border py-3 text-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-gold">Elliott Wave map · probable count</div>
          <p className="mt-1 text-muted-foreground">Confirmed pivots from completed {s.chartTf} candles. It is a rules-based interpretation, not a certainty.</p>
        </div>
        <Badge variant="outline">{e.triggerKind === "early" ? "Early confirmation" : "Classic confirmation"}</Badge>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {e.points.map((point, index) => (
          <div key={point.label} className={`border-l-2 pl-2 ${point.label === activePoint ? "border-gold" : "border-border"}`}>
            <div className="text-[10px] uppercase text-muted-foreground">Point {point.label}</div>
            <div className="font-mono font-semibold">₹{fmt(point.price)}</div>
            <div className="text-[10px] text-muted-foreground">{index === 0 ? "Wave 1 starts" : `Wave ${point.label} completes`}</div>
            <div className="text-[10px] text-muted-foreground">{new Date(point.time).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <div className="text-[10px] uppercase text-muted-foreground">Why the count is valid</div>
          <ul className="mt-1 space-y-1">{e.rules.map(rule => <li key={rule}>✓ {rule}</li>)}</ul>
        </div>
        <div>
          <div className="text-[10px] uppercase text-muted-foreground">What to do now</div>
          <p className="mt-1 font-semibold">Proposed Wave {nextWave} trigger: ₹{fmt(e.trigger)}</p>
          <p className="mt-1 text-muted-foreground">{e.confirmation}</p>
          <p className="mt-2">{s.guidance}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[["Retracement", `${e.retracementPct}%`], ["Valid zone", e.validRetracement], ["Stop", `₹${fmt(s.stop)}`], ["Target 1", `₹${fmt(s.t1)}`], ["R:R", `1:${s.rr}`]].map(([label, value]) => (
          <div key={label} className="border-t border-border pt-2"><div className="text-[10px] uppercase text-muted-foreground">{label}</div><div className="font-mono font-semibold">{value}</div></div>
        ))}
      </div>
    </section>
  );
}

/** Suggested next entry: stop-entry while forming, near-entry when fresh, pullback limit when extended. */
function HpPoster({ s }: { s: HpSetup }) {
  const bull = s.direction === "bull", sg = bull ? 1 : -1;
  const off = (s.price - s.entry) * sg; // >0 = price already past entry
  let type: string, note: string, entry = s.entry;
  if (s.timing === "FORMING") {
    type = bull ? "Buy-stop above" : "Sell-stop below";
    note = `Enter only if a ${s.timeframe} candle closes ${bull ? "above" : "below"} ${fmt(s.entry)}.`;
  } else if (Math.abs(off) <= s.price * 0.005) {
    type = bull ? "Buy near" : "Sell near";
    note = `Price is still close to the entry level; zone ${fmt(Math.min(s.entry, s.price))} – ${fmt(Math.max(s.entry, s.price))}.`;
  } else if (off > 0) {
    type = bull ? "Buy limit on pullback" : "Sell limit on bounce";
    note = "Price has moved past the entry — place a limit at the breakout level instead of chasing.";
  } else {
    type = bull ? "Buy-stop above" : "Sell-stop below";
    note = `Price has not reached the entry yet; trigger only on a close ${bull ? "above" : "below"} ${fmt(s.entry)}.`;
  }
  const risk = Math.abs(entry - s.stop) || null;
  const rr = (t: number) => risk ? +((Math.abs(t - entry) / risk).toFixed(2)) : null;
  return (
    <TradePoster d={{
      module: "High-Prob Setups", symbol: s.symbol, subtitle: `${s.setup}${s.wave ? ` · ${s.wave}` : ""} · ${s.timeframe}`,
      direction: s.direction, badge: s.timing, score: s.score, grade: s.quality,
      entry, entryType: type, entryNote: note, stop: s.stop, t1: s.t1, t2: s.t2, t3: s.t3,
      risk, rr1: rr(s.t1), rr2: rr(s.t2), current: s.price, trigger: s.entry,
      stats: s.elliott ? [["Point 0", fmt(s.elliott.points.find(p => p.label === "0")?.price)], ["Point 1", fmt(s.elliott.points.find(p => p.label === "1")?.price)], ["Point 2", fmt(s.elliott.points.find(p => p.label === "2")?.price)], ["W2 retrace", `${s.elliott.retracementPct}%`]] : [["RSI D", fmt(s.rsi.d)], ["RSI W", fmt(s.rsi.w)], ["Vol ×", s.relVol == null ? "N/A" : String(s.relVol)], ["R:R", `1:${s.rr}`]],
      invalidates: s.invalidation, candleAt: Date.now(), filename: `${s.symbol}-hp-plan`,
      chart: s.elliott ? {
        candles: (() => {
          const firstPoint = Math.min(...s.elliott.points.map(point => point.time));
          const firstIndex = s.chart.findIndex(candle => candle.t >= firstPoint);
          return s.chart.slice(Math.max(0, firstIndex < 0 ? s.chart.length - 52 : firstIndex - 4));
        })(),
        timeframe: s.chartTf,
        points: s.elliott.points,
        nextWave: s.elliott.sequence === "wave3" ? "Wave 3" : "Wave 5",
        confidence: s.score,
      } : undefined,
    }} />
  );
}

function Chart({ s }: { s: HpSetup }) {
  const W = 700, Hh = 280, P = 8, c = s.chart;
  if (!c.length) return null;
  const ys = [...c.flatMap(x => [x.h, x.l]), ...s.lines.map(l => l.y)];
  const hi = Math.max(...ys), lo = Math.min(...ys);
  const y = (v: number) => P + ((hi - v) / (hi - lo || 1)) * (Hh - 2 * P);
  const bw = (W - 60) / c.length;
  const xForTime = (time: number) => {
    const index = c.findIndex(bar => bar.t === time);
    return index < 0 ? null : index * bw + bw / 2;
  };
  const col = { level: "var(--gold)", entry: "var(--foreground)", stop: "var(--bear)", target: "var(--bull)" } as const;
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} className="w-full rounded-md border border-border bg-background">
      {c.map((k, i) => {
        const x = i * bw + bw / 2, up = k.c >= k.o;
        return (
          <g key={i} stroke={up ? "var(--bull)" : "var(--bear)"} fill={up ? "var(--bull)" : "var(--bear)"}>
            <line x1={x} x2={x} y1={y(k.h)} y2={y(k.l)} />
            <rect x={x - bw * 0.35} width={bw * 0.7} y={y(Math.max(k.o, k.c))} height={Math.max(1, Math.abs(y(k.o) - y(k.c)))} />
          </g>
        );
      })}
      {s.lines.map(l => (
        <g key={l.label}>
          <line x1={0} x2={W - 60} y1={y(l.y)} y2={y(l.y)} stroke={col[l.kind]} strokeDasharray="4 3" strokeWidth={1} />
          <text x={W - 56} y={y(l.y) + 3} fontSize={10} fill={col[l.kind]}>{l.label} {fmt(l.y)}</text>
        </g>
      ))}
      {s.elliott && (
        <g>
          <polyline
            points={s.elliott.points.map(point => { const x = xForTime(point.time); return x == null ? null : `${x},${y(point.price)}`; }).filter((point): point is string => point != null).join(" ")}
            fill="none" stroke="var(--gold)" strokeWidth={2} strokeDasharray="5 3"
          />
          {s.elliott.points.map(point => {
            const x = xForTime(point.time); if (x == null) return null;
            return <g key={point.label}><circle cx={x} cy={y(point.price)} r={8} fill="var(--background)" stroke="var(--gold)" strokeWidth={2} /><text x={x} y={y(point.price) + 3} textAnchor="middle" fontSize={9} fontWeight={700} fill="var(--gold)">{point.label}</text></g>;
          })}
        </g>
      )}
      <text x={4} y={12} fontSize={10} fill="var(--muted-foreground)">{s.chartTf} · last {c.length} completed bars</text>
    </svg>
  );
}
