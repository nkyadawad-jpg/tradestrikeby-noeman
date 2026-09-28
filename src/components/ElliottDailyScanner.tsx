import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plug, RefreshCw, TrendingDown, TrendingUp, Printer, CheckCircle2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { HP_INDICES, HP_FNO, HP_OTHER } from "@/lib/hp.functions";
import { scanElliottDaily, type EwSetup } from "@/lib/ew-daily.functions";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";

type Uni = "index" | "fno" | "other";
const BATCH = 8;
const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const day = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" });
const stTone: Record<EwSetup["status"], string> = { CONFIRMED: "border-bull text-bull", ACTIVE: "border-bull/60 text-bull", WAITING: "border-warn text-warn", EXTENDED: "border-border text-muted-foreground" };

type Filters = { symbol: string; pattern: string; family: string; direction: string; status: string; degree: string; minScore: string; minRR: string };
const EMPTY: Filters = { symbol: "", pattern: "ALL", family: "ALL", direction: "ALL", status: "ALL", degree: "ALL", minScore: "", minRR: "" };

export function ElliottDailyScanner() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanElliottDaily);
  const [connected, setConnected] = useState(false);
  const [unis, setUnis] = useState<Record<Uni, boolean>>({ index: true, fno: true, other: true });
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [setups, setSetups] = useState<EwSetup[]>([]);
  const [missing, setMissing] = useState<{ symbol: string; reason: string }[]>([]);
  const [f, setF] = useState<Filters>(EMPTY);
  const [sort, setSort] = useState<{ k: keyof EwSetup; asc: boolean }>({ k: "score", asc: false });
  const [open, setOpen] = useState<EwSetup | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  const universe = [
    ...(unis.index ? HP_INDICES.map(i => ({ symbol: i.label, universe: "index" as const })) : []),
    ...(unis.fno ? HP_FNO.map(s => ({ symbol: s, universe: "fno" as const })) : []),
    ...(unis.other ? HP_OTHER.map(s => ({ symbol: s, universe: "other" as const })) : []),
  ];

  async function run() {
    if (!universe.length) { toast.error("Pick at least one universe"); return; }
    setBusy(true); setSetups([]); setMissing([]); setProg({ done: 0, total: universe.length });
    try {
      for (let i = 0; i < universe.length; i += BATCH) {
        const r = await scan({ data: { items: universe.slice(i, i + BATCH) } });
        setSetups(p => [...p, ...r.setups]); setMissing(p => [...p, ...r.missing]);
        setProg({ done: Math.min(universe.length, i + BATCH), total: universe.length });
      }
      toast.success("Daily Elliott scan complete");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { setBusy(false); }
  }

  const opts = (k: keyof EwSetup) => Array.from(new Set(setups.map(s => String(s[k])))).sort();
  const rows = useMemo(() => setups.filter(s =>
    (!f.symbol || s.symbol.toLowerCase().includes(f.symbol.toLowerCase())) &&
    (f.pattern === "ALL" || s.pattern === f.pattern) && (f.family === "ALL" || s.family === f.family) &&
    (f.direction === "ALL" || s.direction === f.direction) && (f.status === "ALL" || s.status === f.status) &&
    (f.degree === "ALL" || s.degree === f.degree) &&
    (f.minScore === "" || s.score >= Number(f.minScore)) && (f.minRR === "" || s.rr >= Number(f.minRR)),
  ).sort((a, b) => { const x = a[sort.k] as number | string, y = b[sort.k] as number | string; const r = x < y ? -1 : x > y ? 1 : 0; return sort.asc ? r : -r; }), [setups, f, sort]);

  const exportRows = () => rows.map((s, i) => ({
    Rank: i + 1, Symbol: s.symbol, Universe: s.universe, Pattern: s.pattern, Family: s.family, Degree: s.degree, Direction: s.direction,
    "Current wave": s.waveNow, "Next wave": s.nextWave, Status: s.status, Price: s.price, Trigger: s.trigger, Entry: s.entry, Stop: s.stop,
    T1: s.t1, T2: s.t2, T3: s.t3, RR: s.rr, Score: s.score, Fibonacci: s.fib, Hold: s.hold,
    Timeline: s.timeline.map(t => `${t.wave} ~${day(t.likely)} (${day(t.earliest)}–${day(t.latest)}) @ ${t.price}`).join(" | "), Points: s.points.map(p => `${p.label}:${p.price} (${day(p.time)})`).join(" | "), Invalidation: s.invalidation, Guide: s.guide,
  }));

  const sel = (k: keyof Filters, list: string[]) => (
    <select value={f[k]} onChange={e => setF(p => ({ ...p, [k]: e.target.value }))} className="mt-1 h-6 w-full rounded border border-border bg-background px-1 text-[10px] font-normal normal-case">
      <option value="ALL">All</option>{list.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
  const num = (k: keyof Filters, ph: string) => (
    <Input value={f[k]} onChange={e => setF(p => ({ ...p, [k]: e.target.value }))} placeholder={ph} className="mt-1 h-6 px-1 text-[10px] font-normal" type="number" />
  );
  const H = ({ k, l, children }: { k: keyof EwSetup; l: string; children?: React.ReactNode }) => (
    <th className="px-2 py-1.5 text-left align-top">
      <button className="uppercase hover:text-gold" onClick={() => setSort(p => ({ k, asc: p.k === k ? !p.asc : false }))}>{l}{sort.k === k ? (sort.asc ? " ▲" : " ▼") : ""}</button>
      {children}
    </th>
  );
  const bulls = rows.filter(s => s.direction === "bull").length;

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm uppercase tracking-wide text-gold">C — Elliott Wave Daily Time Frame</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Positional (15 sessions – 1 month) Elliott counts on completed daily Fyers candles: impulse Wave 3 & 5, completed 5-wave impulses, ending diagonals, ABC zigzags, regular & expanded flats, Wave C setups and contracting triangles — each checked against Elliott rules at three wave degrees.</p>
            </div>
            {connected ? <Badge className="bg-bull text-primary-foreground">Fyers connected</Badge> : (
              <Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />Connect Fyers</a></Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {([["index", `Indices incl. Nifty 50, Bank, Fin, Sensex (${HP_INDICES.length})`], ["fno", `F&O stocks (${HP_FNO.length})`], ["other", `Other large/mid/small caps (${HP_OTHER.length})`]] as [Uni, string][]).map(([k, l]) => (
              <Button key={k} size="sm" variant={unis[k] ? "default" : "outline"} className={unis[k] ? "bg-gold text-primary-foreground hover:bg-gold/90" : ""} onClick={() => setUnis(p => ({ ...p, [k]: !p[k] }))}>{l}</Button>
            ))}
            <Button onClick={run} disabled={busy || !connected} className="ml-auto bg-gold text-primary-foreground hover:bg-gold/90">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}{busy ? `Scanning ${prog.done}/${prog.total}` : `Scan ${universe.length} charts`}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">A full scan takes roughly 10–15 minutes because of Fyers rate limits; results appear batch by batch. Every count is a rules-based probability — the stop shows exactly where the count is proven wrong.</p>
        </CardContent>
      </Card>

      {(setups.length > 0 || missing.length > 0) && (
        <Card ref={ref} className="bg-panel border-border">
          <CardHeader className="flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm">{rows.length} setups · <span className="text-bull">{bulls} bullish</span> · <span className="text-bear">{rows.length - bulls} bearish</span>{missing.length > 0 && <span className="ml-2 text-[11px] font-normal text-muted-foreground">{missing.length} unavailable</span>}</CardTitle>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setF(EMPTY)}>Clear filters</Button>
              <ExportButtons targetRef={ref} rows={exportRows} filename="elliott-daily" sheet="Elliott Daily" />
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[1100px] text-xs">
              <thead className="border-b border-border bg-muted/30 text-[10px] text-muted-foreground">
                <tr>
                  <H k="symbol" l="Symbol"><Input value={f.symbol} onChange={e => setF(p => ({ ...p, symbol: e.target.value }))} placeholder="Search" className="mt-1 h-6 px-1 text-[10px] font-normal" /></H>
                  <H k="pattern" l="Pattern">{sel("pattern", opts("pattern"))}</H>
                  <H k="family" l="Family">{sel("family", opts("family"))}</H>
                  <H k="degree" l="Degree">{sel("degree", opts("degree"))}</H>
                  <H k="direction" l="Bias">{sel("direction", ["bull", "bear"])}</H>
                  <H k="status" l="Status">{sel("status", ["CONFIRMED", "ACTIVE", "WAITING", "EXTENDED"])}</H>
                  <H k="price" l="Price" /><H k="trigger" l="Trigger" /><H k="stop" l="Stop" /><H k="t1" l="T1" /><H k="t2" l="T2" />
                  <H k="rr" l="R:R">{num("minRR", "min")}</H>
                  <H k="score" l="Score">{num("minScore", "min")}</H>
                </tr>
              </thead>
              <tbody>
                {rows.map(s => (
                  <tr key={`${s.symbol}-${s.pattern}-${s.direction}`} onClick={() => setOpen(s)} className="cursor-pointer border-b border-border/50 hover:bg-muted/30">
                    <td className="px-2 py-1.5 font-mono font-semibold">{s.symbol}<div className="text-[10px] font-normal text-muted-foreground">{s.universe === "fno" ? "F&O" : s.universe === "index" ? "Index" : "Cash"}</div></td>
                    <td className="px-2 py-1.5">{s.pattern}<div className="text-[10px] text-muted-foreground">{s.waveNow} → {s.nextWave}</div></td>
                    <td className="px-2 py-1.5">{s.family}</td>
                    <td className="px-2 py-1.5 text-[10px]">{s.degree}</td>
                    <td className="px-2 py-1.5">{s.direction === "bull" ? <span className="flex items-center gap-1 text-bull"><TrendingUp className="h-3 w-3" />Bull</span> : <span className="flex items-center gap-1 text-bear"><TrendingDown className="h-3 w-3" />Bear</span>}</td>
                    <td className="px-2 py-1.5"><Badge variant="outline" className={stTone[s.status]}>{s.status}</Badge></td>
                    <td className="px-2 py-1.5 font-mono">{fmt(s.price)}</td><td className="px-2 py-1.5 font-mono text-gold">{fmt(s.trigger)}</td>
                    <td className="px-2 py-1.5 font-mono text-bear">{fmt(s.stop)}</td><td className="px-2 py-1.5 font-mono text-bull">{fmt(s.t1)}</td><td className="px-2 py-1.5 font-mono text-bull">{fmt(s.t2)}</td>
                    <td className="px-2 py-1.5 font-mono">1:{s.rr}</td><td className="px-2 py-1.5 font-mono font-bold">{s.score}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={13} className="p-6 text-center text-muted-foreground">{busy ? "Scanning…" : "No setups match these filters."}</td></tr>}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
          {open && <Detail s={open} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Detail({ s }: { s: EwSetup }) {
  const bull = s.direction === "bull";
  return (
    <>
      <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2 font-mono">{s.symbol}<Badge variant="outline" className={stTone[s.status]}>{s.status}</Badge><span className="text-sm font-normal">{s.pattern}</span></DialogTitle></DialogHeader>
      <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="mr-1.5 h-4 w-4" />Print</Button></div>
      <TradePoster d={{
        module: "Elliott Wave · Daily", symbol: s.symbol, subtitle: `${s.pattern} · ${s.degree} · hold ${s.hold}`, direction: s.direction,
        badge: s.status, score: s.score, grade: s.family, entry: s.entry,
        entryType: s.status === "WAITING" ? `${bull ? "Buy" : "Sell"}-stop on daily close beyond trigger` : "Confirmed — near current price",
        entryNote: s.guide, stop: s.stop, t1: s.t1, t2: s.t2, t3: s.t3, risk: Math.abs(s.entry - s.stop), rr1: s.rr,
        rr2: Math.abs(s.entry - s.stop) > 0 ? +(Math.abs(s.t2 - s.entry) / Math.abs(s.entry - s.stop)).toFixed(2) : null,
        current: s.price, trigger: s.trigger,
        stats: [["Now", s.waveNow], ["Next", s.nextWave], ["RSI", String(s.rsi ?? "—")], ["Fib", s.fib.split(" (")[0]!]],
        invalidates: s.invalidation, candleAt: s.candleAt, filename: `elliott-daily-${s.symbol}`,
        chart: { candles: s.candles, timeframe: "Daily", points: s.points, nextWave: s.nextWave, confidence: s.score },
      }} />
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-md border border-border p-3 text-xs">
          <div className="mb-2 text-[10px] uppercase text-gold">Wave points (completed daily candles)</div>
          <table className="w-full font-mono"><tbody>{s.points.map(p => <tr key={p.label + p.time}><td className="pr-2 font-bold text-gold">{p.label}</td><td>₹{fmt(p.price)}</td><td className="text-right text-muted-foreground">{day(p.time)}</td></tr>)}</tbody></table>
          <div className="mt-2 text-muted-foreground">{s.fib}</div>
        </div>
        <div className="rounded-md border border-border p-3 text-xs">
          <div className="mb-2 text-[10px] uppercase text-gold">Elliott rule check</div>
          <ul className="space-y-1">{s.rules.map(r => <li key={r.rule} className="flex gap-1.5">{r.pass ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-bull" /> : <XCircle className="h-3.5 w-3.5 shrink-0 text-bear" />}{r.rule}</li>)}</ul>
        </div>
      </div>
      <div className="rounded-md border border-border p-3 text-xs">
        <div className="mb-2 text-[10px] uppercase text-gold">Wave time & price projections (Fibonacci time cycles)</div>
<table className="w-full"><thead className="text-[10px] text-muted-foreground"><tr><th className="text-left">Next wave</th><th className="text-left">Price</th><th className="text-left">Earliest</th><th className="text-left">Most likely</th><th className="text-left">Latest</th><th className="text-right">Chance</th></tr></thead>
          <tbody className="font-mono">{s.timeline.map(t => <tr key={t.wave} className="border-t border-border/50"><td className="py-1 font-sans font-semibold">{t.wave}<div className="text-[10px] font-normal text-muted-foreground">{t.basis}</div></td><td>₹{fmt(t.price)}</td><td>{day(t.earliest)}</td><td className="font-bold text-gold">{day(t.likely)}</td><td>{day(t.latest)}</td><td className={`text-right font-bold ${t.prob >= 65 ? "text-bull" : t.prob >= 50 ? "text-gold" : "text-bear"}`}>{t.prob}%</td></tr>)}</tbody></table>
        <p className="mt-2 text-[10px] text-muted-foreground">Chance = estimated probability that the wave reaches its projected price zone, from Elliott study base rates adjusted by this count's rule and Fibonacci fit. Dates count trading sessions (weekends skipped, holidays not). Each window starts from the previous wave's most-likely date. Time projections are the least reliable part of Elliott analysis — use the price levels and stop for decisions, and the dates as a planning window.</p>
      </div>
      <div className="rounded-md border border-border p-3 text-xs">
        <div className="mb-1 text-[10px] uppercase text-gold">Analyst view</div>
        <p className="mb-2">{s.guide}</p>
        <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">{s.reasons.map(r => <li key={r}>{r}</li>)}</ul>
        <p className="mt-2"><span className="text-bear">Count is wrong if: </span>{s.invalidation}. Suggested holding: {s.hold}. Research only — not investment advice.</p>
      </div>
    </>
  );
}
