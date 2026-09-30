import { useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { scanEmaSqueeze, type SqueezeSignal } from "@/lib/ema-squeeze.functions";
import { FNO_STOCKS } from "@/lib/fno-universe";
import { PA_UNIVERSE_500 } from "@/lib/pa-universe";
import { NSE_ALL } from "@/lib/nse-all";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";
import { downloadXlsx, stamp } from "@/lib/exporters";

type Tf = "5" | "15" | "60" | "240" | "D" | "W";
const TF_OPTS: [Tf, string][] = [["5", "5-Min"], ["15", "15-Min"], ["60", "1-Hour"], ["240", "4-Hour"], ["D", "Daily"], ["W", "Weekly"]];
const BATCH = 12;
const FNO_SET = new Set<string>(FNO_STOCKS);
const UNIVERSE = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500, ...NSE_ALL]))
  .filter(s => !s.startsWith("NIFTY") && !["SENSEX", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY"].includes(s)).slice(0, 1000);
const fmt = (x: number) => x.toLocaleString("en-IN", { maximumFractionDigits: 2 });

const rowOf = (s: SqueezeSignal) => ({
  Symbol: s.symbol, Segment: s.fno ? "F&O" : "Non-F&O", Timeframe: s.timeframe, Direction: s.direction, Status: s.status, Score: s.score,
  "Live price": s.ltp ?? "", "Signal close": s.price, Entry: s.entry, Stop: s.stop, "Target 1 (2R)": s.t1, "Target 2 (3R)": s.t2,
  "EMA spread %": s.emaSpreadPct, "BB width %": s.bbWidthPct, "BB width rank %": s.bbRank, "Squeeze candles": s.squeezeBars, "Volume x": s.volRatio,
  "BB upper": s.bbUpper, "BB lower": s.bbLower, "EMA 5": s.e5, "EMA 13": s.e13, "EMA 26": s.e26, Reasons: s.reasons.join("; "), "Candle time": new Date(s.asOf).toLocaleString("en-IN"),
});

export function EmaSqueeze() {
  const scan = useServerFn(scanEmaSqueeze);
  const [tf, setTf] = useState<Tf>("D");
  const [size, setSize] = useState(250);
  const [seg, setSeg] = useState<"all" | "fno" | "non">("all");
  const [dir, setDir] = useState<"all" | "BULL" | "BEAR">("all");
  const [st, setSt] = useState<"all" | "BREAKOUT" | "ABOUT TO BREAK">("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [sigs, setSigs] = useState<SqueezeSignal[]>([]);
  const [failed, setFailed] = useState(0);
  const [open, setOpen] = useState<SqueezeSignal | null>(null);
  const stop = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null);

  async function run() {
    const items = UNIVERSE.slice(0, size).map(s => ({ symbol: s, fno: FNO_SET.has(s) }));
    stop.current = false; setBusy(true); setSigs([]); setFailed(0); setProg({ done: 0, total: items.length });
    try {
      for (let i = 0; i < items.length && !stop.current; i += BATCH) {
        const r = await scan({ data: { items: items.slice(i, i + BATCH), tf } });
        if (r.error) { toast.error(r.error); break; }
        setSigs(p => [...p, ...r.signals]); setFailed(p => p + r.failed);
        setProg({ done: Math.min(items.length, i + BATCH), total: items.length });
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); }
  }

  const shown = useMemo(() => sigs.filter(s =>
    (seg === "all" || (seg === "fno" ? s.fno : !s.fno)) && (dir === "all" || s.direction === dir) && (st === "all" || s.status === st) && (!q || s.symbol.includes(q.toUpperCase())),
  ).sort((a, b) => (a.status === b.status ? b.score - a.score : a.status === "BREAKOUT" ? -1 : 1)), [sigs, seg, dir, st, q]);

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">5/13/26 EMAs squeezed together + Bollinger Band squeeze. <b>About to break</b> = still coiling; <b>Breakout</b> = completed candle closed outside the band after the squeeze. F&O first, then Nifty 500, then other NSE.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={tf} onValueChange={v => setTf(v as Tf)}>
          <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
          <SelectContent>{TF_OPTS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={String(size)} onValueChange={v => setSize(Number(v))}>
          <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
          <SelectContent>{[250, 500, 1000].map(n => <SelectItem key={n} value={String(n)}>{n.toLocaleString()} stocks</SelectItem>)}</SelectContent>
        </Select>
        {busy
          ? <Button size="sm" variant="destructive" onClick={() => { stop.current = true; }}>Stop ({prog.done}/{prog.total})</Button>
          : <Button size="sm" onClick={() => void run()}><RefreshCw className="mr-1.5 h-4 w-4" />Scan {size.toLocaleString()} stocks</Button>}
        {busy && <Loader2 className="h-4 w-4 animate-spin text-gold" />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={seg} onValueChange={v => setSeg(v as typeof seg)}>
          <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">F&O + Non-F&O</SelectItem><SelectItem value="fno">F&O only</SelectItem><SelectItem value="non">Non-F&O only</SelectItem></SelectContent>
        </Select>
        <Select value={dir} onValueChange={v => setDir(v as typeof dir)}>
          <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Bull + Bear</SelectItem><SelectItem value="BULL">Bull only</SelectItem><SelectItem value="BEAR">Bear only</SelectItem></SelectContent>
        </Select>
        <Select value={st} onValueChange={v => setSt(v as typeof st)}>
          <SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All statuses</SelectItem><SelectItem value="BREAKOUT">Breakout confirmed</SelectItem><SelectItem value="ABOUT TO BREAK">About to break</SelectItem></SelectContent>
        </Select>
        <Input className="h-8 w-40" placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} />
        <span className="text-xs text-muted-foreground">{shown.length} setups</span>
        <div className="ml-auto"><ExportButtons targetRef={tableRef} rows={() => shown.map(rowOf)} filename="ema-squeeze" sheet="EMA Squeeze" /></div>
      </div>

      <div ref={tableRef} className="overflow-x-auto rounded border">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 text-left text-muted-foreground">
            <tr>{["Symbol", "Side", "Status", "Score", "Price", "Entry", "Stop", "T1", "T2", "Squeeze", "BB width", ""].map(h => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map(s => (
              <tr key={s.symbol} className="cursor-pointer border-t hover:bg-muted/30" onClick={() => setOpen(s)}>
                <td className="px-2 py-1.5 font-semibold">{s.symbol} <Badge variant="outline" className={s.fno ? "ml-1 border-gold/30 bg-gold/15 text-gold" : "ml-1 text-muted-foreground"}>{s.fno ? "F&O" : "Non-F&O"}</Badge></td>
                <td className={`px-2 font-semibold ${s.direction === "BULL" ? "text-bull" : "text-bear"}`}>{s.direction}</td>
                <td className="px-2"><Badge variant="outline" className={s.status === "BREAKOUT" ? "border-bull/30 bg-bull/15 text-bull" : "border-gold/30 bg-gold/15 text-gold"}>{s.status}</Badge></td>
                <td className="px-2 font-mono">{s.score}</td>
                <td className="px-2 font-mono">{fmt(s.ltp ?? s.price)}{s.ltp != null && <span className={`ml-1 text-[10px] ${(s.ltpChg ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>LIVE {(s.ltpChg ?? 0) >= 0 ? "+" : ""}{s.ltpChg}%</span>}</td>
                <td className="px-2 font-mono">{fmt(s.entry)}</td>
                <td className="px-2 font-mono text-bear">{fmt(s.stop)}</td>
                <td className="px-2 font-mono text-bull">{fmt(s.t1)}</td>
                <td className="px-2 font-mono text-bull">{fmt(s.t2)}</td>
                <td className="px-2 font-mono">{s.squeezeBars} bars</td>
                <td className="px-2 font-mono">{s.bbWidthPct}%</td>
                <td className="px-2"><Button size="sm" variant="ghost" className="h-7" onClick={e => { e.stopPropagation(); void downloadXlsx([rowOf(s)], `ema-squeeze-${s.symbol}-${stamp()}`, s.symbol); }}>Excel</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="py-6 text-center text-xs text-muted-foreground">{busy ? "Scanning…" : "Run a scan to see EMA squeeze setups."}</p>}
      </div>
      {failed > 0 && <p className="text-[11px] text-muted-foreground">{failed} symbols skipped (not enough data or fetch error).</p>}

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {open && (<>
            <DialogHeader><DialogTitle>{open.symbol} · {open.fno ? "F&O" : "Non-F&O"} · {open.direction} · {open.status}</DialogTitle></DialogHeader>
            <TradePoster d={{
              module: "EMA Squeeze", symbol: open.symbol, subtitle: `${open.timeframe} · ${open.status} · ${open.fno ? "F&O" : "Non-F&O"}`,
              direction: open.direction === "BULL" ? "bull" : "bear", badge: open.status, score: open.score, grade: open.status,
              entry: open.entry, entryType: open.status === "BREAKOUT" ? (open.direction === "BULL" ? "Buy near" : "Sell near") : (open.direction === "BULL" ? "Buy above" : "Sell below"),
              entryNote: open.status === "BREAKOUT" ? "Breakout candle already closed outside the Bollinger Band; avoid chasing far above entry." : `Wait for a completed ${open.timeframe} close ${open.direction === "BULL" ? "above" : "below"} ${fmt(open.entry)}.`,
              stop: open.stop, t1: open.t1, t2: open.t2, risk: +Math.abs(open.entry - open.stop).toFixed(2), rr1: 2, rr2: 3,
              current: open.ltp ?? open.price,
              stats: [["EMA 5/13/26", `${fmt(open.e5)} / ${fmt(open.e13)} / ${fmt(open.e26)}`], ["EMA spread", `${open.emaSpreadPct}%`], ["BB band", `${fmt(open.bbLower)} – ${fmt(open.bbUpper)}`], ["BB width", `${open.bbWidthPct}% (rank ${open.bbRank}%)`], ["Squeeze", `${open.squeezeBars} candles`], ["Volume", `${open.volRatio}×`]],
              invalidates: `A ${open.timeframe} close ${open.direction === "BULL" ? "below" : "above"} ${fmt(open.stop)}`,
              candleAt: open.asOf, filename: `ema-squeeze-${open.symbol}`,
            }} />
            <ul className="list-disc space-y-1 pl-5 text-xs">{open.reasons.map(r => <li key={r}>{r}</li>)}</ul>
            <Button size="sm" variant="outline" onClick={() => void downloadXlsx([rowOf(open)], `ema-squeeze-${open.symbol}-${stamp()}`, open.symbol)}>Download this result (Excel)</Button>
          </>)}
        </DialogContent>
      </Dialog>
    </div>
  );
}
