import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExportButtons } from "@/components/ExportButtons";
import { TradePoster } from "@/components/TradePoster";
import { appendScanLog } from "@/lib/trade-log";
import { fyersStatus, scanOptionBreakouts, OBO_DEFAULT_UNIVERSE, type OboHit, type OboMissing } from "@/lib/obo.functions";
import { FNO_INDICES, FNO_STOCKS, FNO_UNIVERSE } from "@/lib/fno-universe";
import { DEFAULT_OBO, to1h } from "@/lib/obo-scan";
import type { Candle } from "@/lib/indicators";
import { toast } from "sonner";
import { Loader2, Plug, RefreshCw } from "lucide-react";

export function OptionBreakoutScanner() {
  const status = useServerFn(fyersStatus);
  const scan = useServerFn(scanOptionBreakouts);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [symbols, setSymbols] = useState(OBO_DEFAULT_UNIVERSE.join(", "));
  const [mode, setMode] = useState<"early" | "confirmed">("confirmed");
  const [nearby, setNearby] = useState(true);
  const [expiryIndex, setExpiryIndex] = useState(0);
  const [minVolume, setMinVolume] = useState(DEFAULT_OBO.minVolume);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ hits: OboHit[]; missing: OboMissing[]; ranAt: number; checked: number; noSetup: number } | null>(null);
  const [open, setOpen] = useState<OboHit | null>(null);
  const [sortBy, setSortBy] = useState<"prob" | "volume" | "rr">("prob");
  const [f, setF] = useState({ ema20: false, ema50: false, ema200: false, rsiMin: "", rsiMax: "", bb5: false, bb15: false, bb60: false });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("fyers");
    if (p && p !== "connected") toast.error(`Fyers login: ${p.replace(/_/g, " ")}`);
    status().then(s => setConnected(s.connected)).catch(() => setConnected(false));
  }, []);

  async function run() {
    setBusy(true);
    try {
      const list = symbols.split(/[\s,]+/).map(s => s.trim()).filter(Boolean).slice(0, 300);
      const BATCH = 2;
      const r = { hits: [] as OboHit[], missing: [] as OboMissing[], ranAt: Date.now(), checked: 0, noSetup: 0 };
      const tid = toast.loading(`Scanning 0/${list.length}…`);
      for (let i = 0; i < list.length; i += BATCH) {
        const chunk = list.slice(i, i + BATCH);
        let part;
        try {
          part = await scan({ data: { symbols: chunk, nearby, expiryIndex, config: { mode, minVolume } } });
        } catch (e) {
          const msg = e instanceof Error ? e.message : "request failed";
          if (/not connected|expired/i.test(msg)) { toast.dismiss(tid); setConnected(false); throw e; }
          r.missing.push(...chunk.map(s => ({ underlying: s, symbol: "—", reason: `OPTION DATA UNAVAILABLE — ${msg.slice(0, 100)}` } as OboMissing)));
          setRes({ ...r });
          continue;
        }
        if (part.authError) { toast.dismiss(tid); setConnected(false); throw new Error(part.authError); }
        r.hits.push(...part.hits); r.missing.push(...part.missing); r.checked += part.checked; r.noSetup += part.noSetup;
        r.hits.sort((a, b) => b.score - a.score);
        setRes({ ...r, ranAt: part.ranAt });
        toast.loading(`Scanning ${Math.min(i + BATCH, list.length)}/${list.length}…`, { id: tid });
      }
      toast.dismiss(tid);
      appendScanLog(r.hits.map(h => ({ kind: "options" as const, symbol: h.symbol, label: h.label, setup: h.stage, bias: h.side === "CE" ? "Bullish" : "Bearish", price: h.price, rsi: h.rsi15, score: h.score, notes: h.reason })));
      toast.success(r.hits.length ? `${r.hits.length} option setups found` : `Scan done — ${r.checked} contracts checked, no active breakout right now`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Scan failed");
    } finally { setBusy(false); }
  }

  const cmp = (a: OboHit, b: OboHit) => {
    const la = a.liquidity === "Liquid" ? 1 : 0, lb = b.liquidity === "Liquid" ? 1 : 0;
    if (sortBy === "volume") return b.volume - a.volume || b.score - a.score;
    if (sortBy === "rr") return plan(b).rr - plan(a).rr || b.score - a.score;
    return lb - la || b.score - a.score || b.volume - a.volume;
  };
  const pass = (h: OboHit) => {
    if (f.ema20 && !(h.ema20 != null && h.price > h.ema20)) return false;
    if (f.ema50 && !(h.ema50 != null && h.price > h.ema50)) return false;
    if (f.ema200 && !(h.ema200 != null && h.price > h.ema200)) return false;
    if (f.rsiMin !== "" && h.rsi15 < Number(f.rsiMin)) return false;
    if (f.rsiMax !== "" && h.rsi15 > Number(f.rsiMax)) return false;
    if (f.bb5 && !h.bb?.["5m"]?.ok) return false;
    if (f.bb15 && !h.bb?.["15m"]?.ok) return false;
    if (f.bb60 && !h.bb?.["1h"]?.ok) return false;
    return true;
  };
  const shown = res?.hits.filter(pass) ?? [];
  const calls = shown.filter(h => h.side === "CE").sort(cmp);
  const puts = shown.filter(h => h.side === "PE").sort(cmp);
  const toggle = (k: "ema20" | "ema50" | "ema200" | "bb5" | "bb15" | "bb60") => setF(p => ({ ...p, [k]: !p[k] }));

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm uppercase tracking-wide text-gold">Options Structure Breakout Scanner</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Signals come from the option contract's own 15M + 1H chart (Fyers). Spot is used only to find ATM strikes.</p>
            </div>
            {connected ? <Badge className="bg-bull text-primary-foreground">Fyers connected</Badge> : (
              <Button asChild variant="outline" size="sm"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />Connect Fyers</a></Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setSymbols(FNO_UNIVERSE.join(", "))}>All F&amp;O ({FNO_UNIVERSE.length})</Button>
            <Button size="sm" variant="outline" onClick={() => setSymbols(FNO_INDICES.join(", "))}>Indices only</Button>
            <Button size="sm" variant="outline" onClick={() => setSymbols([...FNO_INDICES, ...FNO_STOCKS.slice(0, 25)].join(", "))}>Quick 30</Button>
            <span className="font-mono text-[11px] text-muted-foreground">
              {symbols.split(/[\s,]+/).filter(Boolean).length} selected · max 300
            </span>
          </div>
          <Textarea value={symbols} onChange={e => setSymbols(e.target.value)} rows={4} className="font-mono text-xs" placeholder="Underlyings, comma separated" />
          <p className="text-[11px] text-muted-foreground">A full F&amp;O scan checks every ATM ±1 call and put and can take several minutes.</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Select value={mode} onValueChange={v => setMode(v as "early" | "confirmed")}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="confirmed">CONFIRMED mode</SelectItem><SelectItem value="early">EARLY mode</SelectItem></SelectContent>
            </Select>
            <Select value={String(expiryIndex)} onValueChange={v => setExpiryIndex(Number(v))}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>{["Nearest expiry", "2nd expiry", "3rd expiry"].map((l, i) => <SelectItem key={i} value={String(i)}>{l}</SelectItem>)}</SelectContent>
            </Select>
            <label className="flex items-center gap-2 rounded-md border border-border px-2 text-xs"><Switch checked={nearby} onCheckedChange={setNearby} />ATM ±1 strike</label>
            <label className="flex items-center gap-2 rounded-md border border-border px-2 text-xs">Min vol<Input type="number" value={minVolume} onChange={e => setMinVolume(Number(e.target.value) || 0)} className="h-8 border-0 p-0 font-mono" /></label>
            <Button onClick={run} disabled={busy || !connected} className="h-10 bg-gold text-primary-foreground hover:bg-gold/90">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}{busy ? "Scanning…" : "Scan / Refresh"}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Rank results by</span>
            <Select value={sortBy} onValueChange={v => setSortBy(v as "prob" | "volume" | "rr")}>
              <SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="prob">High probability (liquid → score → volume)</SelectItem>
                <SelectItem value="volume">Highest volume</SelectItem>
                <SelectItem value="rr">Best risk : reward</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="rounded-md border border-border p-2">
            <div className="mb-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">Filter results (option chart) — applies instantly, no rescan needed</div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              {([["ema20", "Price > 20 EMA"], ["ema50", "Price > 50 EMA"], ["ema200", "Price > 200 EMA"]] as const).map(([k, l]) => (
                <label key={k} className="flex items-center gap-1.5"><Switch checked={f[k]} onCheckedChange={() => toggle(k)} />{l}</label>
              ))}
              <label className="flex items-center gap-1.5">15M RSI from
                <Input type="number" value={f.rsiMin} onChange={e => setF(p => ({ ...p, rsiMin: e.target.value }))} placeholder="55" className="h-7 w-16 font-mono" />
                to<Input type="number" value={f.rsiMax} onChange={e => setF(p => ({ ...p, rsiMax: e.target.value }))} placeholder="65" className="h-7 w-16 font-mono" />
              </label>
              <span className="text-muted-foreground">Bollinger upper band challenged:</span>
              {([["bb5", "5M"], ["bb15", "15M"], ["bb60", "1H"]] as const).map(([k, l]) => (
                <label key={k} className="flex items-center gap-1.5"><Switch checked={f[k]} onCheckedChange={() => toggle(k)} />{l}</label>
              ))}
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setF({ ema20: false, ema50: false, ema200: false, rsiMin: "", rsiMax: "", bb5: false, bb15: false, bb60: false })}>Clear</Button>
            </div>
          </div>
          {res && <p className="font-mono text-[11px] text-muted-foreground">Last run {new Date(res.ranAt).toLocaleTimeString("en-IN")} · {res.checked} contracts checked · {res.noSetup} without structure · {res.hits.length} setups · {shown.length} after filters · {res.missing.length} OPTION DATA UNAVAILABLE</p>}
        </CardContent>
      </Card>

      <div ref={ref} className="space-y-4">
        {res && <Section title="CALL BUY SETUPS" rows={calls} onOpen={setOpen} />}
        {res && <Section title="PUT BUY SETUPS" rows={puts} onOpen={setOpen} />}
        {res && res.missing.length > 0 && (
          <Card className="bg-panel border-border"><CardContent className="space-y-0.5 p-3 text-[11px] text-warn">
            {res.missing.slice(0, 15).map((m, i) => <div key={i}>{m.underlying} {m.symbol !== "—" ? m.symbol : ""}: {m.reason}</div>)}
          </CardContent></Card>
        )}
      </div>
      {res && res.hits.length > 0 && (
        <ExportButtons targetRef={ref} filename="option-breakouts" sheet="Option Breakouts" rows={() => shown.map(h => ({
          Signal: h.label, Underlying: h.underlying, Spot: h.spot, Contract: h.symbol, Strike: h.strike, Type: h.side, Expiry: h.expiry,
          "Option price": h.price, Entry: plan(h).entry, Stop: plan(h).stop, Target: plan(h).target, "R:R": plan(h).rr, Volume: h.volume,
          "15M chg %": h.chgPct, "1H trend": h.trend1h, "15M structure": h.structure15, Level: h.level,
          "RSI 15M": h.rsi15, "RSI 1H": h.rsi1h, "Vol ratio": h.volRatio, "Distance %": h.distPct, Liquidity: h.liquidity,
          "EMA 20": h.ema20 ?? "—", "EMA 50": h.ema50 ?? "—", "EMA 200": h.ema200 ?? "—",
          "BB 5M": h.bb?.["5m"]?.state ?? "—", "BB 15M": h.bb?.["15m"]?.state ?? "—", "BB 1H": h.bb?.["1h"]?.state ?? "—",
          Stage: h.stage, Score: h.score, Reason: h.reason,
        }))} />
      )}

      <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {open && <Detail h={open} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Trade plan from real calculated levels: entry = current option price, stop = invalidation, target = next swing high (or 2R projection). */
function plan(h: OboHit) {
  const entry = h.price;
  const stop = Math.min(h.invalidation, entry * 0.999);
  const risk = Math.max(entry - stop, 0.01);
  const projected = !h.target || h.target <= entry;
  const target = projected ? Math.round((entry + 2 * risk) * 100) / 100 : h.target!;
  const rr = Math.round(((target - entry) / risk) * 100) / 100;
  return { entry, stop: Math.round(stop * 100) / 100, target, rr, projected };
}

function Section({ title, rows, onOpen }: { title: string; rows: OboHit[]; onOpen: (h: OboHit) => void }) {
  return (
    <Card className="bg-panel border-border">
      <CardHeader className="pb-2"><CardTitle className="text-sm uppercase tracking-wide text-gold">{title} ({rows.length})</CardTitle></CardHeader>
      <CardContent className="overflow-x-auto">
        {rows.length === 0 ? <p className="text-xs text-muted-foreground">No active structure on these option charts right now.</p> : (
          <Table>
            <TableHeader><TableRow>
              {["#", "Signal", "Contract", "Entry", "Stop", "Target", "R:R", "Volume", "Vol×", "Liquidity", "RSI 15M/1H", "EMA 20/50/200", "BB 5M·15M·1H", "Dist %", "Score"].map(h => <TableHead key={h}>{h}</TableHead>)}
            </TableRow></TableHeader>
            <TableBody>
              {rows.map((h, idx) => { const p = plan(h); return (
                <TableRow key={h.symbol} className="cursor-pointer" onClick={() => onOpen(h)}>
                  <TableCell className="font-mono text-xs">{idx + 1}</TableCell>
                  <TableCell className="text-xs">{h.label}<div className="text-[10px] text-muted-foreground">{h.mode.toUpperCase()} · {h.candleState}</div></TableCell>
                  <TableCell className="font-mono text-xs">{h.underlying} {h.strike} {h.side}<div className="text-[10px] text-muted-foreground">{h.expiry} · {h.moneyness} · spot {h.spot}</div></TableCell>
                  <TableCell className="font-mono text-xs">₹{p.entry}</TableCell>
                  <TableCell className="font-mono text-xs text-bear">₹{p.stop}</TableCell>
                  <TableCell className="font-mono text-xs text-bull">₹{p.target}{p.projected && <div className="text-[10px] text-muted-foreground">2R proj.</div>}</TableCell>
                  <TableCell className={`font-mono text-xs font-bold ${p.rr >= 2 ? "text-bull" : p.rr >= 1 ? "text-gold" : "text-bear"}`}>1:{p.rr}</TableCell>
                  <TableCell className="font-mono text-xs">{h.volume.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="font-mono text-xs">{h.volRatio}</TableCell>
                  <TableCell className="text-xs">{h.liquidity}<div className="text-[10px] text-muted-foreground">spread {h.spreadPct}%</div></TableCell>
                  <TableCell className="font-mono text-xs">{h.rsi15}/{h.rsi1h}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {[h.ema20, h.ema50, h.ema200].map((e, i) => <span key={i} className={e == null ? "text-muted-foreground" : h.price > e ? "text-bull" : "text-bear"}>{i ? " / " : ""}{e == null ? "—" : h.price > e ? "▲" : "▼"}</span>)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {(["5m", "15m", "1h"] as const).map((t, i) => { const b = h.bb?.[t]; return <span key={t} title={b ? `${t.toUpperCase()} ${b.state} · U ${b.upper} M ${b.mid} L ${b.lower}` : `${t} unavailable`} className={!b ? "text-muted-foreground" : b.ok ? "text-bull" : "text-muted-foreground"}>{i ? " · " : ""}{!b ? "—" : b.ok ? "✓" : "✗"}</span>; })}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{h.distPct}<div className="text-[10px]">{h.freshness}</div></TableCell>
                  <TableCell className="font-mono text-sm font-bold text-gold">{h.score}</TableCell>
                </TableRow>
              ); })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function Detail({ h }: { h: OboHit }) {
  const [tf, setTf] = useState<"15" | "60">("15");
  const cs = tf === "15" ? h.candles : to1h(h.candles);
  return (
    <>
      <DialogHeader><DialogTitle className="text-base">{h.label}</DialogTitle></DialogHeader>
      <OboPoster h={h} />
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-1 font-mono sm:grid-cols-4">
          <span>{h.underlying} · Spot {h.spot}</span><span>ATM {h.atm}</span><span>{h.symbol}</span><span>Expiry {h.expiry}</span>
          <span>CMP ₹{h.price}</span><span>Level ₹{h.level}</span><span className="text-bear">Invalidation ₹{h.invalidation}</span><span className="text-bull">Target {h.target ? `₹${h.target}` : "—"}</span>
          <span>1H: {h.trend1h}</span><span>{h.structure15}</span><span>Spread {h.spreadPct}%</span><span>OI {h.oi ?? "—"} ({h.oiChg ?? "—"})</span>
          {h.signalTime && <span className="col-span-2">Signal {new Date(h.signalTime).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} · {h.minsSinceOpen} min after open</span>}
        </div>
        {h.intrabarWarning && <Badge variant="outline" className="text-warn">{h.intrabarWarning}</Badge>}
        <div className="grid grid-cols-1 gap-1 rounded-md border border-border p-2 font-mono sm:grid-cols-2">
          <span>EMA 20 {h.ema20 ?? "—"} · 50 {h.ema50 ?? "—"} · 200 {h.ema200 ?? "—"} (15M option chart)</span>
          {(["5m", "15m", "1h"] as const).map(t => { const b = h.bb?.[t]; return (
            <span key={t} className={b?.ok ? "text-bull" : ""}>{b?.ok ? "✓" : "✗"} BB {t.toUpperCase()}: {b ? `${b.state} (close ${b.close}, upper ${b.upper}, mid ${b.mid})` : "unavailable"}</span>
          ); })}
        </div>
        <div className="flex gap-2">
          {(["15", "60"] as const).map(t => <Button key={t} size="sm" variant={tf === t ? "default" : "outline"} onClick={() => setTf(t)}>{t === "15" ? "15M" : "1H"}</Button>)}
        </div>
        <OptionChart c={cs} h={h} showStructure={tf === "15"} />
        <div className="rounded-md border border-border p-2">
          <div className="mb-1 text-[10px] uppercase text-muted-foreground">Why this signal? · Score {h.score}/100</div>
          <ul className="space-y-0.5">{h.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
          <div className="mt-2 grid grid-cols-2 gap-1 font-mono sm:grid-cols-4">{h.breakdown.map(b => <span key={b.k}>{b.k}: {b.pts}/{b.max}</span>)}</div>
        </div>
        <p className="text-[11px] text-muted-foreground">Buy-only. Educational use, not investment advice.</p>
      </div>
    </>
  );
}

/** Option trade plan poster: entry near current premium, stop at invalidation, target = next swing or 2R projection. */
function OboPoster({ h }: { h: OboHit }) {
  const p = plan(h);
  const near = Math.abs(h.price - h.level) / (h.price || 1) <= 0.05;
  const type = near ? "Buy near" : "Buy limit on pullback";
  const note = near
    ? `Premium is close to the breakout level ₹${h.level}; zone ₹${Math.min(p.entry, h.level)} – ₹${Math.max(p.entry, h.level)}.`
    : `Premium has moved away from ₹${h.level} — place a limit near the level instead of chasing.`;
  return (
    <TradePoster d={{
      module: "Option Breakouts", symbol: `${h.underlying} ${h.strike} ${h.side}`, subtitle: `${h.symbol} · Expiry ${h.expiry} · ${h.moneyness}`,
      direction: "bull", badge: h.stage, score: h.score, grade: h.liquidity,
      entry: p.entry, entryType: type, entryNote: note, stop: p.stop, t1: p.target,
      risk: Math.max(p.entry - p.stop, 0.01), rr1: p.rr, current: h.price, trigger: h.level,
      stats: [["RSI 15M", String(h.rsi15)], ["Vol ×", String(h.volRatio)], ["Volume", h.volume.toLocaleString("en-IN")], ["Spread %", String(h.spreadPct)]],
      invalidates: `Option premium closing below ₹${h.invalidation} on the 15M chart.`, candleAt: h.signalTime ?? Date.now(),
      filename: `${h.underlying}-${h.strike}${h.side}-plan`,
    }} />
  );
}

function OptionChart({ c, h, showStructure }: { c: Candle[]; h: OboHit; showStructure: boolean }) {
  const W = 720, P = 220, R = 60, V = 50, n = c.length;
  if (!n) return null;
  const lines = [h.level, h.invalidation, ...(h.target ? [h.target] : [])];
  const hi = Math.max(...c.map(x => x.h), ...lines), lo = Math.min(...c.map(x => x.l), ...lines);
  const bw = W / n, y = (v: number) => P - ((v - lo) / (hi - lo || 1)) * (P - 10) - 5;
  const vmax = Math.max(...c.map(x => x.v), 1);
  const rs = showStructure ? h.rsi : [];
  const ry = (v: number) => P + R - (v / 100) * R;
  return (
    <svg viewBox={`0 0 ${W} ${P + R + V}`} className="w-full rounded-md border border-border bg-background/40">
      {c.map((b, i) => {
        const x = i * bw + bw / 2, up = b.c >= b.o, col = up ? "hsl(var(--bull))" : "hsl(var(--bear))";
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={y(b.h)} y2={y(b.l)} stroke={col} />
            <rect x={x - bw * 0.35} width={bw * 0.7} y={y(Math.max(b.o, b.c))} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))} fill={col}
              stroke={showStructure && i === h.breakIdx ? "hsl(var(--gold))" : "none"} strokeWidth={2} />
            <rect x={x - bw * 0.35} width={bw * 0.7} y={P + R + V - (b.v / vmax) * V} height={(b.v / vmax) * V} fill="hsl(var(--muted-foreground))" opacity={0.5} />
          </g>
        );
      })}
      {[[h.level, "gold", "Level"], [h.invalidation, "bear", "Stop"], ...(h.target ? [[h.target, "bull", "Target"]] : [])].map(([v, col, l]) => (
        <g key={String(l)}><line x1={0} x2={W} y1={y(Number(v))} y2={y(Number(v))} stroke={`hsl(var(--${col}))`} strokeDasharray="4 3" />
          <text x={4} y={y(Number(v)) - 2} fontSize={10} fill={`hsl(var(--${col}))`}>{l} {v}</text></g>
      ))}
      {showStructure && h.trend && (
        <line x1={h.trend.i1 * bw + bw / 2} y1={y(h.trend.v1)} x2={W} y2={y(h.trend.v1 + ((h.trend.v2 - h.trend.v1) / (h.trend.i2 - h.trend.i1)) * (n - 1 - h.trend.i1))} stroke="hsl(var(--gold))" strokeWidth={1.5} />
      )}
      {showStructure && h.swingHighs.map(i => c[i] && <circle key={"h" + i} cx={i * bw + bw / 2} cy={y(c[i]!.h) - 4} r={2.5} fill="hsl(var(--bear))" />)}
      {showStructure && h.swingLows.map(i => c[i] && <circle key={"l" + i} cx={i * bw + bw / 2} cy={y(c[i]!.l) + 4} r={2.5} fill="hsl(var(--bull))" />)}
      {[40, 50, 60].map(l => <line key={l} x1={0} x2={W} y1={ry(l)} y2={ry(l)} stroke="hsl(var(--border))" strokeDasharray="2 3" />)}
      {rs.length > 1 && <polyline fill="none" stroke="hsl(var(--gold))" points={rs.map((v, i) => `${i * bw + bw / 2},${ry(v)}`).join(" ")} />}
    </svg>
  );
}
