import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plug, AlertTriangle, Square } from "lucide-react";
import { toast } from "sonner";
import { scanAdx, type AdxResult } from "@/lib/adx.functions";
import { fyersStatus } from "@/lib/obo.functions";
import { FNO_STOCKS } from "@/lib/fno-universe";
import { PA_UNIVERSE_500 } from "@/lib/pa-universe";
import { NSE_ALL } from "@/lib/nse-all";
import { HP_INDICES } from "@/lib/hp.functions";
import { ExportButtons } from "@/components/ExportButtons";
import { SaveToSticky } from "@/components/SaveToSticky";
import { ADX_MEMORY_MIN, clearAdxMemory, deleteAdxMemory, readAdxMemory, trackOf, updateAdxMemory, type AdxMemo } from "@/lib/adx-memory";
import { Trash2, Brain } from "lucide-react";

const FNO_SET = new Set<string>(FNO_STOCKS);
const UNIVERSE = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500, ...NSE_ALL]));
const SIZES = [
  { v: "idx", l: `All Indices (${HP_INDICES.length})`, n: HP_INDICES.length },
  { v: "fno", l: `${FNO_STOCKS.length} F&O Stocks`, n: FNO_SET.size },
  { v: "500", l: "500 Stocks", n: 500 }, { v: "1000", l: "1000 Stocks", n: 1000 },
  { v: "2000", l: "2000 Stocks", n: 2000 }, { v: "all", l: `All Available (${UNIVERSE.length})`, n: UNIVERSE.length },
];
const STATES = ["TREND STARTING", "TREND CONTINUING", "EXTREME TREND — DO NOT FADE", "EXHAUSTION WATCH", "POTENTIAL REVERSAL", "TRANSITION", "CHOPPY / NO TREND"];
const stateTone = (s: string) =>
  s.startsWith("TREND") ? "text-bull" : s.startsWith("EXTREME") ? "text-gold" : s.startsWith("EXHAUSTION") ? "text-gold" : s.startsWith("POTENTIAL") ? "text-bear" : "text-muted-foreground";
