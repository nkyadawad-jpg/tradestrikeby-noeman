import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Plug, RefreshCw, Star, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { scanInvest, II_UNIVERSE, II_ALL, type IiResult } from "@/lib/invest.functions";
import { HORIZON_LABEL, II_CLASSES, II_STATUSES, type Horizon, type TfSnap } from "@/lib/invest-scan";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";

const WL_KEY = "ii-watchlist";
const RES_KEY = "tw-results";
const MIN_SCORE = 70;
const ttCls = (t?: string) => t === "MOMENTUM BULLISH" ? "text-bull" : t === "MOMENTUM BEARISH" ? "text-bear" : "text-gold";
const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));

export function InvestingIntelligence() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanInvest);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [horizon, setHorizon] = useState<Horizon>("6m");
  const [scope, setScope] = useState<"all" | "fno" | "other" | "listed" | "nse" | "watch">("all");
  const [strategy, setStrategy] = useState<string>("all");
  const [minScore, setMinScore] = useState(MIN_SCORE);
  const [tt, setTt] = useState("all");
  const [st, setSt] = useState("all");
  const [rsi, setRsi] = useState({ m: "", w: "", d: "" });
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const stopRef = useRef(false);
  const [res, setRes] = useState<{ results: IiResult[]; missing: { symbol: string; reason: string }[]; at: number } | null>(null);
  const [open, setOpen] = useState<IiResult | null>(null);
  const [watch, setWatch] = useState<string[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    status().then(s => setConnected(s.connected)).catch(() => setConnected(false));
    try { setWatch(JSON.parse(localStorage.getItem(WL_KEY) ?? "[]")); } catch { /* ignore */ }
    try { const saved = localStorage.getItem(RES_KEY); if (saved) setRes(JSON.parse(saved)); } catch { /* ignore */ }
  }, []);
  const saveRes = (r: typeof res) => { setRes(r); try { if (r) localStorage.setItem(RES_KEY, JSON.stringify(r)); else localStorage.removeItem(RES_KEY); } catch { /* storage full */ } };
  const removeStock = (sym: string) => { if (res) saveRes({ ...res, results: res.results.filter(x => x.symbol !== sym) }); setWatch(p => { const n = p.filter(x => x !== sym); localStorage.setItem(WL_KEY, JSON.stringify(n)); return n; }); toast.success(`${sym} removed`); };
  const toggleWatch = (s: string) => setWatch(p => { const n = p.includes(s) ? p.filter(x => x !== s) : [...p, s]; localStorage.setItem(WL_KEY, JSON.stringify(n)); return n; });

  const list = useMemo(() => {
    const q = search.trim().toUpperCase();
    // Search and watchlist look across every NSE-listed company.
    let u: typeof II_ALL = scope === "nse" || scope === "listed" || scope === "watch" || q ? II_ALL : II_UNIVERSE;
    if (scope === "listed") u = u.filter(x => x.group === "listed");
    if (scope === "fno") u = u.filter(x => x.group === "fno");
    if (scope === "other") u = u.filter(x => x.group === "other");
    if (scope === "watch") u = u.filter(x => watch.includes(x.symbol));
    if (q) u = u.filter(x => x.symbol.includes(q));
    return u;
  }, [scope, search, watch]);

  async function run() {
    if (!list.length) return toast.error("No stocks selected");
    setBusy(true); stopRef.current = false;
    const r = { results: [] as IiResult[], missing: [] as { symbol: string; reason: string }[], at: Date.now() };
    const tid = toast.loading(`Scanning 0/${list.length}…`);
    try {
      const B = 5;
      for (let i = 0; i < list.length && !stopRef.current; i += B) {
        const part = await scan({ data: { items: list.slice(i, i + B), horizon } });
        r.results.push(...part.results); r.missing.push(...part.missing);
        r.results.sort((a, b) => b.score - a.score);
        saveRes({ ...r, results: r.results.filter(x => x.score >= MIN_SCORE), at: part.at });
        toast.loading(`Scanning ${Math.min(i + B, list.length)}/${list.length}…`, { id: tid });
      }
      toast.success(`${r.results.filter(x => x.score >= MIN_SCORE).length} setups with score ≥ ${MIN_SCORE}`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
    finally { toast.dismiss(tid); setBusy(false); }
  }

  const shown = (res?.results ?? []).filter(r => r.score >= Math.max(MIN_SCORE, minScore)
    && (tt === "all" || r.tradeType === tt)
    && (st === "all" || r.status === st)
    && (strategy === "all" || r.classes.includes(strategy as never))
    && (rsi.m === "" || (r.monthly.rsi ?? 0) >= Number(rsi.m))
    && (rsi.w === "" || (r.weekly.rsi ?? 0) >= Number(rsi.w))
    && (rsi.d === "" || (r.daily.rsi ?? 0) >= Number(rsi.d)));

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm uppercase tracking-wide text-gold">TIDE/WAVE Positional Setups</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">High-strength bullish stocks for 3 months, 6 months, 1 year & long-term holding · Monthly + Weekly + Daily from Fyers · completed candles only · only score ≥ 70 shown · Momentum = Stoch ≥ 70 & RSI ≥ 60 (bull) or RSI ≤ 40 & Stoch ≤ 30 (bear), otherwise Swing</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={connected ? "border-bull/30 bg-bull/15 text-bull" : "border-bear/30 bg-bear/15 text-bear"}>{connected ? "Fyers live" : "Fyers not connected"}</Badge>
              <Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect Fyers" : "Connect Fyers"}</a></Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Select value={horizon} onValueChange={v => setHorizon(v as Horizon)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(HORIZON_LABEL) as Horizon[]).map(h => <SelectItem key={h} value={h}>{HORIZON_LABEL[h]}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={scope} onValueChange={v => setScope(v as typeof scope)}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All stocks ({II_UNIVERSE.length})</SelectItem>
                <SelectItem value="fno">F&amp;O stocks</SelectItem>
                <SelectItem value="other">Nifty 500 non-F&amp;O</SelectItem>
                <SelectItem value="listed">Other NSE listed ({II_ALL.length - II_UNIVERSE.length})</SelectItem>
                <SelectItem value="nse">All NSE listed ({II_ALL.length})</SelectItem>
                <SelectItem value="watch">My watchlist ({watch.length})</SelectItem>
              </SelectContent>
            </Select>
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search any NSE symbol" className="h-10 font-mono" />
            {busy ? (
              <Button variant="outline" className="h-10" onClick={() => { stopRef.current = true; }}><Square className="mr-1.5 h-4 w-4" />Stop after batch</Button>
            ) : (
              <Button onClick={run} disabled={!connected} className="h-10 bg-gold text-primary-foreground hover:bg-gold/90"><RefreshCw className="mr-1.5 h-4 w-4" />Scan {list.length} stocks</Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">Each stock needs 3 years of daily history (3 Fyers requests), so the core 520 take ~15–20 minutes and all NSE listed (~2,300) around 1–1.5 hours; use Stop anytime. Results appear as they arrive.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border p-2 text-xs">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Filters (instant)</span>
            <Select value={strategy} onValueChange={setStrategy}>
              <SelectTrigger className="h-8 w-64"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All strategies</SelectItem>{II_CLASSES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
            <label className="flex items-center gap-1.5">Min score<Input type="number" min={MIN_SCORE} value={minScore} onChange={e => setMinScore(Math.max(MIN_SCORE, Number(e.target.value) || MIN_SCORE))} className="h-7 w-16 font-mono" /></label>
            <Select value={tt} onValueChange={setTt}>
              <SelectTrigger className="h-8 w-48"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Momentum + Swing</SelectItem><SelectItem value="MOMENTUM BULLISH">Momentum bullish</SelectItem><SelectItem value="MOMENTUM BEARISH">Momentum bearish</SelectItem><SelectItem value="SWING">Swing</SelectItem></SelectContent>
            </Select>
            <Select value={st} onValueChange={setSt}>
              <SelectTrigger className="h-8 w-52"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All statuses</SelectItem>{II_STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
            {(["m", "w", "d"] as const).map(k => (
              <label key={k} className="flex items-center gap-1.5">{k === "m" ? "Monthly" : k === "w" ? "Weekly" : "Daily"} RSI ≥
                <Input type="number" value={rsi[k]} onChange={e => setRsi(p => ({ ...p, [k]: e.target.value }))} placeholder={k === "d" ? "50" : "60"} className="h-7 w-14 font-mono" />
              </label>
            ))}
            <Button size="sm" variant="ghost" className="h-7" onClick={() => setRsi({ m: "60", w: "60", d: "50" })}>Strong RSI alignment</Button>
            <Button size="sm" variant="ghost" className="h-7" onClick={() => { setRsi({ m: "", w: "", d: "" }); setStrategy("all"); setTt("all"); setMinScore(MIN_SCORE); }}>Clear</Button>
            {res && <Button size="sm" variant="ghost" className="h-7 text-bear" onClick={() => { saveRes(null); toast.success("Saved results cleared"); }}><Trash2 className="mr-1 h-3.5 w-3.5" />Clear saved results</Button>}
          </div>
          {res && <p className="font-mono text-[11px] text-muted-foreground">Last update {new Date(res.at).toLocaleString("en-IN")} · {res.results.length} bullish · {shown.length} after filters · {res.missing.length} data errors</p>}
          {res && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {([
                ["Scanned", res.results.length + res.missing.length, "text-foreground"],
                ["Bullish candidates", res.results.length, "text-gold"],
                ["Strong momentum", res.results.filter(r => r.classes.includes("STRONG MOMENTUM")).length, "text-bull"],
                ["Breakout", res.results.filter(r => r.status === "BREAKOUT").length, "text-bull"],
                ["Bullish pullback", res.results.filter(r => r.status === "BULLISH PULLBACK").length, "text-warn"],
                ["Long-term leaders", res.results.filter(r => r.classes.includes("LONG-TERM TREND LEADER")).length, "text-bull"],
              ] as [string, number, string][]).map(([l, v, c]) => (
                <div key={l} className="rounded-md border border-border p-2 text-center">
                  <div className={`font-mono text-lg font-bold ${c}`}>{v}</div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div ref={ref}>
        {res && (
          <Card className="bg-panel border-border">
            <CardHeader className="pb-2"><CardTitle className="text-sm uppercase tracking-wide text-gold">{HORIZON_LABEL[horizon]} — ranked ({shown.length})</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {shown.length === 0 ? <p className="text-xs text-muted-foreground">No bullish candidates match these filters yet.</p> : (
                <Table>
                  <TableHeader><TableRow>
                    {["", "#", "Stock", "Price", "Category", "Trade type", "RSI M/W/D", "Trend M/W/D", "Mom 15D / 1M %", "3M / 6M / 1Y %", "RS 6M", "Vol acc.", "From 52W H", "Entry", "Invalidation", "Score", ""].map(h => <TableHead key={h}>{h}</TableHead>)}
                  </TableRow></TableHeader>
                  <TableBody>
                    {shown.map((r, i) => (
                      <TableRow key={r.symbol} className="cursor-pointer" onClick={() => setOpen(r)}>
                        <TableCell onClick={e => { e.stopPropagation(); toggleWatch(r.symbol); }}><Star className={`h-4 w-4 ${watch.includes(r.symbol) ? "fill-gold text-gold" : "text-muted-foreground"}`} /></TableCell>
                        <TableCell className="font-mono text-xs">{i + 1}</TableCell>
                        <TableCell className="font-mono text-xs font-bold">{r.symbol}<div className="text-[10px] font-normal text-muted-foreground">{r.group === "fno" ? "F&O" : r.group === "other" ? "Nifty 500" : "NSE listed"}</div></TableCell>
                        <TableCell className="font-mono text-xs">₹{fmt(r.price)}<div className={`text-[10px] ${r.changePct >= 0 ? "text-bull" : "text-bear"}`}>{r.changePct}%</div></TableCell>
                        <TableCell className="text-xs">{r.primary}<div className="text-[10px] text-muted-foreground">{r.rsiCategory}</div><Badge variant="outline" className={`mt-0.5 text-[9px] ${r.status === "OVEREXTENDED" || r.status === "TREND WEAKENING" ? "border-bear/30 text-bear" : r.status === "BULLISH PULLBACK" ? "border-warn/30 text-warn" : "border-bull/30 text-bull"}`}>{r.status}</Badge></TableCell>
                        <TableCell className={`text-xs font-semibold ${ttCls(r.tradeType)}`}>{r.tradeType ?? "—"}<div className="font-mono text-[10px] font-normal text-muted-foreground">Stoch {r.stochK ?? "—"} · RSI D {fmt(r.daily.rsi)}</div></TableCell>
                        <TableCell className="font-mono text-xs">{fmt(r.monthly.rsi)}/{fmt(r.weekly.rsi)}/{fmt(r.daily.rsi)}</TableCell>
                        <TableCell className="font-mono text-xs">{[r.monthly, r.weekly, r.daily].map((t, k) => <span key={k} className={t.trend === "Bullish" ? "text-bull" : t.trend === "Bearish" ? "text-bear" : "text-muted-foreground"}>{k ? " / " : ""}{t.trend === "Bullish" ? "▲" : t.trend === "Bearish" ? "▼" : "•"}</span>)}</TableCell>
                        <TableCell className="font-mono text-xs"><span className={(r.returns.d15 ?? 0) >= 0 ? "text-bull" : "text-bear"}>{r.returns.d15?.toFixed(1) ?? "—"}</span> / <span className={(r.returns.m1 ?? 0) >= 0 ? "text-bull" : "text-bear"}>{r.returns.m1?.toFixed(1) ?? "—"}</span></TableCell>
                        <TableCell className="font-mono text-xs">{r.returns.m3?.toFixed(1) ?? "—"} / {r.returns.m6?.toFixed(1) ?? "—"} / {r.returns.y1?.toFixed(1) ?? "—"}</TableCell>
                        <TableCell className={`font-mono text-xs ${(r.rs.m6 ?? 0) >= 0 ? "text-bull" : "text-bear"}`}>{r.rs.m6 ?? "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{r.accumRatio}×</TableCell>
                        <TableCell className="font-mono text-xs">{r.distHighPct}%</TableCell>
                        <TableCell className="font-mono text-xs">₹{fmt(r.entry)}</TableCell>
                        <TableCell className="font-mono text-xs text-bear">₹{fmt(r.invalidation)}</TableCell>
                        <TableCell className="font-mono text-sm font-bold text-gold">{r.score}<div className="text-[10px] font-normal text-muted-foreground">{r.grade}</div></TableCell>
                        <TableCell onClick={e => e.stopPropagation()}><Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-bear" title="Delete stock" onClick={() => removeStock(r.symbol)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        )}
        {res && res.missing.length > 0 && (
          <Card className="mt-4 bg-panel border-border"><CardContent className="space-y-0.5 p-3 text-[11px] text-warn">
            {res.missing.slice(0, 15).map((m, i) => <div key={i}>{m.symbol}: {m.reason}</div>)}
            {res.missing.length > 15 && <div>…and {res.missing.length - 15} more</div>}
          </CardContent></Card>
        )}
      </div>

      {res && shown.length > 0 && (
        <ExportButtons targetRef={ref} filename={`tide-wave-${horizon}`} sheet="TIDE-WAVE Positional" rows={() => shown.map(r => ({
          Stock: r.symbol, Group: r.group, Price: r.price, Category: r.primary, Status: r.status ?? "", "Trade type": r.tradeType ?? "", "Stochastic %K (D)": r.stochK ?? "", "All classes": r.classes.join(" | "), "RSI category": r.rsiCategory, "Weekly RSI trend": r.rsiTrendW ?? "",
          "RSI M": r.monthly.rsi ?? "—", "RSI W": r.weekly.rsi ?? "—", "RSI D": r.daily.rsi ?? "—",
          "Trend M": r.monthly.trend, "Trend W": r.weekly.trend, "Trend D": r.daily.trend,
          "Ret 15D %": r.returns.d15 ?? "—", "Ret 1M %": r.returns.m1 ?? "—", "Ret 3M %": r.returns.m3 ?? "—", "Ret 6M %": r.returns.m6 ?? "—", "Ret 1Y %": r.returns.y1 ?? "—",
          "RS 3M": r.rs.m3 ?? "—", "RS 6M": r.rs.m6 ?? "—", "RS 1Y": r.rs.y1 ?? "—", "Accumulation": r.accumRatio, "Vol 20/50": r.volRatio,
          "52W high": r.high52, "From 52W high %": r.distHighPct, "ATR %": r.atrPct, "Max DD 1Y %": r.maxDd1y,
          Entry: r.entry, "Entry type": r.entryType, Invalidation: r.invalidation, Targets: r.targets.map(t => `${t.label} ${t.value}`).join(" | "),
          Score: r.score, Grade: r.grade, Why: r.why.join(" "), Risks: r.risks.join(" "), "Entry note": r.entryNote, "Invalidation rule": r.invalidationNote, "Score breakdown": r.breakdown.map(b => `${b.k} ${b.pts}/${b.max} (${b.note})`).join(" | "), "Candle date": new Date(r.asOf).toLocaleDateString("en-IN"),
        }))} />
      )}

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {open && <Report r={open} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Report({ r }: { r: IiResult }) {
  const t1 = r.targets[0]?.value ?? r.high52, t2 = r.targets[1]?.value ?? null, t3 = r.targets[2]?.value ?? null;
  const risk = Math.max(r.entry - r.invalidation, 0.01);
  const rr = (t: number | null) => (t == null ? null : +((t - r.entry) / risk).toFixed(2));
  return (
    <>
      <DialogHeader><DialogTitle className="text-base">Investment Research Report — {r.symbol}</DialogTitle></DialogHeader>
      <TradePoster d={{
        module: `TIDE/WAVE Positional · ${HORIZON_LABEL[r.horizon]}`, symbol: r.symbol, subtitle: `${r.primary} · ${r.rsiCategory}`,
        direction: "bull", badge: r.primary, score: r.score, grade: r.grade,
        entry: r.entry, entryType: r.entryType, entryNote: r.entryNote, stop: r.invalidation, t1, t2, t3,
        risk: +risk.toFixed(2), rr1: rr(t1), rr2: rr(t2), current: r.price, trigger: null,
        stats: [["RSI M", fmt(r.monthly.rsi)], ["RSI W", fmt(r.weekly.rsi)], ["RSI D", fmt(r.daily.rsi)], ["Mom 15D", `${r.returns.d15?.toFixed(1) ?? "—"}%`], ["Mom 1M", `${r.returns.m1?.toFixed(1) ?? "—"}%`], ["RS 6M", `${r.rs.m6 ?? "—"}%`], ["Trade type", r.tradeType ?? "—"], ["Stoch %K", fmt(r.stochK)], ["Status", r.status ?? "—"], ["W RSI trend", r.rsiTrendW ?? "—"]],
        invalidates: r.invalidationNote + ` (₹${fmt(r.invalidation)}).`, candleAt: r.asOf, filename: `${r.symbol}-investment-card`,
        analysisDetails: {
          summary: `${r.symbol} qualifies as ${r.primary} for a ${HORIZON_LABEL[r.horizon].toLowerCase()} horizon with a score of ${r.score}/100 (${r.grade}). Classes: ${r.classes.join(", ")}.`,
          snapshots: ([['Monthly', r.monthly], ['Weekly', r.weekly], ['Daily', r.daily]] as [string, TfSnap][]).map(([label, t]) => ({
            label,
            lines: [`RSI ${fmt(t.rsi)} (prev ${fmt(t.rsiPrev)})`, `20 EMA ${fmt(t.e20)} · 50 EMA ${fmt(t.e50)}`, `Trend ${t.trend}`, `HH/HL ${t.hhhl ? "yes" : "no"}`],
          })),
          metrics: [["Momentum 15D", `${r.returns.d15?.toFixed(1) ?? "—"}%`], ["Momentum 1M", `${r.returns.m1?.toFixed(1) ?? "—"}%`], ["Daily EMA 20", fmt(r.ema.e20)], ["Daily EMA 50", fmt(r.ema.e50)], ["Daily EMA 100", fmt(r.ema.e100)], ["Daily EMA 200", fmt(r.ema.e200)], ["52W high", fmt(r.high52)], ["52W low", fmt(r.low52)], ["ATR", `${r.atrPct}%`], ["Max DD 1Y", `${r.maxDd1y}%`]],
          spark: { values: r.closes, label: "Daily close · last 1 year", level: r.invalidation, levelLabel: "INVALIDATION" },
          sections: [
            { title: "Why this stock qualifies", items: r.why },
            { title: "Upside reference levels", tone: "bull", items: r.targets.length ? r.targets.map(t => `${t.label}: ₹${fmt(t.value)}`) : ["At fresh highs — no overhead reference."] },
            { title: "Risks / invalidation", tone: "bear", items: [`${r.invalidationNote}: ₹${fmt(r.invalidation)}`, ...r.risks] },
          ],
          breakdown: r.breakdown.map(b => ({ label: b.k, points: `${b.pts}/${b.max}`, note: b.note })),
          note: "Research tool, not investment advice. No returns are guaranteed.",
        },
      }} />
      <div className="space-y-3 text-xs">
        <div className="rounded-md border border-border p-2">
          <div className="mb-1 text-[10px] uppercase text-muted-foreground">Executive summary</div>
          <p>{r.symbol} qualifies as <b>{r.primary}</b> for a {HORIZON_LABEL[r.horizon].toLowerCase()} horizon with a score of <b>{r.score}/100</b> ({r.grade}). Classes: {r.classes.join(", ")}.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {([["Monthly", r.monthly], ["Weekly", r.weekly], ["Daily", r.daily]] as [string, TfSnap][]).map(([l, t]) => (
            <div key={l} className="rounded-md border border-border p-2 font-mono">
              <div className="mb-1 text-[10px] uppercase text-gold">{l}</div>
              <div>RSI {fmt(t.rsi)} (prev {fmt(t.rsiPrev)})</div>
              <div>20 EMA {fmt(t.e20)} · 50 EMA {fmt(t.e50)}</div>
              <div className={t.trend === "Bullish" ? "text-bull" : t.trend === "Bearish" ? "text-bear" : ""}>Trend {t.trend}</div>
              <div>HH/HL {t.hhhl ? "yes" : "no"}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1 font-mono sm:grid-cols-4">
          <span>Daily EMA 20 {fmt(r.ema.e20)}</span><span>50 {fmt(r.ema.e50)}</span><span>100 {fmt(r.ema.e100)}</span><span>200 {fmt(r.ema.e200)}</span>
          <span>52W H {fmt(r.high52)}</span><span>52W L {fmt(r.low52)}</span><span>ATR {r.atrPct}%</span><span>Max DD {r.maxDd1y}%</span>
        </div>
        <Spark closes={r.closes} inv={r.invalidation} />
        <div className="rounded-md border border-border p-2">
          <div className="mb-1 text-[10px] uppercase text-muted-foreground">Why this stock qualifies</div>
          <ul className="list-disc space-y-0.5 pl-4">{r.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
        <div className="rounded-md border border-border p-2">
          <div className="mb-1 text-[10px] uppercase text-muted-foreground">Why score = {r.score}?</div>
          <div className="space-y-0.5">{r.breakdown.map(b => <div key={b.k} className="flex justify-between gap-2"><span>{b.k} <span className="text-muted-foreground">— {b.note}</span></span><b className="font-mono">{b.pts}/{b.max}</b></div>)}</div>
          {r.classes.includes("OVEREXTENDED — WAIT FOR PULLBACK") && <div className="mt-1 text-warn">−8 overextension penalty applied.</div>}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-md border border-border p-2">
            <div className="mb-1 text-[10px] uppercase text-muted-foreground">Upside reference levels</div>
            {r.targets.length ? r.targets.map(t => <div key={t.label} className="font-mono text-bull">{t.label}: ₹{fmt(t.value)}</div>) : <div>At fresh highs — no overhead reference.</div>}
          </div>
          <div className="rounded-md border border-border p-2">
            <div className="mb-1 text-[10px] uppercase text-muted-foreground">Risks / invalidation</div>
            <div className="text-bear">{r.invalidationNote}: ₹{fmt(r.invalidation)}</div>
            {r.risks.map((x, i) => <div key={i} className="text-warn">{x}</div>)}
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground">Research tool, not investment advice. No returns are guaranteed.</p>
      </div>
    </>
  );
}

function Spark({ closes, inv }: { closes: number[]; inv: number }) {
  const W = 720, H = 140, n = closes.length;
  if (n < 2) return null;
  const hi = Math.max(...closes, inv), lo = Math.min(...closes, inv);
  const y = (v: number) => H - ((v - lo) / (hi - lo || 1)) * (H - 10) - 5;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-md border border-border bg-background/40">
      <line x1={0} x2={W} y1={y(inv)} y2={y(inv)} stroke="hsl(var(--bear))" strokeDasharray="4 3" />
      <polyline fill="none" stroke="hsl(var(--gold))" strokeWidth={1.5} points={closes.map((c, i) => `${(i / (n - 1)) * W},${y(c)}`).join(" ")} />
      <text x={4} y={12} fontSize={10} fill="hsl(var(--muted-foreground))">Daily close · last 1 year</text>
    </svg>
  );
}
