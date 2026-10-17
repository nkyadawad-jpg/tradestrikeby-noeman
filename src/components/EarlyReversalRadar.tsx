import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Plug, Square, Bell, Trash2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { scanErr, type ErrResult } from "@/lib/err.functions";
import { fyersStatus } from "@/lib/obo.functions";
import { FNO_STOCKS, isFnoStock } from "@/lib/fno-universe";
import { PA_UNIVERSE_500 } from "@/lib/pa-universe";
import { NSE_ALL } from "@/lib/nse-all";
import { HP_INDICES, HP_INDEX_CODES } from "@/lib/hp.functions";
import { summarize, ERR_DEFAULTS, type ErrSetup, type Stage } from "@/lib/err-scan";
import { readErrAlerts, readErrMemory, deleteErrMemo, clearErrAlerts, updateErrMemory, type ErrAlert, type ErrMemo } from "@/lib/err-memory";
import { ExportButtons } from "@/components/ExportButtons";
import { SaveToSticky } from "@/components/SaveToSticky";

const STOCKS = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500, ...NSE_ALL]));
const ist = (t: number) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const tone = (s: Stage) => s === "TRIGGER HELD" || s === "STRUCTURE TRIGGERED" ? "text-gold border-gold/50" : s === "REVERSAL WATCH" ? "text-bull border-bull/50" : s === "INVALIDATED" || s === "EXPIRED" ? "text-muted-foreground border-border" : "text-foreground border-border";

type Row = { r: ErrResult; s: ErrSetup };

