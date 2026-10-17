import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { HP_INDICES, HP_FNO } from "@/lib/hp.functions";
import { NSE_ALL } from "@/lib/nse-all";
import { isFnoStock } from "@/lib/fno-universe";
import { scanEmsStrike, emsChart, type EmsEvent, type EmsSymbolDiag, type EmsChart } from "@/lib/ems.functions";
import { EMS_TFS, EMS_TF_LABEL, EMS_PERIODS, EMS_CONDS, EMS_COND_LABEL, EMS_DEFAULT_SETTINGS, combineEms, type EmsTf, type EmsPeriod, type EmsCond, type EmsSettings } from "@/lib/ems-scan";
import { ExportButtons } from "@/components/ExportButtons";
import { ModuleExplanation } from "@/components/ModuleExplanation";
import { MODULE_GUIDES } from "@/lib/module-guides";

type Uni = "250" | "500" | "1000" | "all" | "fno" | "index" | "custom";
type Cfg = { tfs: EmsTf[]; periods: EmsPeriod[]; conds: EmsCond[]; uni: Uni; custom: string; emaLogic: "any" | "all"; tfLogic: "separate" | "any" | "all"; direction: "both" | "bull" | "bear"; mode: "closed" | "intrabar"; minAvgVolume: number; settings: EmsSettings };
const DEFAULTS: Cfg = { tfs: ["D"], periods: [20, 50, 200], conds: ["breakout", "breakdown", "near"], uni: "250", custom: "", emaLogic: "any", tfLogic: "separate", direction: "both", mode: "closed", minAvgVolume: 0, settings: EMS_DEFAULT_SETTINGS };
const CFG_KEY = "tradestrike-ems-config", PRESET_KEY = "tradestrike-ems-presets", SEEN_KEY = "tradestrike-ems-seen";
type Sort = "recent" | "closest" | "farthest" | "strength" | "volume" | "symbol" | "tf" | "ema";

// Ranking source: existing NSE_ALL list order (F&O first, then Nifty-500-style list, then other NSE), not a live market-cap ranking.
function universe(cfg: Cfg) {
  const stocks = Array.from(new Set([...HP_FNO, ...NSE_ALL]));
  const st = (list: string[]) => list.map(s => ({ symbol: s, kind: isFnoStock(s) ? "fno" as const : "other" as const }));
  if (cfg.uni === "index") return HP_INDICES.map(i => ({ symbol: i.label, kind: "index" as const }));
  if (cfg.uni === "fno") return st(HP_FNO);
  if (cfg.uni === "custom") return cfg.custom.split(/[\s,]+/).filter(Boolean).slice(0, 200).map(s => { const idx = HP_INDICES.find(i => i.label.replace(/\s/g, "") === s.toUpperCase().replace(/\s/g, "")); return idx ? { symbol: idx.label, kind: "index" as const } : { symbol: s.toUpperCase(), kind: "custom" as const }; });
  return st(cfg.uni === "all" ? stocks : stocks.slice(0, Number(cfg.uni)));
}
const toggle = <T,>(a: T[], v: T) => (a.includes(v) ? a.filter(x => x !== v) : [...a, v]);

