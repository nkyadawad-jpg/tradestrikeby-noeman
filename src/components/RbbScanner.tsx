import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plug, Square, Plus, Trash2, Save, ChevronDown, ChevronRight, Copy, Pencil } from "lucide-react";
import { toast } from "sonner";
import { scanRbbServer, type RbbResult } from "@/lib/rbb.functions";
import { fyersStatus } from "@/lib/obo.functions";
import { FNO_STOCKS } from "@/lib/fno-universe";
import { PA_UNIVERSE_500 } from "@/lib/pa-universe";
import { NSE_ALL } from "@/lib/nse-all";
import { HP_INDICES } from "@/lib/hp.functions";
import {
  RBB_BEAR_PRESET, RBB_BULL_PRESET, RBB_TF_LABEL, RBB_TFS,
  type BandCondition, type Cond, type CondGroup, type EmaCondition, type RbbConfig, type RbbTf, type RsiCondition,
} from "@/lib/rbb-scan";
import { ExportButtons } from "@/components/ExportButtons";

const FNO_SET = new Set<string>(FNO_STOCKS);
const UNIVERSE = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500, ...NSE_ALL]));
const UNIVERSES = [
  { v: "idx", l: `Indices (${HP_INDICES.length})` },
  { v: "fno", l: `F&O Stocks (${FNO_SET.size})` },
  { v: "nonfno", l: "Non-F&O Stocks (500)" },
  { v: "all", l: `All Stocks (${UNIVERSE.length})` },
] as const;
type Univ = (typeof UNIVERSES)[number]["v"];

function universeItems(u: Univ): { symbol: string; fno: boolean; fy?: string }[] {
  if (u === "idx") return HP_INDICES.map(x => ({ symbol: x.label, fno: true, fy: x.fy }));
  if (u === "fno") return FNO_STOCKS.map(s => ({ symbol: s, fno: true }));
  if (u === "nonfno") return PA_UNIVERSE_500.filter(s => !FNO_SET.has(s)).map(s => ({ symbol: s, fno: false }));
  return UNIVERSE.map(s => ({ symbol: s, fno: FNO_SET.has(s) }));
}

const BAND_CONDS: { v: BandCondition; l: string }[] = [
  { v: "cross_above", l: "Crossing above" }, { v: "close_above", l: "Closing above" }, { v: "touch", l: "Touching" },
  { v: "reject", l: "Rejecting" }, { v: "approach", l: "Approaching" }, { v: "return_inside", l: "Returning inside after outside close" },
  { v: "acts_resistance", l: "Acting as resistance" }, { v: "acts_support", l: "Acting as support" },
  { v: "cross_below", l: "Crossing below" }, { v: "close_below", l: "Closing below" },
];
const RSI_CONDS: { v: RsiCondition; l: string }[] = [
  { v: "above", l: "Above level" }, { v: "below", l: "Below level" }, { v: "cross_above", l: "Crossing above level" },
  { v: "cross_below", l: "Crossing below level" }, { v: "support_near", l: "Taking support near level" },
  { v: "resistance_near", l: "Facing resistance near level" }, { v: "recover_above", l: "Recovering above level" },
  { v: "lose", l: "Losing level" }, { v: "bull_divergence", l: "Bullish divergence" }, { v: "bear_divergence", l: "Bearish divergence" },
  { v: "in_range", l: "Within range" },
];
const EMA_CONDS: { v: EmaCondition; l: string }[] = [
  { v: "price_above", l: "Price above EMA" }, { v: "price_below", l: "Price below EMA" }, { v: "cross_above", l: "Price crossing above" },
  { v: "cross_below", l: "Price crossing below" }, { v: "acts_support", l: "EMA acting as support" }, { v: "acts_resistance", l: "EMA acting as resistance" },
  { v: "reclaim", l: "EMA reclaim after pullback" }, { v: "reject", l: "EMA rejection" }, { v: "slope_rising", l: "EMA slope rising" }, { v: "slope_falling", l: "EMA slope falling" },
];
const CONFLUENCE_MODES = [
  "price_above_20", "price_above_50", "price_above_200", "20_above_50", "50_above_200", "stack_bull",
  "price_below_20", "price_below_50", "price_below_200", "20_below_50", "50_below_200", "stack_bear",
] as const;

let uid = 1000;
const nid = () => `u${++uid}`;
const cloneCfg = (c: RbbConfig): RbbConfig => JSON.parse(JSON.stringify(c));