const arrow = (cur: number, prev: number) => (cur > prev ? "↑" : cur < prev ? "↓" : "→");
const ist = (t: number) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export function AdxSetup() {
  const scan = useServerFn(scanAdx), status = useServerFn(fyersStatus);
  const [connected, setConnected] = useState(false);
  const [size, setSize] = useState("fno");
  const [period, setPeriod] = useState(14);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [results, setResults] = useState<AdxResult[]>([]);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [fState, setFState] = useState("all");
  const [fDir, setFDir] = useState("all");
  const [fAlign, setFAlign] = useState(false);
  const [minScore, setMinScore] = useState(0);
  const [q, setQ] = useState("");
  const [fSeg, setFSeg] = useState("all");
  const [tab, setTab] = useState<"results" | "memory">("results");
  const [memory, setMemory] = useState<AdxMemo[]>([]);
  useEffect(() => { setMemory(readAdxMemory()); }, []);
  const [open, setOpen] = useState<AdxResult | null>(null);
  const stop = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null), cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  async function run() {
    const list: { symbol: string; fno: boolean; fy?: string }[] = size === "idx" ? HP_INDICES.map(x => ({ symbol: x.label, fno: true, fy: x.fy }))
      : (size === "fno" ? FNO_STOCKS.filter((s, i, a) => a.indexOf(s) === i) : UNIVERSE.slice(0, SIZES.find(s => s.v === size)!.n)).map(symbol => ({ symbol, fno: FNO_SET.has(symbol) }));
    stop.current = false; setBusy(true); setResults([]); setProgress({ done: 0, total: list.length, failed: 0 });
    let failed = 0; const acc: AdxResult[] = [];
    for (let i = 0; i < list.length && !stop.current; i += 8) {
      const items = list.slice(i, i + 8);
      try {
        const r = await scan({ data: { items, period } });
        if (r.error) { toast.error(r.error); if (/connect/i.test(r.error)) setConnected(false); acc.push(...r.results); if (r.results.length) setMemory(updateAdxMemory(r.results)); break; }
        acc.push(...r.results); failed += r.failed;
        if (r.results.length) setMemory(updateAdxMemory(r.results));
      } catch { failed += items.length; }
      setResults([...acc]); setProgress({ done: Math.min(i + 8, list.length), total: list.length, failed });
    }
    setRanAt(Date.now()); setBusy(false);
  }

  const view = useMemo(() => results
    .filter(r => fState === "all" || r.state === fState)
    .filter(r => fDir === "all" || r.direction === fDir)
    .filter(r => !fAlign || r.alignment.startsWith("STRONG"))
    .filter(r => r.alignmentScore >= minScore)
    .filter(r => !q || r.symbol.includes(q.toUpperCase()))
    .filter(r => fSeg === "all" || (fSeg === "idx" ? r.isIndex : fSeg === "fno" ? r.fno && !r.isIndex : !r.fno && !r.isIndex))
    .sort((a, b) => b.alignmentScore - a.alignmentScore), [results, fState, fDir, fAlign, minScore, q, fSeg]);
  const segCount = (k: string) => results.filter(r => k === "idx" ? r.isIndex : k === "fno" ? r.fno && !r.isIndex : !r.fno && !r.isIndex).length;

  const counts = useMemo(() => Object.fromEntries(STATES.map(s => [s, results.filter(r => r.state === s).length])), [results]);
  const rows = () => view.map(r => ({
    Stock: r.symbol, Segment: r.isIndex ? "Index" : r.fno ? "F&O" : "Non-F&O", LTP: r.ltp ?? r.close, "Day %": r.ltpChg,
    "Daily ADX": r.daily.adx, "Daily ADX slope": r.daily.slope, "Daily +DI": r.daily.plusDi, "Daily −DI": r.daily.minusDi, "Daily DI sep": r.daily.sep,
    "1H ADX": r.h1.adx, "1H slope": r.h1.slope, "1H +DI": r.h1.plusDi, "1H −DI": r.h1.minusDi,
    State: r.state, Setup: r.setup, Alignment: r.alignment, "Reversal stage": r.reversalLabel,
    "Alignment score": r.alignmentScore, "Trend strength score": r.strengthScore, Price: r.daily.price, Volume: r.daily.volume,
    "Data time (IST)": ist(r.dataTime), Reasons: r.reasons.join(" "),
  }));

  return (
    <div className="space-y-4">
      <Card className="border-border bg-panel">
        <CardHeader className="pb-3">
          <CardTitle className="text-lg text-gold">ADX Setup</CardTitle>
          <p className="text-sm text-muted-foreground">Measure the trend strength. Respect the trend. Identify exhaustion. Daily + 1-Hour only.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div><div className="mb-1 text-xs text-muted-foreground">Universe</div>
              <Select value={size} onValueChange={setSize} disabled={busy}><SelectTrigger className="h-9 w-52"><SelectValue /></SelectTrigger>
                <SelectContent>{SIZES.map(s => <SelectItem key={s.v} value={s.v}>{s.l}</SelectItem>)}</SelectContent></Select></div>
            <div><div className="mb-1 text-xs text-muted-foreground">ADX period (advanced)</div>
              <Input type="number" min={5} max={50} value={period} onChange={e => setPeriod(Math.max(5, Math.min(50, Number(e.target.value) || 14)))} className="h-9 w-24" disabled={busy} /></div>
            {busy ? <Button variant="outline" className="h-9" onClick={() => { stop.current = true; }}><Square className="mr-1.5 h-4 w-4" />Stop</Button>
              : <Button className="h-9" onClick={() => void run()}>SCAN ADX SETUPS</Button>}
            <Button asChild variant="outline" className="h-9"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect Fyers" : "Connect Fyers"}</a></Button>
            <Badge variant="outline" className={connected ? "text-bull" : "text-bear"}>{connected ? "Fyers connected" : "Fyers not connected"}</Badge>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <div className="flex items-start gap-2 rounded-md border border-gold/50 bg-gold/10 p-3 text-sm font-semibold text-gold"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />NEVER GO AGAINST A RISING ADX</div>
            <div className="flex items-start gap-2 rounded-md border border-bear/50 bg-bear/10 p-3 text-sm font-semibold text-bear"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />ADX &gt; 50 + ADX TURNS DOWN = EXHAUSTION / REVERSAL WATCH</div>
          </div>
          {progress.total > 0 && (
            <div className="text-xs text-muted-foreground">
              {busy && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />}Scanned {progress.done}/{progress.total} · {results.length} analysed · {progress.failed} unavailable
              {ranAt && !busy && <> · Completed {ist(ranAt)}</>}
              <div className="mt-1 h-1.5 w-full rounded bg-muted"><div className="h-1.5 rounded bg-gold" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex rounded-md border border-border bg-panel p-1 w-fit">
        <Button size="sm" variant={tab === "results" ? "secondary" : "ghost"} onClick={() => setTab("results")}>Scan results ({results.length})</Button>
        <Button size="sm" variant={tab === "memory" ? "secondary" : "ghost"} onClick={() => setTab("memory")}><Brain className="mr-1.5 h-4 w-4" />Memory — score or strength ≥ {ADX_MEMORY_MIN} ({memory.length})</Button>
      </div>

      {tab === "memory" && <AdxMemoryPanel memory={memory} setMemory={setMemory} />}

      {tab === "results" && results.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {STATES.map(s => (
            <button key={s} onClick={() => setFState(fState === s ? "all" : s)} className={`rounded-md border p-2 text-left ${fState === s ? "border-gold" : "border-border"} bg-panel`}>
              <div className={`text-[11px] font-semibold ${stateTone(s)}`}>{s}</div><div className="text-lg font-semibold text-foreground">{counts[s]}</div>
            </button>
          ))}
        </div>
      )}

      {tab === "results" && results.length > 0 && (
        <Card className="border-border bg-panel">
          <CardContent className="space-y-3 pt-4">
            <div className="flex flex-wrap items-end gap-2">
              <Input placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} className="h-9 w-40" />
              <div className="flex rounded-md border border-border bg-background p-0.5" aria-label="Segment filter">
                {([["all", "All", results.length], ["fno", "F&O", segCount("fno")], ["non", "Non-F&O", segCount("non")], ["idx", "Index", segCount("idx")]] as const).map(([k, l, n]) => (
                  <Button key={k} size="sm" variant={fSeg === k ? "secondary" : "ghost"} className="h-8 px-2.5 text-xs" aria-pressed={fSeg === k} onClick={() => setFSeg(k)}>{l} ({n})</Button>
                ))}
              </div>
              <Select value={fDir} onValueChange={setFDir}><SelectTrigger className="h-9 w-36"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">All directions</SelectItem><SelectItem value="BULL">Bullish (+DI)</SelectItem><SelectItem value="BEAR">Bearish (−DI)</SelectItem><SelectItem value="NEUTRAL">No trend</SelectItem></SelectContent></Select>
              <Select value={fState} onValueChange={setFState}><SelectTrigger className="h-9 w-56"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">All states</SelectItem>{STATES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
              <Button variant={fAlign ? "default" : "outline"} className="h-9" onClick={() => setFAlign(!fAlign)}>Daily + 1H aligned</Button>
              <div className="flex items-center gap-1 text-xs text-muted-foreground">Min score<Input type="number" value={minScore} onChange={e => setMinScore(Number(e.target.value) || 0)} className="h-9 w-20" /></div>
              <ExportButtons targetRef={tableRef} rows={rows} filename="adx-setup" sheet="ADX Setup" className="ml-auto" />
            </div>
            <div ref={tableRef} className="overflow-x-auto bg-panel">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Stock</TableHead><TableHead className="text-right">Price</TableHead><TableHead className="text-right">Daily ADX</TableHead><TableHead>Daily DI</TableHead>
                  <TableHead className="text-right">1H ADX</TableHead><TableHead>1H DI</TableHead><TableHead>ADX State</TableHead><TableHead>Setup</TableHead><TableHead>Alignment</TableHead>
                  <TableHead className="text-right">Score</TableHead><TableHead className="text-right">Strength</TableHead><TableHead>Data time</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {view.map(r => (
                    <TableRow key={r.symbol} className="cursor-pointer" onClick={() => setOpen(r)}>
                      <TableCell className="font-medium">{r.symbol} <Badge variant="outline" className="ml-1 text-[10px]">{r.isIndex ? "Index" : r.fno ? "F&O" : "Non-F&O"}</Badge></TableCell>
                      <TableCell className="text-right">{(r.ltp ?? r.close).toFixed(2)}{r.ltpChg != null && <span className={`ml-1 text-xs ${r.ltpChg >= 0 ? "text-bull" : "text-bear"}`}>{r.ltpChg.toFixed(2)}%</span>}</TableCell>
                      <TableCell className="text-right">{r.daily.adx}{arrow(r.daily.adx, r.daily.adxPrev)}</TableCell>
                      <TableCell className={r.daily.dir === "BULL" ? "text-bull" : "text-bear"}>{r.daily.dir === "BULL" ? "+DI" : "−DI"} {r.daily.plusDi}/{r.daily.minusDi}</TableCell>
                      <TableCell className="text-right">{r.h1.adx}{arrow(r.h1.adx, r.h1.adxPrev)}</TableCell>
                      <TableCell className={r.h1.dir === "BULL" ? "text-bull" : "text-bear"}>{r.h1.dir === "BULL" ? "+DI" : "−DI"} {r.h1.plusDi}/{r.h1.minusDi}</TableCell>
                      <TableCell className={`text-xs font-semibold ${stateTone(r.state)}`}>{r.state}<div className="font-normal text-muted-foreground">{r.daily.slope}</div></TableCell>
                      <TableCell className="text-xs">{r.setup}</TableCell>
                      <TableCell className="text-xs">{r.alignment}</TableCell>
                      <TableCell className="text-right font-semibold">{r.alignmentScore}</TableCell>
                      <TableCell className="text-right">{r.strengthScore}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{ist(r.dataTime)}</TableCell>
                    </TableRow>
                  ))}
                  {!view.length && <TableRow><TableCell colSpan={12} className="text-center text-sm text-muted-foreground">No stocks match these filters.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {open && <>
            <DialogHeader><DialogTitle className="flex items-center gap-2">{open.symbol} — ADX Setup
              <ExportButtons targetRef={cardRef} rows={() => rows().filter(x => x.Stock === open.symbol)} filename={`adx-${open.symbol}`} className="ml-auto" />
              <span className="mr-6"><SaveToSticky snapshot={() => ({ module: "ADX Setup", symbol: open.symbol, subtitle: `${open.setup} · ${open.alignment}`, direction: open.direction === "BEAR" ? "bear" : "bull", badge: open.state, score: open.alignmentScore, grade: open.isIndex ? "Index" : open.fno ? "F&O" : "Non-F&O", current: open.ltp ?? open.close, targets: [], invalidates: open.reversalStage ? open.reversalLabel : undefined, stats: [["Daily ADX", String(open.daily.adx)], ["+DI / −DI", `${open.daily.plusDi} / ${open.daily.minusDi}`], ["1H ADX", String(open.h1.adx)]] })} /></span></DialogTitle></DialogHeader>
            <div ref={cardRef} className="space-y-3 bg-background p-3">
              <div className="flex flex-wrap gap-2">
                <Badge className={stateTone(open.state)} variant="outline">{open.state}</Badge><Badge variant="outline">{open.setup}</Badge><Badge variant="outline">{open.alignment}</Badge>
              </div>
              {open.doNotFade && <div className="rounded-md border border-gold/50 bg-gold/10 p-3 text-sm"><b className="text-gold">⚠ DO NOT FADE THIS TREND</b><p className="text-muted-foreground">ADX remains strongly rising. A reversal should not be assumed until ADX loses strength and price/DI confirmation develops.</p></div>}
              {open.exhaustion && <div className="rounded-md border border-bear/50 bg-bear/10 p-3 text-sm"><b className="text-bear">⚠ EXHAUSTION — REVERSAL WATCH</b><p className="text-muted-foreground">Trend strength is weakening after an extreme ADX reading. Wait for price and DI confirmation before treating this as a reversal.</p></div>}
              <div className="grid gap-3 sm:grid-cols-2">
                {([["Daily", open.daily], ["1-Hour", open.h1]] as const).map(([l, t]) => (
                  <div key={l} className="rounded-md border border-border p-3 text-sm">
                    <div className="mb-1 font-semibold text-gold">{l}</div>
                    <div>ADX {t.adx} · {t.regime} · {t.slope}</div>
                    <div className="text-xs text-muted-foreground">Recent ADX: {t.adxHistory.join(" → ")}</div>
                    <div><span className="text-bull">+DI {t.plusDi}{t.plusRising ? "↑" : "↓"}</span> · <span className="text-bear">−DI {t.minusDi}{t.minusRising ? "↑" : "↓"}</span> · Sep {t.sep}</div>
                    {t.cross && <div className="text-xs">{t.cross === "BULL" ? "+DI crossed above −DI" : "−DI crossed above +DI"} (recent)</div>}
                    <div className="text-xs text-muted-foreground">Price {t.price} · Volume {t.volume} · Candle {ist(t.lastT)}</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div className="rounded-md border border-border p-2"><div className="text-xs text-muted-foreground">Alignment score</div><div className="text-lg font-semibold">{open.alignmentScore}</div></div>
                <div className="rounded-md border border-border p-2"><div className="text-xs text-muted-foreground">Trend strength score</div><div className="text-lg font-semibold">{open.strengthScore}</div></div>
                <div className="col-span-2 rounded-md border border-border p-2"><div className="text-xs text-muted-foreground">ADX reversal watch</div><div className="font-semibold">{open.reversalStage ? open.reversalLabel : "Not active (no ADX > 50 in recent bars)"}</div></div>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{open.reasons.map(x => <li key={x}>{x}</li>)}</ul>
              <p className="text-xs text-muted-foreground">Scores are analytical, not probabilities. Research only — confirm on the chart before any decision.</p>
            </div>
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AdxMemoryPanel({ memory, setMemory }: { memory: AdxMemo[]; setMemory: (m: AdxMemo[]) => void }) {
  const [seg, setSeg] = useState("all");
  const shown = memory.filter(m => seg === "all" || (seg === "idx" ? m.isIndex : seg === "fno" ? m.fno && !m.isIndex : !m.fno && !m.isIndex));
  const toneCls = (t: string) => (t === "bull" ? "text-bull" : t === "bear" ? "text-bear" : "text-gold");
  return (
    <Card className="border-border bg-panel">
      <CardContent className="space-y-3 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">Stocks whose alignment score or trend strength score reached {ADX_MEMORY_MIN} are kept here. Every new scan that includes them adds a fresh check, so you can see if the move continues. Saved on this device until you remove them.</p>
          <div className="flex rounded-md border border-border bg-background p-0.5">
            {[["all", "All"], ["fno", "F&O"], ["non", "Non-F&O"], ["idx", "Index"]].map(([k, l]) => <Button key={k} size="sm" variant={seg === k ? "secondary" : "ghost"} className="h-8 px-2.5 text-xs" onClick={() => setSeg(k)}>{l}</Button>)}
          </div>
          {memory.length > 0 && <Button size="sm" variant="outline" className="ml-auto text-bear" onClick={() => { if (confirm("Remove all stocks from ADX memory?")) setMemory(clearAdxMemory()); }}><Trash2 className="mr-1.5 h-4 w-4" />Clear all</Button>}
        </div>
        {!shown.length ? <p className="py-6 text-center text-sm text-muted-foreground">No stocks in memory yet. Run a scan — any stock whose score or strength reaches {ADX_MEMORY_MIN} is saved automatically.</p> : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Stock</TableHead><TableHead>First qualified</TableHead><TableHead className="text-right">Price then → now</TableHead><TableHead className="text-right">Move</TableHead>
                <TableHead>Direction then → now</TableHead><TableHead>ADX (prev → now)</TableHead><TableHead className="text-right">Score now</TableHead><TableHead>Tracking</TableHead><TableHead>Checks</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>{shown.map(m => { const t = trackOf(m); return (
                <TableRow key={m.symbol}>
                  <TableCell className="font-medium">{m.symbol} <Badge variant="outline" className="ml-1 text-[10px]">{m.isIndex ? "Index" : m.fno ? "F&O" : "Non-F&O"}</Badge></TableCell>
                  <TableCell className="text-xs">{ist(m.addedAt)}<div className="text-muted-foreground">Score {m.first.score} · Strength {m.first.strength ?? "—"} · {m.first.state}</div></TableCell>
                  <TableCell className="text-right font-mono text-xs">{m.first.price.toLocaleString("en-IN")} → {t.last.price.toLocaleString("en-IN")}</TableCell>
                  <TableCell className={`text-right font-mono text-xs ${t.favour > 0 ? "text-bull" : t.favour < 0 ? "text-bear" : ""}`}>{t.move > 0 ? "+" : ""}{t.move}%</TableCell>
                  <TableCell className="text-xs">{m.first.direction} → <b className={t.sameDir ? "text-bull" : "text-bear"}>{t.last.direction}</b></TableCell>
                  <TableCell className="font-mono text-xs">{t.prev.adx} → {t.last.adx} {arrow(t.last.adx, t.prev.adx)}</TableCell>
                  <TableCell className="text-right font-mono text-xs">{t.last.score}<div className="text-muted-foreground">Str {t.last.strength ?? "—"}</div></TableCell>
                  <TableCell className={`text-xs font-semibold ${toneCls(t.tone)}`}>{t.verdict}<div className="font-normal text-muted-foreground">{t.last.state}</div></TableCell>
                  <TableCell className="text-xs">{m.checks.length}<div className="text-muted-foreground">Last {ist(t.last.at)}</div></TableCell>
                  <TableCell><Button size="icon" variant="ghost" aria-label={`Remove ${m.symbol}`} onClick={() => setMemory(deleteAdxMemory(m.symbol))}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button></TableCell>
                </TableRow>); })}</TableBody>
            </Table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">“Move” is price change since it first qualified; green means in the qualifying direction. Tracking compares the latest scan with the first and previous checks. Research only — not a guarantee of future moves.</p>
      </CardContent>
    </Card>
  );
}