export function EmaStrike() {
  const status = useServerFn(fyersStatus), scan = useServerFn(scanEmsStrike), chartFn = useServerFn(emsChart);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [cfg, setCfg] = useState<Cfg>(DEFAULTS);
  const [presets, setPresets] = useState<Record<string, Cfg>>({});
  const [events, setEvents] = useState<EmsEvent[]>([]);
  const [diag, setDiag] = useState<EmsSymbolDiag[]>([]);
  const [ltp, setLtp] = useState<Record<string, { lp: number; chp: number; name?: string }>>({});
  const [busy, setBusy] = useState(false); const [prog, setProg] = useState({ done: 0, total: 0 });
  const [q, setQ] = useState(""); const [sort, setSort] = useState<Sort>("recent");
  const [seen, setSeen] = useState<Set<string>>(new Set()); const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<EmsEvent | null>(null); const [chart, setChart] = useState<EmsChart | null>(null); const [chartTf, setChartTf] = useState<EmsTf>("D"); const [showAll, setShowAll] = useState(false);
  const [ranCfg, setRanCfg] = useState<Cfg | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const stop = useRef(false);

  useEffect(() => {
    void status().then(r => setConnected(r.connected)).catch(() => setConnected(false));
    try { const c = localStorage.getItem(CFG_KEY); if (c) setCfg({ ...DEFAULTS, ...JSON.parse(c), settings: { ...EMS_DEFAULT_SETTINGS, ...JSON.parse(c).settings } }); setPresets(JSON.parse(localStorage.getItem(PRESET_KEY) ?? "{}")); setSeen(new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"))); } catch { /* ignore */ }
  }, []);
  useEffect(() => { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); }, [cfg]);
  const set = (p: Partial<Cfg>) => setCfg(c => ({ ...c, ...p }));
  const setS = (p: Partial<EmsSettings>) => setCfg(c => ({ ...c, settings: { ...c.settings, ...p } }));

  async function run() {
    if (!cfg.tfs.length || !cfg.periods.length || !cfg.conds.length) return toast.error("Select at least one timeframe, EMA and condition");
    const items = universe(cfg); if (!items.length) return toast.error("Universe is empty");
    setBusy(true); stop.current = false; setEvents([]); setDiag([]); setProg({ done: 0, total: items.length }); setRanCfg(cfg);
    const all: EmsEvent[] = [], d: EmsSymbolDiag[] = [], lp: typeof ltp = {};
    try {
      for (let i = 0; i < items.length && !stop.current; i += 20) {
        const r = await scan({ data: { items: items.slice(i, i + 20), tfs: cfg.tfs, periods: cfg.periods, conds: cfg.conds, mode: cfg.mode, settings: cfg.settings, minAvgVolume: cfg.minAvgVolume } });
        all.push(...r.events); d.push(...r.diag); Object.assign(lp, r.ltp);
        setEvents([...all]); setDiag([...d]); setLtp({ ...lp }); setProg({ done: Math.min(items.length, i + 20), total: items.length });
      }
      const nw = new Set(all.filter(e => !seen.has(e.id)).map(e => e.id)); setFresh(nw);
      const merged = new Set([...seen, ...all.map(e => e.id)]); setSeen(merged); localStorage.setItem(SEEN_KEY, JSON.stringify([...merged].slice(-5000)));
      toast.success(`Scan finished — ${all.length} raw events, ${nw.size} new`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); }
  }

  const rc = ranCfg ?? cfg;
  const shown = useMemo(() => {
    let ev = combineEms(events, rc.periods, rc.tfs, rc.emaLogic, rc.tfLogic, rc.direction);
    if (rc.tfLogic === "any" || (rc.emaLogic === "all" && rc.periods.length > 1) || rc.tfLogic === "all") {
      const best = new Map<string, EmsEvent>(); for (const e of ev) { const k = `${e.symbol}|${e.cond}`; if (!best.has(k) || best.get(k)!.eventT < e.eventT) best.set(k, e); }
      if (rc.tfLogic !== "separate") ev = [...best.values()];
    }
    const s = q.trim().toUpperCase(); if (s) ev = ev.filter(e => e.symbol.includes(s) || EMS_COND_LABEL[e.cond].toUpperCase().includes(s));
    const tfi = (t: EmsTf) => EMS_TFS.indexOf(t);
    const cmp: Record<Sort, (a: EmsEvent, b: EmsEvent) => number> = {
      recent: (a, b) => b.eventT - a.eventT, closest: (a, b) => Math.abs(a.distPct) - Math.abs(b.distPct), farthest: (a, b) => Math.abs(b.distPct) - Math.abs(a.distPct),
      strength: (a, b) => b.strength - a.strength, volume: (a, b) => (b.relVol ?? -1) - (a.relVol ?? -1), symbol: (a, b) => a.symbol.localeCompare(b.symbol), tf: (a, b) => tfi(a.tf) - tfi(b.tf), ema: (a, b) => a.period - b.period,
    };
    return [...ev].sort(cmp[sort]);
  }, [events, rc, q, sort]);

  const counts = useMemo(() => Object.fromEntries(EMS_CONDS.map(c => [c, events.filter(e => e.cond === c).length])), [events]);
  const dc = { evaluated: diag.filter(d => d.status === "evaluated").length, insufficient: diag.filter(d => d.status === "insufficient").length, stale: diag.filter(d => d.status === "stale").length, error: diag.filter(d => d.status === "error").length };
  const emptyReason = !busy && ranCfg && !shown.length ? (diag.length === 0 ? "No instruments were loaded." : dc.evaluated === 0 ? "No instrument could be evaluated — see per-symbol reasons below (history, stale data or errors)." : events.length ? "Raw events exist but your EMA/timeframe logic, direction or search filtered them out." : "Instruments were evaluated but none met the selected conditions right now.") : "";

  async function openChart(e: EmsEvent, tf: EmsTf = e.tf) {
    setSel(e); setChartTf(tf); setChart(null);
    const kind = HP_INDICES.some(i => i.label === e.symbol) ? "index" as const : "custom" as const;
    try { setChart(await chartFn({ data: { item: { symbol: e.symbol, kind }, tf } })); } catch (err) { toast.error(err instanceof Error ? err.message : "Chart failed"); }
  }
  const rowOf = (e: EmsEvent) => ({ Symbol: e.symbol, Name: ltp[e.symbol]?.name ?? "", Exchange: e.symbol.startsWith("BSE:") || e.symbol === "SENSEX" ? "BSE" : "NSE", Type: HP_INDICES.some(i => i.label === e.symbol) ? "Index" : isFnoStock(e.symbol) ? "F&O stock" : "Equity", LTP: ltp[e.symbol]?.lp ?? e.price, Timeframe: EMS_TF_LABEL[e.tf], EMA: e.period, "EMA value": e.emaValue, "Prev close": e.prevClose, "Close": e.price, "Distance %": e.distPct, "Distance ATR": e.distAtr ?? "", Condition: EMS_COND_LABEL[e.cond], Direction: e.direction, Volume: e.volume ?? "", "Rel volume": e.relVol ?? "", "Event time": new Date(e.eventT).toLocaleString("en-IN"), Status: e.provisional ? "PROVISIONAL" : "CONFIRMED (closed candle)", Behaviour: e.behaviour ?? "", Note: e.note });

  const lbl = "text-[11px] text-muted-foreground";
  const num = (v: number, on: (n: number) => void, step = 0.1) => <Input type="number" step={step} value={v} onChange={e => on(Number(e.target.value))} className="h-8 w-24" />;

  return (
    <div className="space-y-4">
      <Card className="border-border bg-panel">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">EMA Strike — Multi-Timeframe EMA 20 / 50 / 200 Scanner</CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant={connected ? "default" : "outline"}>{connected == null ? "Checking Fyers…" : connected ? "Fyers connected" : "Fyers not connected"}</Badge>
            {!connected && <Button size="sm" variant="outline" asChild><a href="/api/public/fyers-login"><Plug className="mr-1 h-4 w-4" />Connect Fyers</a></Button>}
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-4 md:grid-cols-3">
            <div><div className={lbl}>Timeframes</div><div className="mt-1 flex flex-wrap gap-3">{EMS_TFS.map(t => <label key={t} className="flex items-center gap-1.5"><Checkbox checked={cfg.tfs.includes(t)} onCheckedChange={() => set({ tfs: toggle(cfg.tfs, t) })} />{EMS_TF_LABEL[t]}</label>)}</div></div>
            <div><div className={lbl}>EMA periods</div><div className="mt-1 flex gap-3">{EMS_PERIODS.map(p => <label key={p} className="flex items-center gap-1.5"><Checkbox checked={cfg.periods.includes(p)} onCheckedChange={() => set({ periods: toggle(cfg.periods, p) })} />EMA {p}</label>)}</div></div>
            <div><div className={lbl}>Universe</div>
              <Select value={cfg.uni} onValueChange={v => set({ uni: v as Uni })}><SelectTrigger className="mt-1 h-8"><SelectValue /></SelectTrigger><SelectContent>
                <SelectItem value="250">Top 250 stocks</SelectItem><SelectItem value="500">Top 500 stocks</SelectItem><SelectItem value="1000">Top 1,000 stocks</SelectItem><SelectItem value="all">All supported stocks</SelectItem><SelectItem value="fno">F&O stocks only</SelectItem><SelectItem value="index">Indices only (incl. Sensex)</SelectItem><SelectItem value="custom">Custom watchlist</SelectItem>
              </SelectContent></Select>
              {cfg.uni === "custom" && <Input className="mt-1 h-8" placeholder="RELIANCE, TCS, BSE:SBIN-EQ, NIFTY 50" value={cfg.custom} onChange={e => set({ custom: e.target.value })} />}
              <div className="mt-1 text-[10px] text-muted-foreground">Order: F&O list, then the app's maintained NSE list — not a live market-cap ranking.</div>
            </div>
          </div>
          <div><div className={lbl}>Price conditions</div><div className="mt-1 flex flex-wrap gap-3">{EMS_CONDS.map(c => <label key={c} className="flex items-center gap-1.5"><Checkbox checked={cfg.conds.includes(c)} onCheckedChange={() => set({ conds: toggle(cfg.conds, c) })} />{EMS_COND_LABEL[c]}</label>)}</div></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {([["EMA logic", "emaLogic", [["any", "ANY selected EMA"], ["all", "ALL selected EMAs"]]], ["Timeframe logic", "tfLogic", [["separate", "Every result separately"], ["any", "At least one timeframe"], ["all", "All selected timeframes"]]], ["Direction", "direction", [["both", "Bullish & bearish"], ["bull", "Bullish"], ["bear", "Bearish"]]], ["Candle mode", "mode", [["closed", "Completed candles"], ["intrabar", "Live intrabar (provisional)"]]]] as const).map(([t, k, opts]) => (
              <div key={k}><div className={lbl}>{t}</div><Select value={cfg[k] as string} onValueChange={v => set({ [k]: v } as Partial<Cfg>)}><SelectTrigger className="mt-1 h-8"><SelectValue /></SelectTrigger><SelectContent>{opts.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></div>
            ))}
            <div><div className={lbl}>Min avg volume (stocks)</div>{num(cfg.minAvgVolume, v => set({ minAvgVolume: Math.max(0, v) }), 1000)}</div>
          </div>
          <div className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><div className={lbl}>Breakout buffer</div><div className="flex gap-1"><Select value={cfg.settings.bufferMode} onValueChange={v => setS({ bufferMode: v as "pct" | "atr" })}><SelectTrigger className="h-8 w-20"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pct">%</SelectItem><SelectItem value="atr">ATR×</SelectItem></SelectContent></Select>{cfg.settings.bufferMode === "pct" ? num(cfg.settings.bufferPct, v => setS({ bufferPct: v })) : num(cfg.settings.bufferAtr, v => setS({ bufferAtr: v }))}</div></div>
            <div><div className={lbl}>Cross within last N candles</div>{num(cfg.settings.crossWithin, v => setS({ crossWithin: Math.max(1, Math.round(v)) }), 1)}</div>
            <div><div className={lbl}>Near-EMA threshold</div><div className="flex gap-1"><Select value={cfg.settings.nearMode} onValueChange={v => setS({ nearMode: v as "pct" | "atr" })}><SelectTrigger className="h-8 w-20"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pct">%</SelectItem><SelectItem value="atr">ATR×</SelectItem></SelectContent></Select>
              {cfg.settings.nearMode === "pct" ? <Select value={String(cfg.settings.nearPct)} onValueChange={v => setS({ nearPct: Number(v) })}><SelectTrigger className="h-8 w-24"><SelectValue /></SelectTrigger><SelectContent>{[0.25, 0.5, 1, 2, 3, 5].map(x => <SelectItem key={x} value={String(x)}>{x}%</SelectItem>)}</SelectContent></Select> : num(cfg.settings.nearAtr, v => setS({ nearAtr: v }))}</div>
              {cfg.settings.nearMode === "pct" && <div className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">Custom {num(cfg.settings.nearPct, v => setS({ nearPct: Math.max(0.01, v) }), 0.05)}</div>}</div>
            <div><div className={lbl}>Retest lookback / tolerance %</div><div className="flex gap-1">{num(cfg.settings.retestLookback, v => setS({ retestLookback: Math.max(2, Math.round(v)) }), 1)}{num(cfg.settings.retestTolPct, v => setS({ retestTolPct: v }))}</div>
              <label className="mt-1 flex items-center gap-1.5 text-xs"><Checkbox checked={cfg.settings.retestVolume} onCheckedChange={v => setS({ retestVolume: !!v })} />Retest needs volume</label></div>
            <div><div className={lbl}>Rejection detection</div><Select value={cfg.settings.rejectMode} onValueChange={v => setS({ rejectMode: v as "wick" | "close" })}><SelectTrigger className="h-8"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="wick">Wick through EMA</SelectItem><SelectItem value="close">Prior close through EMA</SelectItem></SelectContent></Select></div>
            <div><div className={lbl}>Holding candles</div><Select value={String(cfg.settings.holdCandles)} onValueChange={v => setS({ holdCandles: Number(v) })}><SelectTrigger className="h-8 w-24"><SelectValue /></SelectTrigger><SelectContent>{[2, 3, 5, 8, 10, 20].map(x => <SelectItem key={x} value={String(x)}>{x}</SelectItem>)}</SelectContent></Select></div>
            <div><div className={lbl}>Volume confirmation (breakout/rejection)</div><div className="flex items-center gap-2"><Checkbox checked={cfg.settings.volumeConfirm} onCheckedChange={v => setS({ volumeConfirm: !!v })} />≥ {num(cfg.settings.minRelVol, v => setS({ minRelVol: v }))}× avg</div></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void run()} disabled={busy}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}Scan</Button>
            {busy && <Button variant="outline" onClick={() => { stop.current = true; }}>Stop</Button>}
            <Button variant="outline" size="sm" onClick={() => { const n = prompt("Preset name"); if (!n) return; const p = { ...presets, [n]: cfg }; setPresets(p); localStorage.setItem(PRESET_KEY, JSON.stringify(p)); }}><Save className="mr-1 h-4 w-4" />Save preset</Button>
            {Object.keys(presets).length > 0 && <Select onValueChange={v => presets[v] && setCfg(presets[v])}><SelectTrigger className="h-8 w-40"><SelectValue placeholder="Load preset" /></SelectTrigger><SelectContent>{Object.keys(presets).map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent></Select>}
            <Button variant="ghost" size="sm" onClick={() => setCfg(DEFAULTS)}><RotateCcw className="mr-1 h-4 w-4" />Reset</Button>
            {prog.total > 0 && <span className="text-xs text-muted-foreground">{prog.done}/{prog.total} instruments</span>}
          </div>
        </CardContent>
      </Card>

      <Card className="border-border bg-panel">
        <CardHeader className="pb-2"><CardTitle className="text-sm">Scan diagnostics</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">Requested {prog.total}</Badge><Badge variant="outline">Loaded {diag.length}</Badge><Badge variant="outline">Evaluated {dc.evaluated}</Badge>
            <Badge variant="outline">Insufficient history {dc.insufficient}</Badge><Badge variant="outline">Stale {dc.stale}</Badge><Badge variant="outline">Errors {dc.error}</Badge>
            {EMS_CONDS.map(c => <Badge key={c} variant="secondary">{EMS_COND_LABEL[c]}: {counts[c]}</Badge>)}
          </div>
          {ranCfg && <div className="text-muted-foreground">Config: {ranCfg.tfs.map(t => EMS_TF_LABEL[t]).join(", ")} · EMA {ranCfg.periods.join("/")} · {ranCfg.emaLogic.toUpperCase()} EMA · TF {ranCfg.tfLogic} · {ranCfg.mode === "closed" ? "completed candles" : "live intrabar (provisional)"}</div>}
          {emptyReason && <div className="font-medium text-gold">{emptyReason}</div>}
          {diag.some(d => d.reasons.length) && <details><summary className="cursor-pointer">Per-symbol reasons ({diag.filter(d => d.reasons.length).length})</summary><div className="mt-1 max-h-48 overflow-auto">{diag.filter(d => d.reasons.length).map(d => <div key={d.symbol}><b>{d.symbol}</b> [{d.status}]: {d.reasons.join("; ")}</div>)}</div></details>}
        </CardContent>
      </Card>

      <Card className="border-border bg-panel">
        <CardHeader className="flex flex-row flex-wrap items-center gap-2 pb-2">
          <CardTitle className="text-sm">Results ({shown.length})</CardTitle>
          <Input className="h-8 w-48" placeholder="Search symbol / condition" value={q} onChange={e => setQ(e.target.value)} />
          <Select value={sort} onValueChange={v => setSort(v as Sort)}><SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger><SelectContent>
            {([["recent", "Most recent event"], ["closest", "Closest to EMA"], ["farthest", "Greatest distance"], ["strength", "Strength"], ["volume", "Relative volume"], ["symbol", "Symbol"], ["tf", "Timeframe"], ["ema", "EMA period"]] as const).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
          </SelectContent></Select>
          <div className="ml-auto"><ExportButtons targetRef={tableRef} rows={() => shown.map(rowOf)} filename="ema-strike" sheet="EMA Strike" /></div>
        </CardHeader>
        <CardContent>
          <div ref={tableRef} className="overflow-x-auto bg-panel">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-border text-left text-muted-foreground">{["Symbol", "Type", "LTP", "TF", "EMA", "EMA value", "Dist %", "Condition", "Dir", "Rel vol", "Event time", "Status"].map(h => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
              <tbody>{shown.map(e => (
                <tr key={e.id} className="cursor-pointer border-b border-border/50 hover:bg-muted/40" onClick={() => void openChart(e)}>
                  <td className="px-2 py-1.5 font-semibold">{e.symbol}{fresh.has(e.id) && <Badge className="ml-1 h-4 px-1 text-[9px]">NEW</Badge>}<div className="text-[10px] font-normal text-muted-foreground">{ltp[e.symbol]?.name}</div></td>
                  <td className="px-2">{HP_INDICES.some(i => i.label === e.symbol) ? "Index" : isFnoStock(e.symbol) ? "F&O" : "Non-F&O"}</td>
                  <td className="px-2">{ltp[e.symbol]?.lp?.toFixed(2) ?? e.price}</td>
                  <td className="px-2">{EMS_TF_LABEL[e.tf]}</td><td className="px-2">{e.period}</td><td className="px-2">{e.emaValue}</td>
                  <td className="px-2">{e.distPct.toFixed(2)}%{e.distAtr != null && <span className="text-muted-foreground"> · {e.distAtr}×ATR</span>}</td>
                  <td className="px-2">{EMS_COND_LABEL[e.cond]}{e.behaviour && <div className="text-[10px] text-muted-foreground">{e.behaviour}</div>}</td>
                  <td className={`px-2 font-medium ${e.direction === "BULL" ? "text-bull" : e.direction === "BEAR" ? "text-bear" : ""}`}>{e.direction}</td>
                  <td className="px-2">{e.relVol ?? "—"}</td>
                  <td className="px-2">{new Date(e.eventT).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="px-2"><Badge variant={e.provisional ? "outline" : "secondary"}>{e.provisional ? "PROVISIONAL" : "CONFIRMED"}</Badge></td>
                </tr>))}</tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!sel} onOpenChange={o => !o && setSel(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader><DialogTitle>{sel?.symbol} — {sel && EMS_COND_LABEL[sel.cond]} · EMA {sel?.period}</DialogTitle></DialogHeader>
          {sel && <div className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {(rc.tfs.length ? rc.tfs : [sel.tf]).map(t => <Button key={t} size="sm" variant={chartTf === t ? "default" : "outline"} onClick={() => void openChart(sel, t)}>{EMS_TF_LABEL[t]}</Button>)}
              <label className="ml-auto flex items-center gap-1.5"><Checkbox checked={showAll} onCheckedChange={v => setShowAll(!!v)} />Show all three EMAs</label>
            </div>
            <div>Close {sel.price} · EMA {sel.emaValue} · distance {sel.distPct.toFixed(2)}% · rel. volume {sel.relVol ?? "n/a"} · {sel.provisional ? "PROVISIONAL" : "completed candle"} — {sel.note}</div>
            {chart ? <EmsCandleChart chart={chart} periods={showAll ? [20, 50, 200] : [sel.period]} markers={events.filter(e => e.symbol === sel.symbol && e.tf === chartTf)} /> : <div className="grid h-64 place-items-center"><Loader2 className="h-5 w-5 animate-spin" /></div>}
            <div><b>Event history ({EMS_TF_LABEL[chartTf]})</b>{events.filter(e => e.symbol === sel.symbol && e.tf === chartTf).map(e => <div key={e.id}>{new Date(e.eventT).toLocaleString("en-IN")} · EMA {e.period} · {EMS_COND_LABEL[e.cond]} @ EMA {e.emaValue}</div>)}</div>
          </div>}
        </DialogContent>
      </Dialog>

      <ModuleExplanation guide={MODULE_GUIDES.ems!} />
    </div>
  );
}

function EmsCandleChart({ chart, periods, markers }: { chart: EmsChart; periods: number[]; markers: EmsEvent[] }) {
  const c = chart.candles; if (c.length < 2) return <div className="p-6 text-center text-muted-foreground">Not enough candles to draw.</div>;
  const W = 820, H = 300, pad = 8, series: Record<number, number[]> = { 20: chart.e20, 50: chart.e50, 200: chart.e200 };
  const vals = [...c.flatMap(x => [x.h, x.l]), ...periods.flatMap(p => (series[p] ?? []).filter(Number.isFinite))];
  const lo = Math.min(...vals), hi = Math.max(...vals), y = (v: number) => pad + (hi - v) / (hi - lo || 1) * (H - 2 * pad), bw = (W - 2 * pad) / c.length, x = (i: number) => pad + i * bw + bw / 2;
  const color: Record<number, string> = { 20: "var(--gold)", 50: "var(--bull)", 200: "var(--bear)" };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded border border-border bg-background">
      {c.map((k, i) => { const up = k.c >= k.o; return <g key={k.t} stroke={up ? "var(--bull)" : "var(--bear)"}><line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} /><rect x={x(i) - bw * 0.35} width={bw * 0.7} y={y(Math.max(k.o, k.c))} height={Math.max(1, Math.abs(y(k.o) - y(k.c)))} fill={up ? "var(--bull)" : "var(--bear)"} /></g>; })}
      {periods.map(p => { const s = series[p] ?? []; const pts = s.map((v, i) => (Number.isFinite(v) ? `${x(i)},${y(v)}` : "")).filter(Boolean).join(" "); return pts ? <polyline key={p} points={pts} fill="none" stroke={color[p]} strokeWidth={1.6} /> : null; })}
      {markers.map(m => { const i = c.findIndex(k => k.t === m.eventT); if (i < 0) return null; const bull = m.direction !== "BEAR"; return <g key={m.id}><text x={x(i)} y={bull ? y(c[i]!.l) + 14 : y(c[i]!.h) - 6} fontSize={10} textAnchor="middle" fill="currentColor">{bull ? "▲" : "▼"} {m.period}</text></g>; })}
      {periods.map((p, j) => <text key={p} x={W - 70} y={16 + j * 14} fontSize={11} fill={color[p]}>EMA {p}</text>)}
      {chart.forming && <text x={pad + 4} y={16} fontSize={10} fill="currentColor">Last candle forming</text>}
    </svg>
  );
}