/* ---------- localStorage: presets + history ---------- */
type Preset = { name: string; cfg: RbbConfig };
type HistoryEntry = { at: number; universe: string; matched: number; scanned: number; failed: number; full: number; partial: number; triggered: number };
const PRESET_KEY = "rbb-presets-v1", HIST_KEY = "rbb-history-v1";
const readPresets = (): Preset[] => { try { return JSON.parse(localStorage.getItem(PRESET_KEY) ?? "[]"); } catch { return []; } };
const readHistory = (): HistoryEntry[] => { try { return JSON.parse(localStorage.getItem(HIST_KEY) ?? "[]"); } catch { return []; } };

const ist = (t: number) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const statusTone = (s: RbbResult["status"]) =>
  s === "FULL MATCH" ? "text-bull border-bull/40" : s === "TRIGGERED" ? "text-gold border-gold/40" : s === "PARTIAL MATCH" ? "text-muted-foreground border-border" : "text-muted-foreground border-border";

export function RbbScanner() {
  const scan = useServerFn(scanRbbServer), status = useServerFn(fyersStatus);
  const [connected, setConnected] = useState(false);
  const [tab, setTab] = useState("all");
  const [univ, setUniv] = useState<Univ>("fno");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [results, setResults] = useState<RbbResult[]>([]);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [fStatus, setFStatus] = useState("all");
  const [fSeg, setFSeg] = useState("all");
  const [sortBy, setSortBy] = useState("score");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [bullCfg, setBullCfg] = useState<RbbConfig>(() => cloneCfg(RBB_BULL_PRESET));
  const [bearCfg, setBearCfg] = useState<RbbConfig>(() => cloneCfg(RBB_BEAR_PRESET));
  const [customCfg, setCustomCfg] = useState<RbbConfig>(() => cloneCfg(RBB_BULL_PRESET));
  const [presets, setPresets] = useState<Preset[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [presetName, setPresetName] = useState("");
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const stop = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);
  useEffect(() => { setPresets(readPresets()); setHistory(readHistory()); }, []);

  async function runScan(cfg: RbbConfig, direction: "bull" | "bear" | "both") {
    const items = universeItems(univ);
    if (!items.length) return;
    setBusy(true); setResults([]); setProgress({ done: 0, total: items.length, failed: 0 }); stop.current = false;
    const all: RbbResult[] = [];
    let failed = 0;
    try {
      for (let i = 0; i < items.length; i += 8) {
        if (stop.current) break;
        const batch = items.slice(i, i + 8);
        const r = await scan({ data: { items: batch, config: cfg as never } });
        if (r.error) { toast.error(r.error); break; }
        all.push(...r.results); failed += r.failed;
        setResults([...all]); setProgress({ done: Math.min(i + 8, items.length), total: items.length, failed });
      }
      setRanAt(Date.now());
      const entry: HistoryEntry = {
        at: Date.now(), universe: UNIVERSES.find(u => u.v === univ)?.l ?? univ, matched: all.length, scanned: items.length, failed,
        full: all.filter(x => x.status === "FULL MATCH").length, partial: all.filter(x => x.status === "PARTIAL MATCH").length,
        triggered: all.filter(x => x.status === "TRIGGERED").length,
      };
      const h = [entry, ...readHistory()].slice(0, 50);
      try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch {}
      setHistory(h);
      if (!all.length && !stop.current) toast.info(direction === "both" ? "No stocks matched the selected conditions" : `No ${direction} setups matched`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Scan failed");
    } finally { setBusy(false); }
  }

  const filtered = useMemo(() => {
    let r = results;
    if (tab === "bull") r = r.filter(x => isBullish(x));
    if (tab === "bear") r = r.filter(x => !isBullish(x));
    if (fStatus !== "all") r = r.filter(x => x.status === fStatus);
    if (fSeg === "fno") r = r.filter(x => x.fno && !x.isIndex);
    if (fSeg === "nonfno") r = r.filter(x => !x.fno);
    if (fSeg === "idx") r = r.filter(x => x.isIndex);
    if (q.trim()) r = r.filter(x => x.symbol.toUpperCase().includes(q.trim().toUpperCase()));
    const sorted = [...r];
    if (sortBy === "score") sorted.sort((a, b) => b.score - a.score);
    if (sortBy === "symbol") sorted.sort((a, b) => a.symbol.localeCompare(b.symbol));
    if (sortBy === "rsi") sorted.sort((a, b) => (b.rsi.daily ?? 0) - (a.rsi.daily ?? 0));
    if (sortBy === "dist") sorted.sort((a, b) => Math.abs(a.bb.daily?.distMid ?? 999) - Math.abs(b.bb.daily?.distMid ?? 999));
    return sorted;
  }, [results, tab, fStatus, fSeg, q, sortBy]);

  function isBullish(x: RbbResult) {
    const rsiD = x.rsi.daily ?? 50;
    const aboveMid = (x.bb.daily?.distMid ?? 0) > 0;
    return rsiD >= 50 && aboveMid;
  }

  /* ---------- config editing helpers ---------- */
  function updateCond(cfg: RbbConfig, setCfg: (c: RbbConfig) => void, gid: string, cid: string, patch: Partial<Cond>) {
    const c = cloneCfg(cfg);
    const g = c.groups.find(g => g.id === gid); const cd = g?.conds.find(x => x.id === cid);
    if (cd) Object.assign(cd, patch);
    setCfg(c);
  }
  function addCond(cfg: RbbConfig, setCfg: (c: RbbConfig) => void, gid: string, kind: Cond["kind"]) {
    const c = cloneCfg(cfg); const g = c.groups.find(g => g.id === gid); if (!g) return;
    if (kind === "bb") g.conds.push({ id: nid(), kind, band: "middle", cond: "close_above", tf: "daily", period: 20, sd: 2, source: "close", tolPct: 1, lookback: 3 });
    if (kind === "rsi") g.conds.push({ id: nid(), kind, cond: "above", tf: "daily", period: 14, level: 60, tol: 3, lookback: 3 });
    if (kind === "ema") g.conds.push({ id: nid(), kind, cond: "price_above", tf: "daily", period: 50, lookback: 3 });
    if (kind === "confluence") g.conds.push({ id: nid(), kind, tf: "daily", mode: "stack_bull" });
    setCfg(c);
  }
  function removeCond(cfg: RbbConfig, setCfg: (c: RbbConfig) => void, gid: string, cid: string) {
    const c = cloneCfg(cfg); const g = c.groups.find(g => g.id === gid);
    if (g) g.conds = g.conds.filter(x => x.id !== cid);
    setCfg(c);
  }

  function savePresets(p: Preset[]) { setPresets(p); try { localStorage.setItem(PRESET_KEY, JSON.stringify(p)); } catch {} }

  function ConfigEditor({ cfg, setCfg, title }: { cfg: RbbConfig; setCfg: (c: RbbConfig) => void; title: string }) {
    return (
      <Card className="bg-panel border-border">
        <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Combine groups with</span>
            <Select value={cfg.groupJoin} onValueChange={v => { const c = cloneCfg(cfg); c.groupJoin = v as "AND" | "OR"; setCfg(c); }}>
              <SelectTrigger className="h-8 w-24"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="AND">AND</SelectItem><SelectItem value="OR">OR</SelectItem></SelectContent>
            </Select>
            <label className="ml-3 flex items-center gap-1.5">
              <input type="checkbox" checked={cfg.showPartial} onChange={e => { const c = cloneCfg(cfg); c.showPartial = e.target.checked; setCfg(c); }} />
              Show partial matches
            </label>
            <Button size="sm" variant="outline" className="h-8" onClick={() => { const c = cloneCfg(cfg); c.groups.push({ id: nid(), label: `Group ${c.groups.length + 1}`, join: "AND", conds: [] }); setCfg(c); }}>
              <Plus className="mr-1 h-3.5 w-3.5" />Add group
            </Button>
          </div>
          {cfg.groups.map((g, gi) => (
            <div key={g.id} className="rounded-md border border-border p-2.5 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{g.label}</span>
                <span className="text-muted-foreground">join with</span>
                <Select value={g.join} onValueChange={v => { const c = cloneCfg(cfg); c.groups[gi]!.join = v as "AND" | "OR"; setCfg(c); }}>
                  <SelectTrigger className="h-7 w-20"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="AND">AND</SelectItem><SelectItem value="OR">OR</SelectItem></SelectContent>
                </Select>
                <div className="ml-auto flex gap-1">
                  {(["bb", "rsi", "ema", "confluence"] as const).map(k => (
                    <Button key={k} size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => addCond(cfg, setCfg, g.id, k)}>
                      + {k === "bb" ? "Bollinger" : k === "rsi" ? "RSI" : k === "ema" ? "EMA" : "Confluence"}
                    </Button>
                  ))}
                  {cfg.groups.length > 1 && (
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px] text-bear" onClick={() => { const c = cloneCfg(cfg); c.groups.splice(gi, 1); setCfg(c); }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
              {g.conds.length === 0 && <p className="text-muted-foreground">No conditions yet — add Bollinger, RSI, EMA or Confluence.</p>}
              {g.conds.map(cd => (
                <div key={cd.id} className="flex flex-wrap items-center gap-1.5 rounded bg-background/60 p-1.5">
                  <Badge variant="outline" className="text-[10px] uppercase">{cd.kind === "bb" ? `${(cd as { band: string }).band} BB` : cd.kind}</Badge>
                  <Select value={cd.tf} onValueChange={v => updateCond(cfg, setCfg, g.id, cd.id, { tf: v as RbbTf })}>
                    <SelectTrigger className="h-7 w-24"><SelectValue /></SelectTrigger>
                    <SelectContent>{RBB_TFS.map(t => <SelectItem key={t} value={t}>{RBB_TF_LABEL[t]}</SelectItem>)}</SelectContent>
                  </Select>
                  {cd.kind === "bb" && (
                    <>
                      <Select value={(cd as Extract<Cond, { kind: "bb" }>).band} onValueChange={v => updateCond(cfg, setCfg, g.id, cd.id, { band: v as "upper" | "middle" | "lower" })}>
                        <SelectTrigger className="h-7 w-24"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="upper">Upper</SelectItem><SelectItem value="middle">Middle</SelectItem><SelectItem value="lower">Lower</SelectItem></SelectContent>
                      </Select>
                      <Select value={cd.cond} onValueChange={v => updateCond(cfg, setCfg, g.id, cd.id, { cond: v as BandCondition })}>
                        <SelectTrigger className="h-7 w-56"><SelectValue /></SelectTrigger>
                        <SelectContent>{BAND_CONDS.map(x => <SelectItem key={x.v} value={x.v}>{x.l}</SelectItem>)}</SelectContent>
                      </Select>
                      <span className="text-muted-foreground">period</span>
                      <Input type="number" className="h-7 w-16" value={(cd as Extract<Cond, { kind: "bb" }>).period} onChange={e => updateCond(cfg, setCfg, g.id, cd.id, { period: +e.target.value || 20 })} />
                      <span className="text-muted-foreground">sd</span>
                      <Input type="number" step="0.1" className="h-7 w-16" value={(cd as Extract<Cond, { kind: "bb" }>).sd} onChange={e => updateCond(cfg, setCfg, g.id, cd.id, { sd: +e.target.value || 2 })} />
                      <span className="text-muted-foreground">tol%</span>
                      <Input type="number" step="0.5" className="h-7 w-16" value={(cd as Extract<Cond, { kind: "bb" }>).tolPct} onChange={e => updateCond(cfg, setCfg, g.id, cd.id, { tolPct: +e.target.value || 1 })} />
                    </>
                  )}
                  {cd.kind === "rsi" && (
                    <>
                      <Select value={cd.cond} onValueChange={v => updateCond(cfg, setCfg, g.id, cd.id, { cond: v as RsiCondition })}>
                        <SelectTrigger className="h-7 w-56"><SelectValue /></SelectTrigger>
                        <SelectContent>{RSI_CONDS.map(x => <SelectItem key={x.v} value={x.v}>{x.l}</SelectItem>)}</SelectContent>
                      </Select>
                      <span className="text-muted-foreground">level</span>
                      <Input type="number" className="h-7 w-16" value={(cd as Extract<Cond, { kind: "rsi" }>).level} onChange={e => updateCond(cfg, setCfg, g.id, cd.id, { level: +e.target.value || 0 })} />
                      {[70, 60, 50, 40, 30].map(l => (
                        <Button key={l} size="sm" variant="ghost" className="h-7 px-1.5 text-[11px]" onClick={() => updateCond(cfg, setCfg, g.id, cd.id, { level: l })}>{l}</Button>
                      ))}
                      {cd.cond === "in_range" && (<><span className="text-muted-foreground">to</span><Input type="number" className="h-7 w-16" value={(cd as Extract<Cond, { kind: "rsi" }>).level2 ?? 60} onChange={e => updateCond(cfg, setCfg, g.id, cd.id, { level2: +e.target.value || 0 })} /></>)}
                      <span className="text-muted-foreground">tol ±</span>
                      <Input type="number" className="h-7 w-14" value={(cd as Extract<Cond, { kind: "rsi" }>).tol} onChange={e => updateCond(cfg, setCfg, g.id, cd.id, { tol: +e.target.value || 3 })} />
                    </>
                  )}
                  {cd.kind === "ema" && (
                    <>
                      <Select value={String((cd as Extract<Cond, { kind: "ema" }>).period)} onValueChange={v => updateCond(cfg, setCfg, g.id, cd.id, { period: +v })}>
                        <SelectTrigger className="h-7 w-24"><SelectValue /></SelectTrigger>
                        <SelectContent>{[20, 50, 200].map(p => <SelectItem key={p} value={String(p)}>{p} EMA</SelectItem>)}</SelectContent>
                      </Select>
                      <Select value={cd.cond} onValueChange={v => updateCond(cfg, setCfg, g.id, cd.id, { cond: v as EmaCondition })}>
                        <SelectTrigger className="h-7 w-52"><SelectValue /></SelectTrigger>
                        <SelectContent>{EMA_CONDS.map(x => <SelectItem key={x.v} value={x.v}>{x.l}</SelectItem>)}</SelectContent>
                      </Select>
                    </>
                  )}
                  {cd.kind === "confluence" && (
                    <Select value={(cd as Extract<Cond, { kind: "confluence" }>).mode} onValueChange={v => updateCond(cfg, setCfg, g.id, cd.id, { mode: v as never })}>
                      <SelectTrigger className="h-7 w-64"><SelectValue /></SelectTrigger>
                      <SelectContent>{CONFLUENCE_MODES.map(m => <SelectItem key={m} value={m}>{m.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
                    </Select>
                  )}
                  {"lookback" in cd && cd.kind !== "confluence" && (
                    <>
                      <span className="text-muted-foreground">within</span>
                      <Input type="number" className="h-7 w-14" value={(cd as { lookback?: number }).lookback ?? 3} onChange={e => updateCond(cfg, setCfg, g.id, cd.id, { lookback: +e.target.value || 3 })} />
                      <span className="text-muted-foreground">candles</span>
                    </>
                  )}
                  <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-bear" onClick={() => removeCond(cfg, setCfg, g.id, cd.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              ))}
            </div>
          ))}
          <div className="rounded-md border border-border bg-background/60 p-2 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">Live summary: </span>
            {cfg.groups.map((g, gi) => (
              <span key={g.id}>
                {gi > 0 && <span className="mx-1 font-semibold text-gold">{cfg.groupJoin}</span>}
                ({g.conds.map(cd => `${cd.kind === "bb" ? `${(cd as { band: string }).band} BB` : cd.kind === "rsi" ? `RSI ${(cd as { level?: number }).level ?? ""}` : cd.kind === "ema" ? `${(cd as { period?: number }).period} EMA` : "Confluence"} ${cd.cond ?? (cd as { mode?: string }).mode} [${RBB_TF_LABEL[cd.tf]}]`).join(` ${g.join} `) || "empty"})
              </span>
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  const counts = useMemo(() => ({
    full: results.filter(x => x.status === "FULL MATCH").length,
    trig: results.filter(x => x.status === "TRIGGERED").length,
    part: results.filter(x => x.status === "PARTIAL MATCH").length,
  }), [results]);

  function ResultsTable() {
    return (
      <Card className="bg-panel border-border">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm">Scan results {ranAt && <span className="ml-2 text-[11px] font-normal text-muted-foreground">Last updated {ist(ranAt)}</span>}</CardTitle>
            <div className="flex flex-wrap items-center gap-1.5">
              <Input placeholder="Filter symbol…" className="h-8 w-32" value={q} onChange={e => setQ(e.target.value)} />
              <Select value={fStatus} onValueChange={setFStatus}>
                <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem><SelectItem value="FULL MATCH">Full match</SelectItem>
                  <SelectItem value="TRIGGERED">Triggered</SelectItem><SelectItem value="PARTIAL MATCH">Partial match</SelectItem><SelectItem value="WATCHLIST">Watchlist</SelectItem>
                </SelectContent>
              </Select>
              <Select value={fSeg} onValueChange={setFSeg}>
                <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">All segments</SelectItem><SelectItem value="idx">Indices</SelectItem><SelectItem value="fno">F&O</SelectItem><SelectItem value="nonfno">Non-F&O</SelectItem></SelectContent>
              </Select>
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="score">Strongest match</SelectItem><SelectItem value="symbol">Symbol</SelectItem><SelectItem value="rsi">Daily RSI</SelectItem><SelectItem value="dist">Distance from Middle BB</SelectItem></SelectContent>
              </Select>
<ExportButtons targetRef={tableRef} filename="rbb-scan" rows={() => filtered.map(r => ({
                Symbol: r.symbol, Segment: r.isIndex ? "Index" : r.fno ? "F&O" : "Non-F&O", Price: r.ltp ?? r.close,
                "Change %": r.ltpChg ?? "", Status: r.status, Match: `${r.matched}/${r.total}`, Score: r.score,
                "RSI Monthly": r.rsi.monthly ?? "", "RSI Weekly": r.rsi.weekly ?? "", "RSI Daily": r.rsi.daily ?? "", "RSI Hourly": r.rsi.hourly ?? "",
                "Upper BB (D)": r.bb.daily?.up ?? "", "Middle BB (D)": r.bb.daily?.mid ?? "", "Lower BB (D)": r.bb.daily?.lo ?? "",
                "BB Width % (D)": r.bb.daily?.width ?? "", "Dist to Mid % (D)": r.bb.daily?.distMid ?? "",
                "20 EMA (D)": r.ema.daily?.e20 ?? "", "50 EMA (D)": r.ema.daily?.e50 ?? "", "200 EMA (D)": r.ema.daily?.e200 ?? "",
                "Matched conditions": r.verdicts.filter(v => v.pass).map(v => `${v.label} [${RBB_TF_LABEL[v.tf]}]`).join("; "),
                "Unmatched conditions": r.verdicts.filter(v => !v.pass).map(v => `${v.label} [${RBB_TF_LABEL[v.tf]}]`).join("; "),
                "Data as of": ist(r.dataTime),
              }))} />
            </div>
          </div>
          <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
            <Badge variant="outline" className="text-bull border-bull/40">Full match {counts.full}</Badge>
            <Badge variant="outline" className="text-gold border-gold/40">Triggered {counts.trig}</Badge>
            <Badge variant="outline">Partial {counts.part}</Badge>
            <Badge variant="outline">Shown {filtered.length}</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div ref={tableRef} className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Symbol</TableHead><TableHead className="text-xs">Segment</TableHead>
                  <TableHead className="text-xs">Price</TableHead><TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Match</TableHead>
                  <TableHead className="text-xs">RSI M/W/D/1H</TableHead>
                  <TableHead className="text-xs">Daily BB (U/M/L)</TableHead>
                  <TableHead className="text-xs">Daily EMA 20/50/200</TableHead>
                  <TableHead className="text-xs">Data as of</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map(r => (
                  <>
                    <TableRow key={r.symbol} className="cursor-pointer" onClick={() => setExpanded(expanded === r.symbol ? null : r.symbol)}>
                      <TableCell className="text-xs font-medium">
                        {expanded === r.symbol ? <ChevronDown className="mr-1 inline h-3 w-3" /> : <ChevronRight className="mr-1 inline h-3 w-3" />}{r.symbol}
                      </TableCell>
                      <TableCell className="text-xs"><Badge variant="outline" className="text-[10px]">{r.isIndex ? "Index" : r.fno ? "F&O" : "Non-F&O"}</Badge></TableCell>
                      <TableCell className="text-xs">{r.ltp ?? r.close}{r.ltpChg != null && <span className={r.ltpChg >= 0 ? " text-bull" : " text-bear"}> ({r.ltpChg}%)</span>}</TableCell>
                      <TableCell className="text-xs"><Badge variant="outline" className={`text-[10px] ${statusTone(r.status)}`}>{r.status}</Badge></TableCell>
                      <TableCell className="text-xs">{r.matched}/{r.total} · {r.score}</TableCell>
                      <TableCell className="text-xs">{r.rsi.monthly ?? "—"}/{r.rsi.weekly ?? "—"}/{r.rsi.daily ?? "—"}/{r.rsi.hourly ?? "—"}</TableCell>
                      <TableCell className="text-xs">{r.bb.daily ? `${r.bb.daily.up}/${r.bb.daily.mid}/${r.bb.daily.lo}` : "INSUFFICIENT DATA"}</TableCell>
                      <TableCell className="text-xs">{r.ema.daily ? `${r.ema.daily.e20}/${r.ema.daily.e50}/${r.ema.daily.e200}` : "INSUFFICIENT DATA"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{ist(r.dataTime)}</TableCell>
                    </TableRow>
                    {expanded === r.symbol && (
                      <TableRow key={`${r.symbol}-x`}>
                        <TableCell colSpan={9} className="bg-background/60 p-3">
                          <div className="grid gap-1.5 text-xs">
                            {r.verdicts.map(v => (
                              <div key={v.id} className="flex flex-wrap items-center gap-2">
                                <span className={v.pass ? "text-bull" : "text-bear"}>{v.pass ? "✓" : "✗"}</span>
                                <span className="font-medium">{v.label}</span>
                                <Badge variant="outline" className="text-[10px]">{RBB_TF_LABEL[v.tf]}</Badge>
                                {v.triggered && <Badge variant="outline" className="text-[10px] text-gold border-gold/40">TRIGGERED</Badge>}
                                <span className="text-muted-foreground">{v.detail}</span>
                              </div>
                            ))}
                            {r.insufficient.length > 0 && <p className="text-gold">Insufficient data for: {r.insufficient.join(", ")}</p>}
                            {r.bb.daily && (
                              <p className="text-muted-foreground">
                                Daily band distance — Upper {r.bb.daily.distUp}% · Middle {r.bb.daily.distMid}% · Lower {r.bb.daily.distLo}% · Width {r.bb.daily.width}%
                              </p>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </>
                ))}
                {!filtered.length && (
                  <TableRow><TableCell colSpan={9} className="py-8 text-center text-xs text-muted-foreground">
                    {busy ? "Scanning…" : "No results yet — configure conditions and press Run Scan."}
                  </TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    );
  }

  const ScanBar = ({ cfg, direction, label }: { cfg: RbbConfig; direction: "bull" | "bear" | "both"; label: string }) => (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" className="h-9" disabled={busy} onClick={() => void runScan(cfg, direction)}>
        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}Run {label} Scan
      </Button>
      {busy && <Button size="sm" variant="outline" className="h-9" onClick={() => { stop.current = true; }}><Square className="mr-1.5 h-3.5 w-3.5" />Stop</Button>}
      {busy && <span className="text-xs text-muted-foreground">{progress.done}/{progress.total} scanned · {progress.failed} failed</span>}
    </div>
  );

  return (
    <div className="space-y-3">
      <Card className="bg-panel border-border">
        <CardContent className="flex flex-wrap items-center gap-2 py-3">
          <Button asChild variant="outline" className="h-9"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect Fyers" : "Connect Fyers"}</a></Button>
          <Badge variant="outline" className={connected ? "text-bull border-bull/40" : "text-bear border-bear/40"}>{connected ? "Fyers connected" : "Fyers not connected"}</Badge>
          <span className="text-xs text-muted-foreground">Universe</span>
          <Select value={univ} onValueChange={v => setUniv(v as Univ)}>
            <SelectTrigger className="h-9 w-52"><SelectValue /></SelectTrigger>
            <SelectContent>{UNIVERSES.map(u => <SelectItem key={u.v} value={u.v}>{u.l}</SelectItem>)}</SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex h-auto flex-wrap justify-start gap-0.5">
          <TabsTrigger value="all" className="text-xs">All Setups</TabsTrigger>
          <TabsTrigger value="bull" className="text-xs">Bullish Setups</TabsTrigger>
          <TabsTrigger value="bear" className="text-xs">Bearish Setups</TabsTrigger>
          <TabsTrigger value="custom" className="text-xs">Custom Scanner</TabsTrigger>
          <TabsTrigger value="presets" className="text-xs">Saved Scan Presets</TabsTrigger>
          <TabsTrigger value="history" className="text-xs">Scan History</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="mt-3 space-y-3">
          <ConfigEditor cfg={bullCfg} setCfg={setBullCfg} title="Scan configuration" />
          <ScanBar cfg={bullCfg} direction="both" label="All-Setups" />
          <ResultsTable />
        </TabsContent>

        <TabsContent value="bull" className="mt-3 space-y-3">
          <ConfigEditor cfg={bullCfg} setCfg={setBullCfg} title="Bullish configuration — every condition independently editable" />
          <ScanBar cfg={bullCfg} direction="bull" label="Bullish" />
          <ResultsTable />
        </TabsContent>

        <TabsContent value="bear" className="mt-3 space-y-3">
          <ConfigEditor cfg={bearCfg} setCfg={setBearCfg} title="Bearish configuration — every condition independently editable" />
          <ScanBar cfg={bearCfg} direction="bear" label="Bearish" />
          <ResultsTable />
        </TabsContent>

        <TabsContent value="custom" className="mt-3 space-y-3">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="space-y-3">
              <ConfigEditor cfg={customCfg} setCfg={setCustomCfg} title="Custom scan builder" />
              <div className="flex flex-wrap items-center gap-2">
                <ScanBar cfg={customCfg} direction="both" label="Custom" />
                <Input placeholder="Preset name…" className="h-9 w-44" value={presetName} onChange={e => setPresetName(e.target.value)} />
                <Button size="sm" variant="outline" className="h-9" onClick={() => {
                  if (!presetName.trim()) { toast.error("Enter a preset name"); return; }
                  savePresets([...presets.filter(p => p.name !== presetName.trim()), { name: presetName.trim(), cfg: cloneCfg(customCfg) }]);
                  toast.success(`Preset "${presetName.trim()}" saved`); setPresetName("");
                }}><Save className="mr-1.5 h-3.5 w-3.5" />Save Preset</Button>
              </div>
            </div>
            <ResultsTable />
          </div>
        </TabsContent>

        <TabsContent value="presets" className="mt-3">
          <Card className="bg-panel border-border">
            <CardHeader className="pb-2"><CardTitle className="text-sm">Saved scan presets (stored on this device)</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              {!presets.length && <p className="text-muted-foreground">No presets yet — build a custom scan and press Save Preset.</p>}
              {presets.map((p, i) => (
                <div key={p.name} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
                  {renaming === i ? (
                    <>
                      <Input className="h-7 w-48" value={renameVal} onChange={e => setRenameVal(e.target.value)} />
                      <Button size="sm" className="h-7" onClick={() => { const ps = [...presets]; ps[i] = { ...ps[i]!, name: renameVal.trim() || ps[i]!.name }; savePresets(ps); setRenaming(null); }}>Save</Button>
                    </>
                  ) : <span className="font-medium">{p.name}</span>}
                  <span className="text-muted-foreground">{p.cfg.groups.reduce((n, g) => n + g.conds.length, 0)} conditions · {p.cfg.groups.length} group(s) · join {p.cfg.groupJoin}</span>
                  <div className="ml-auto flex gap-1">
                    <Button size="sm" variant="outline" className="h-7" onClick={() => { setCustomCfg(cloneCfg(p.cfg)); setTab("custom"); toast.success(`Loaded "${p.name}"`); }}>Load</Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => savePresets([...presets, { name: `${p.name} copy`, cfg: cloneCfg(p.cfg) }])}><Copy className="h-3.5 w-3.5" /></Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => { setRenaming(i); setRenameVal(p.name); }}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-bear" onClick={() => savePresets(presets.filter((_, k) => k !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="history" className="mt-3">
          <Card className="bg-panel border-border">
            <CardHeader className="pb-2"><CardTitle className="text-sm">Scan history (last 50 runs, this device)</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="text-xs">When</TableHead><TableHead className="text-xs">Universe</TableHead>
                  <TableHead className="text-xs">Scanned</TableHead><TableHead className="text-xs">Failed</TableHead>
                  <TableHead className="text-xs">Full</TableHead><TableHead className="text-xs">Triggered</TableHead><TableHead className="text-xs">Partial</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {history.map((h, i) => (
                    <TableRow key={i}>
                      <TableCell className="text-xs">{ist(h.at)}</TableCell><TableCell className="text-xs">{h.universe}</TableCell>
                      <TableCell className="text-xs">{h.scanned}</TableCell><TableCell className="text-xs">{h.failed}</TableCell>
                      <TableCell className="text-xs text-bull">{h.full}</TableCell><TableCell className="text-xs text-gold">{h.triggered}</TableCell>
                      <TableCell className="text-xs">{h.partial}</TableCell>
                    </TableRow>
                  ))}
                  {!history.length && <TableRow><TableCell colSpan={7} className="py-6 text-center text-xs text-muted-foreground">No scans recorded yet.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