export function EarlyReversalRadar() {
  const scan = useServerFn(scanErr), status = useServerFn(fyersStatus);
  const [connected, setConnected] = useState(false);
  const [mode, setMode] = useState<"positional" | "intraday">("positional");
  const [uni, setUni] = useState("fno");
  const [results, setResults] = useState<ErrResult[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [prog, setProg] = useState(0), [total, setTotal] = useState(0);
  const stop = useRef(false);
  const [q, setQ] = useState(""), [dirF, setDirF] = useState("all"), [kindF, setKindF] = useState("all"), [minScore, setMinScore] = useState(0);
  const cfg = ERR_DEFAULTS;
  const [scanQ, setScanQ] = useState("");
  const [open, setOpen] = useState<Row | null>(null);
  const [mem, setMem] = useState<ErrMemo[]>([]), [alerts, setAlerts] = useState<ErrAlert[]>([]);
  const tableRef = useRef<HTMLDivElement>(null), cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => { void status().then(s => setConnected(s.connected)).catch(() => {}); setMem(readErrMemory()); setAlerts(readErrAlerts()); }, [status]);

  const list = useMemo(() => {
    const idx = HP_INDICES.flatMap((x, i) => { const symbol = HP_INDEX_CODES[i]; return symbol ? [{ symbol, kind: "Index" as const, fy: x.fy }] : []; });
    const st = (n: number) => STOCKS.slice(0, n).map(s => ({ symbol: s, kind: isFnoStock(s) ? "F&O" as const : "Non-F&O" as const }));
    const selected = uni === "idx" ? idx : uni === "fno" ? FNO_STOCKS.map(s => ({ symbol: s, kind: "F&O" as const })) : st(+uni);
    const wanted = scanQ.trim().toUpperCase();
    return wanted ? selected.filter(x => x.symbol.includes(wanted)) : selected;
  }, [uni, scanQ]);

  async function run() {
    setBusy(true); stop.current = false; setResults([]); setFailed([]); setProg(0); setTotal(list.length);
    const out: ErrResult[] = [], bad: string[] = [];
    for (let i = 0; i < list.length && !stop.current; i += 6) {
      try {
        const r = await scan({ data: { items: list.slice(i, i + 6), mode, rsiLen: cfg.rsiLen, volLen: cfg.volLen, validity: cfg.validity, ...cfg.bands } });
        if (r.error) { toast.error(r.error); if (!out.length) setConnected(false); break; }
        out.push(...r.results); bad.push(...r.failed); setResults([...out]); setFailed([...bad]);
      } catch { bad.push(...list.slice(i, i + 6).map(x => `${x.symbol}: request failed`)); }
      setProg(Math.min(list.length, i + 6));
    }
    const fresh = updateErrMemory(out, cfg.bands.warn);
    setMem(readErrMemory()); setAlerts(readErrAlerts());
    if (fresh.length) toast.info(`${fresh.length} new reversal alert${fresh.length > 1 ? "s" : ""}`);
    setBusy(false);
  }

  const rows: Row[] = useMemo(() => results.flatMap(r => [r.bull, r.bear].map(s => ({ r, s })))
    .filter(({ r, s }) => s.stage !== "NONE" && s.score >= minScore)
    .filter(({ r }) => !q || r.symbol.includes(q.toUpperCase()))
    .filter(({ s }) => dirF === "all" || s.dir === dirF)
    .filter(({ r }) => kindF === "all" || r.kind === kindF)
    .sort((a, b) => b.s.score - a.s.score), [results, minScore, q, dirF, kindF]);
  const by = (f: (x: Row) => boolean) => rows.filter(f);
  const views: [string, string, Row[]][] = [
    ["bull", "Bullish candidates", by(x => x.s.dir === "BULL" && !["INVALIDATED", "EXPIRED"].includes(x.s.stage))],
    ["bear", "Bearish candidates", by(x => x.s.dir === "BEAR" && !["INVALIDATED", "EXPIRED"].includes(x.s.stage))],
    ["warn", "Early warnings", by(x => x.s.stage === "EARLY WARNING")],
    ["watch", "Reversal watch", by(x => x.s.stage === "REVERSAL WATCH")],
    ["trig", "Structure triggers", by(x => x.s.stage === "STRUCTURE TRIGGERED" || x.s.stage === "TRIGGER HELD")],
    ["dead", "Invalidated / expired", by(x => x.s.stage === "INVALIDATED" || x.s.stage === "EXPIRED")],
  ];
  const exportRows = (rs: Row[] = rows) => rs.map(({ r, s }) => ({
    Symbol: r.symbol, Type: r.kind, Timeframe: `${r.tf} (context ${r.htfTf})`, Direction: s.dir, Stage: s.stage, Score: s.score, Band: s.band,
    "Divergence": s.divergence, "Weakening momentum": s.weakening, Exhaustion: s.exhaustion, "EMA reversal crossover": s.emaPending ? "Pending" : "Occurred — not proof of trend reversal", "EMA 20": s.ema20, "EMA 50": s.ema50, "Trigger timeframe": s.triggerTf, "Trigger time": s.triggerTime ? ist(s.triggerTime) : "", "Trigger before EMA": s.triggerBeforeEma ?? "",
    "Bull score": r.bull.score, "Bear score": r.bear.score, Trend: r.trend, Close: r.close, LTP: r.ltp ?? "", Trigger: s.trigger, Invalidation: s.invalidation,
    "Data time": ist(r.dataTime), "First seen": s.firstSeen ? ist(s.firstSeen) : "", Completeness: `${r.completeness}%`, MTF: s.mtf,
    Evidence: s.components.flatMap(c => c.evidence).join(" | "), Missing: s.components.flatMap(c => c.missing).join(" | "),
  }));
  const agg = (dir: "bull" | "bear") => {
    const rs = results.map(r => r.replay[dir]).filter(x => x.signals);
    const n = rs.reduce((a, x) => a + x.signals, 0), hits = rs.reduce((a, x) => a + x.hits, 0);
    const w = (k: "avgRet" | "avgMfe" | "avgMae") => (n ? rs.reduce((a, x) => a + x[k] * x.signals, 0) / n : 0);
    const s = summarize([], [], [], 0, cfg.validity);
    return { ...s, signals: n, hits, avgRet: +w("avgRet").toFixed(2), avgMfe: +w("avgMfe").toFixed(2), avgMae: +w("avgMae").toFixed(2), ci: n ? wil(hits, n) : [0, 0], trig: n ? Math.round(rs.reduce((a, x) => a + x.triggeredPct * x.signals, 0) / n) : 0 };
  };

  return (
    <div className="space-y-4">
      <Card className="border-border bg-panel">
        <CardHeader className="pb-2"><CardTitle className="text-base">Early Reversal Radar</CardTitle>
          <p className="text-xs text-muted-foreground">Divergence + weakening momentum → exhaustion watch → lower-timeframe structure trigger. Possible reversal, not a confirmed change of trend.</p></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Mode"><Select value={mode} onValueChange={v => setMode(v as typeof mode)}><SelectTrigger className="h-9 w-full sm:w-72"><SelectValue /></SelectTrigger><SelectContent>
              <SelectItem value="positional">Positional · Daily / 1H trigger / Weekly</SelectItem><SelectItem value="intraday">Intraday · 15m / 5m trigger / 1H</SelectItem></SelectContent></Select></Field>
            <Field label="Universe"><Select value={uni} onValueChange={setUni}><SelectTrigger className="h-9 w-52"><SelectValue /></SelectTrigger><SelectContent>
              <SelectItem value="idx">All Indices ({HP_INDICES.length})</SelectItem><SelectItem value="fno">F&O Stocks ({FNO_STOCKS.length})</SelectItem>
              <SelectItem value="250">250 Stocks</SelectItem><SelectItem value="500">500 Stocks</SelectItem><SelectItem value="1000">1,000 Stocks</SelectItem></SelectContent></Select></Field>
            <Field label="Stock / index (optional)"><Input aria-label="Stock or index to scan" placeholder="e.g. RELIANCE or NIFTY" className="h-9 w-52" value={scanQ} onChange={e => setScanQ(e.target.value)} /></Field>
            {busy ? <Button variant="outline" className="h-9" onClick={() => { stop.current = true; }}><Square className="mr-1.5 h-4 w-4" />Stop</Button>
              : <Button className="h-9" disabled={!list.length} onClick={() => void run()}>Scan {list.length}</Button>}
            <Button asChild variant="outline" className="h-9"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect Fyers" : "Connect Fyers"}</a></Button>
          </div>
          {busy && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Scanning {prog}/{total} · completed candles only</p>}
          {failed.length > 0 && <p className="text-xs text-muted-foreground">{failed.length} skipped (missing / insufficient history — never filled with demo data).</p>}
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <Input placeholder="Search symbol" className="h-8 w-40" value={q} onChange={e => setQ(e.target.value)} />
            <Select value={dirF} onValueChange={setDirF}><SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Both directions</SelectItem><SelectItem value="BULL">Bullish</SelectItem><SelectItem value="BEAR">Bearish</SelectItem></SelectContent></Select>
            <Select value={kindF} onValueChange={setKindF}><SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="F&O">F&O</SelectItem><SelectItem value="Non-F&O">Non-F&O</SelectItem><SelectItem value="Index">Index</SelectItem></SelectContent></Select>
            <Field label="Min score"><Input type="number" className="h-8 w-20" value={minScore} onChange={e => setMinScore(+e.target.value || 0)} /></Field>
            <ExportButtons targetRef={tableRef} rows={() => exportRows()} filename="early-reversal-radar" sheet="Early Reversal Radar" className="ml-auto" />
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="warn">
        <TabsList className="flex h-auto flex-wrap justify-start">
          {views.map(([k, l, rs]) => <TabsTrigger key={k} value={k} className="text-xs">{l} ({rs.length})</TabsTrigger>)}
          <TabsTrigger value="mem" className="text-xs">Memory ({mem.length})</TabsTrigger>
          <TabsTrigger value="alerts" className="text-xs"><Bell className="mr-1 h-3 w-3" />Alerts ({alerts.length})</TabsTrigger>
          <TabsTrigger value="val" className="text-xs">Validation</TabsTrigger>
        </TabsList>
        <div ref={tableRef}>
          {views.map(([k, , rs]) => <TabsContent key={k} value={k}><ResultTable rows={rs} onOpen={setOpen} /></TabsContent>)}
        </div>
        <TabsContent value="mem">
          <Card className="border-border bg-panel"><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>Symbol</TableHead><TableHead>Dir</TableHead><TableHead>TF</TableHead><TableHead>Stage</TableHead><TableHead>Score</TableHead><TableHead>Trigger / Invalid</TableHead><TableHead>First seen</TableHead><TableHead>Stage history</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{mem.length ? mem.slice().reverse().map(m => <TableRow key={m.key}><TableCell className="font-medium">{m.symbol}</TableCell><TableCell className={m.dir === "BULL" ? "text-bull" : "text-bear"}>{m.dir}</TableCell><TableCell>{m.tf}</TableCell><TableCell><Badge variant="outline" className={tone(m.stage)}>{m.stage}</Badge></TableCell><TableCell>{m.score}</TableCell><TableCell className="text-xs">{m.trigger} / {m.invalidation}</TableCell><TableCell className="text-xs">{ist(m.firstSeen)}</TableCell>
              <TableCell className="max-w-xs text-xs text-muted-foreground">{m.history.slice(-4).map(h => `${h.stage} ${h.score}`).join(" → ")}</TableCell>
              <TableCell><Button size="icon" variant="ghost" aria-label={`Remove ${m.symbol}`} onClick={() => { deleteErrMemo(m.key); setMem(readErrMemory()); }}><Trash2 className="h-4 w-4" /></Button></TableCell></TableRow>)
              : <TableRow><TableCell colSpan={9} className="text-center text-xs text-muted-foreground">Evidence-qualified warnings and watchlists are remembered on this device after each scan.</TableCell></TableRow>}</TableBody></Table></CardContent></Card>
        </TabsContent>
        <TabsContent value="alerts">
          <Card className="border-border bg-panel"><CardContent className="space-y-1 p-3 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">Alerts fire only on a new setup, a new stage, or a score rise of 15+. Same unchanged setup never re-alerts.</span><Button size="sm" variant="ghost" onClick={() => { clearErrAlerts(); setAlerts([]); }}>Clear</Button></div>
            {alerts.length ? alerts.map(a => <div key={a.id} className="flex flex-wrap gap-2 border-b border-border py-1"><span className="text-muted-foreground">{ist(a.at)}</span><b>{a.symbol}</b><span className={a.dir === "BULL" ? "text-bull" : "text-bear"}>{a.dir}</span><Badge variant="outline" className={tone(a.stage)}>{a.stage}</Badge><span>score {a.score}</span><span className="text-muted-foreground">{a.note} · candle {ist(a.dataTime)}</span></div>) : <p className="text-muted-foreground">No alerts yet.</p>}
          </CardContent></Card>
        </TabsContent>
        <TabsContent value="val">
          <Card className="border-border bg-panel"><CardContent className="space-y-2 p-3 text-xs">
            <p className="text-muted-foreground">Walk-forward replay on the scanned history: a signal requires divergence, weakening momentum and exhaustion with EMA crossover pending (10-bar cooldown), using only candles up to that bar. Outcome = return after {10} bars minus 0.1% costs. Small samples are not reliable; this is not a calibrated probability. Trigger percentages use a detection-timeframe swing proxy, not the new lower-timeframe trigger; this is not a trigger-strategy backtest.</p>
            {results.length ? (["bull", "bear"] as const).map(d => { const a = agg(d); return (
              <div key={d} className="grid grid-cols-2 gap-2 rounded border border-border p-2 sm:grid-cols-6"><b className={d === "bull" ? "text-bull" : "text-bear"}>{d === "bull" ? "Bullish" : "Bearish"} signals</b>
                <span>Signals: {a.signals}</span><span>Positive: {a.signals ? Math.round(a.hits / a.signals * 100) : 0}% (95% CI {a.ci[0]}–{a.ci[1]}%)</span><span>Avg return: {a.avgRet}%</span><span>Avg MFE / MAE: {a.avgMfe}% / {a.avgMae}%</span><span>Base-TF swing proxy: {a.trig}%</span></div>); })
              : <p>Run a scan to see replay statistics.</p>}
          </CardContent></Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
          {open && <>
            <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2">{open.r.symbol} · {open.s.dir === "BULL" ? "Bullish" : "Bearish"} reversal
              <ExportButtons targetRef={cardRef} rows={() => exportRows([open])} filename={`err-${open.r.symbol}`} className="ml-auto" />
              <span className="mr-6"><SaveToSticky snapshot={() => ({ module: "Early Reversal Radar", symbol: open.r.symbol, subtitle: `${open.s.stage} · ${open.r.tf}`, direction: open.s.dir === "BULL" ? "bull" : "bear", badge: open.s.band, score: open.s.score, grade: open.r.kind, current: open.r.ltp ?? open.r.close, entry: open.s.trigger ?? undefined, stop: open.s.invalidation, targets: [], invalidates: `Close beyond ${open.s.invalidation}`, stats: [["Bull / Bear score", `${open.r.bull.score} / ${open.r.bear.score}`], ["EMA crossover", open.s.emaPending ? "Pending" : "Occurred, not trend confirmation"], ["Trigger TF", open.s.triggerTf], ["Trend", open.r.trend], ["Completeness", `${open.r.completeness}%`]] })} /></span>
            </DialogTitle></DialogHeader>
            <Detail row={open} refEl={cardRef} />
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
function wil(k: number, n: number) { const z = 1.96, p = k / n, d = 1 + z * z / n, m = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return [Math.round((m - h) * 100), Math.round((m + h) * 100)]; }

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">{label}{children}</label>;
}

function ResultTable({ rows, onOpen }: { rows: Row[]; onOpen: (r: Row) => void }) {
  return (
    <Card className="border-border bg-panel"><CardContent className="overflow-x-auto p-0"><Table>
      <TableHeader><TableRow><TableHead>Symbol</TableHead><TableHead>Type</TableHead><TableHead>Price</TableHead><TableHead>Trend</TableHead><TableHead>Dir</TableHead><TableHead>Stage</TableHead><TableHead>Score</TableHead><TableHead>Bull / Bear</TableHead><TableHead>LTF trigger</TableHead><TableHead>EMA 20/50</TableHead><TableHead>Invalidation</TableHead><TableHead>MTF</TableHead><TableHead>Data</TableHead><TableHead>Candle</TableHead></TableRow></TableHeader>
      <TableBody>{rows.length ? rows.map(x => (
        <TableRow key={`${x.r.symbol}${x.s.dir}`} className="cursor-pointer" onClick={() => onOpen(x)}>
          <TableCell className="font-medium">{x.r.symbol}</TableCell><TableCell><Badge variant="outline" className="text-[10px]">{x.r.kind}</Badge></TableCell>
          <TableCell>{x.r.ltp ?? x.r.close}{x.r.ltpChg != null && <span className={`ml-1 text-[10px] ${x.r.ltpChg >= 0 ? "text-bull" : "text-bear"}`}>{x.r.ltpChg}%</span>}</TableCell>
          <TableCell>{x.r.trend}</TableCell><TableCell className={x.s.dir === "BULL" ? "text-bull" : "text-bear"}>{x.s.dir}</TableCell>
          <TableCell><Badge variant="outline" className={`text-[10px] ${tone(x.s.stage)}`}>{x.s.stage === "NONE" ? "—" : x.s.stage}</Badge></TableCell>
          <TableCell className="font-semibold">{x.s.score}</TableCell><TableCell className="text-xs">{x.r.bull.score} / {x.r.bear.score}</TableCell>
          <TableCell>{x.s.trigger ?? "Awaiting swing"}<span className="block text-[10px] text-muted-foreground">{x.s.triggerTf}{x.s.triggerBeforeEma !== null ? x.s.triggerBeforeEma ? " · before EMA" : " · after EMA" : ""}</span></TableCell><TableCell className="text-xs">{x.s.emaPending ? "Pending" : "Cross occurred"}</TableCell><TableCell>{x.s.invalidation}</TableCell>
          <TableCell className="max-w-[180px] truncate text-xs">{x.s.countertrend ? "Countertrend" : x.s.mtf}</TableCell>
          <TableCell className="text-xs">{x.r.completeness}%{x.r.stale && <span className="ml-1 text-bear">stale</span>}</TableCell>
          <TableCell className="text-[10px] text-muted-foreground">Closed · {ist(x.r.dataTime)}</TableCell>
        </TableRow>)) : <TableRow><TableCell colSpan={14} className="text-center text-xs text-muted-foreground">No setups in this view. Connect Fyers and press Scan.</TableCell></TableRow>}</TableBody>
    </Table></CardContent></Card>
  );
}

function Detail({ row: { r, s }, refEl }: { row: Row; refEl: React.RefObject<HTMLDivElement | null> }) {
  const other = s.dir === "BULL" ? r.bear : r.bull;
  return (
    <div ref={refEl} className="space-y-3 bg-background p-2 text-xs">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat k="Instrument" v={`${r.kind} · ${r.tf} (context ${r.htfTf})`} /><Stat k="Price / data time" v={`${r.ltp ?? r.close} · ${ist(r.dataTime)}`} />
        <Stat k="Stage / band" v={`${s.stage} · ${s.band}`} /><Stat k="Score (this / opposite)" v={`${s.score} / ${other.score}`} />
        <Stat k="Lower-timeframe trigger" v={s.trigger === null ? `${s.triggerTf}: awaiting confirmed swing` : `${s.triggerTf} close ${s.dir === "BULL" ? "above" : "below"} ${s.trigger}`} /><Stat k="Invalidation" v={`Close ${s.dir === "BULL" ? "below" : "above"} ${s.invalidation}`} />
        <Stat k="ADX · +DI / −DI" v={`${r.adx} · ${r.pdi} / ${r.mdi}`} /><Stat k="RSI · Rel. volume" v={`${r.rsi} · ${r.relVol ?? "n/a"}`} />
        <Stat k="Supports" v={r.supports.join(", ") || "—"} /><Stat k="Resistances" v={r.resistances.join(", ") || "—"} />
        <Stat k="First detected / updated" v={`${s.firstSeen ? ist(s.firstSeen) : "—"} / ${ist(s.updated)}`} /><Stat k="Data completeness" v={`${r.completeness}%${r.volumeAvailable ? "" : " · no volume"}${r.stale ? " · STALE" : ""}`} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat k="Divergence + weakening" v={`${s.divergence ? "Regular divergence" : "No fresh divergence"} · ${s.weakening ? "Momentum weakening" : "No current weakening"}`} />
        <Stat k="Exhaustion" v={s.exhaustion ? "Exhaustion evidence present" : "Awaiting exhaustion evidence"} />
        <Stat k="EMA 20 / 50" v={`${s.ema20} / ${s.ema50} · ${s.emaPending ? "Reversal crossover pending" : "Reversal cross occurred — not proof of trend change"}`} />
      </div>
      <p className="text-muted-foreground">{s.triggerTime ? `${s.triggerTf} structure break: ${ist(s.triggerTime)} · ${s.triggerBeforeEma ? "before" : "after"} EMA crossover.` : "No lower-timeframe structure trigger yet."} A held trigger confirms only local price follow-through, not a change of the higher-timeframe trend.</p>
      <MiniChart r={r} s={s} />
      {r.lowerChart.length > 0 && <><p className="font-semibold">{s.triggerTf} price structure · frozen swing trigger / invalidation</p><MiniChart r={{ ...r, chart: r.lowerChart, pivots: [], supports: [], resistances: [] }} s={s} /></>}
      {s.countertrend && <p className="flex items-center gap-1 text-gold"><AlertTriangle className="h-3.5 w-3.5" />Countertrend: higher timeframe still opposes this direction — early warning only, not a higher-timeframe reversal.</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {s.components.map(c => (
          <div key={c.key} className="rounded border border-border p-2">
            <div className="flex justify-between font-semibold"><span>{c.label}</span><span>{c.points} / {c.max}{!c.available && " · partial"}</span></div>
            <ul className="mt-1 list-disc pl-4">{c.evidence.map(e => <li key={e}>{e}</li>)}{c.missing.map(e => <li key={e} className="text-muted-foreground">Missing: {e}</li>)}{!c.evidence.length && !c.missing.length && <li className="text-muted-foreground">No evidence</li>}</ul>
          </div>))}
      </div>
      <div className="rounded border border-border p-2"><b>Elliott context</b> <span className="text-muted-foreground">(contextual only, never a trigger)</span><ul className="list-disc pl-4">{r.elliott.map(e => <li key={e}>{e}</li>)}</ul></div>
      <div className="rounded border border-border p-2"><b>Signal event log</b>
        {s.events.length ? s.events.map((e, i) => <div key={i} className="flex gap-2 border-b border-border py-0.5 last:border-0"><span className="text-muted-foreground">{ist(e.t)}</span><span className="font-semibold">{e.stage}</span><span>score {e.score}</span><span className="text-muted-foreground">{e.note}</span></div>) : <p className="text-muted-foreground">No stage reached within the validity window.</p>}</div>
      <p className="text-muted-foreground">All signals use completed candles only; swing points count only after confirmation. The score ranks evidence strength — it is not a probability and no reversal is guaranteed.</p>
    </div>
  );
}
const Stat = ({ k, v }: { k: string; v: string }) => <div className="rounded border border-border p-2"><div className="text-[10px] uppercase text-muted-foreground">{k}</div><div className="font-medium">{v}</div></div>;

function MiniChart({ r, s }: { r: ErrResult; s: ErrSetup }) {
  const c = r.chart, W = 900, H = 260, P = 8;
  const lv = [...(s.trigger === null ? [] : [s.trigger]), s.invalidation, ...r.supports, ...r.resistances];
  const hi = Math.max(...c.map(x => x.h), ...lv), lo = Math.min(...c.map(x => x.l), ...lv);
  const y = (p: number) => P + (hi - p) / (hi - lo || 1) * (H - 2 * P), bw = (W - 60) / c.length, x = (i: number) => i * bw + bw / 2;
  const line = (p: number, col: string, label: string) => <g key={label}><line x1={0} x2={W - 60} y1={y(p)} y2={y(p)} stroke={col} strokeDasharray="4 3" /><text x={W - 58} y={y(p) + 3} fontSize={9} fill={col}>{label} {p}</text></g>;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded border border-border bg-panel">
      {c.map((k, i) => { const up = k.c >= k.o, col = up ? "var(--bull)" : "var(--bear)"; return <g key={i}><line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} stroke={col} /><rect x={x(i) - bw * 0.35} width={bw * 0.7} y={y(Math.max(k.o, k.c))} height={Math.max(1, Math.abs(y(k.o) - y(k.c)))} fill={col} /></g>; })}
      {r.pivots.map((p, i) => <g key={i}><circle cx={x(p.i)} cy={y(p.p)} r={3} fill="var(--gold)" /><text x={x(p.i)} y={p.hi ? y(p.p) - 5 : y(p.p) + 11} fontSize={8} textAnchor="middle" fill="var(--gold)">{p.hi ? "SH" : "SL"}</text></g>)}
      {r.supports.map(p => line(p, "var(--bull)", "S"))}{r.resistances.map(p => line(p, "var(--bear)", "R"))}
      {s.trigger !== null && line(s.trigger, "var(--gold)", `${s.triggerTf} TRIGGER`)}{line(s.invalidation, "var(--muted-foreground)", "INVALID")}
    </svg>
  );
}
