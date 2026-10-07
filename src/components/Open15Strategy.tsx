import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { scanOpen15, type Open15Row } from "@/lib/obo-open15.functions";
import { FNO_UNIVERSE } from "@/lib/fno-universe";
import { toast } from "sonner";
import { Loader2, Square, Trash2 } from "lucide-react";

type SessionRow = Open15Row & { firstSeen: number; lastSeen: number };
const KEY = "obo_open15_session_v1";
const IST = 5.5 * 3600_000;
const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
const istMin = (t = Date.now()) => { const d = new Date(t + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const OPEN = 9 * 60 + 15, CLOSE = 15 * 60 + 30;
const fmt = (t: number) => new Date(t + IST).toISOString().slice(11, 16);
function loadSession(): SessionRow[] {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? "null"); return j && j.day === istDay() && istMin() < CLOSE ? j.rows : []; } catch { return []; }
}
function saveSession(rows: SessionRow[]) { localStorage.setItem(KEY, JSON.stringify({ day: istDay(), rows })); }

/** 15-minute opening strategy on the option chart: immediate OTM CE/PE of F&O stocks + indices, ranked by score. */
export function Open15Strategy() {
  const scan = useServerFn(scanOpen15);
  const [rsiMin, setRsiMin] = useState(60);
  const [volMult, setVolMult] = useState(1.5);
  const [onlyHits, setOnlyHits] = useState(true);
  const [side, setSide] = useState<"ALL" | "CE" | "PE">("ALL");
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [auto, setAuto] = useState(false);
  const [lastRun, setLastRun] = useState<number | null>(null);
  const lastSlot = useRef(-1);
  const runningRef = useRef(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const stop = useRef(false);

  useEffect(() => { setRows(loadSession()); }, []);

  function merge(fresh: Open15Row[]) {
    const now = Date.now();
    setRows(prev => {
      const map = new Map(prev.map(r => [r.symbol, r]));
      for (const r of fresh) {
        const old = map.get(r.symbol);
        const becameHit = r.ok && !old?.ok;
        map.set(r.symbol, { ...r, firstSeen: becameHit || !old ? now : old.firstSeen, lastSeen: now });
      }
      const next = [...map.values()];
      saveSession(next);
      return next;
    });
  }

  async function run() {
    if (runningRef.current) return;
    runningRef.current = true; setRunning(true); stop.current = false; setProgress(0);
    const all = FNO_UNIVERSE; let hits = 0;
    for (let i = 0; i < all.length && !stop.current; i += 6) {
      try {
        const r = await scan({ data: { symbols: all.slice(i, i + 6), rsiMin, volMult } });
        merge(r.rows); hits += r.rows.filter(x => x.ok).length;
        if (r.error) { toast.error(r.error); break; }
      } catch (e) { toast.error(e instanceof Error ? e.message : "Scan failed"); }
      setProgress(Math.min(all.length, i + 6));
    }
    runningRef.current = false; setRunning(false); setLastRun(Date.now());
    toast.success(`Scan done — ${hits} options holding RSI above ${rsiMin}`);
  }

  // Auto-clear after close + 15-minute auto-scan during session
  useEffect(() => {
    const tick = () => {
      const m = istMin();
      if (m >= CLOSE || m < OPEN) {
        if (localStorage.getItem(KEY)) { localStorage.removeItem(KEY); setRows([]); }
        return;
      }
      if (!auto) return;
      const slot = Math.floor((m - OPEN) / 15);
      if (m >= OPEN + 16 && (m - OPEN) % 15 >= 1 && slot !== lastSlot.current) { lastSlot.current = slot; void run(); }
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, rsiMin, volMult]);

  function clearAll() { localStorage.removeItem(KEY); setRows([]); toast.info("Session results cleared"); }

  const shown = rows.filter(r => (!onlyHits || r.ok) && (side === "ALL" || r.side === side)).sort((a, b) => Number(b.ok) - Number(a.ok) || b.firstSeen - a.firstSeen || b.score - a.score);
  const isNew = (r: SessionRow) => r.ok && lastRun != null && r.firstSeen >= lastRun - 20 * 60_000;
  const tone = (s: number) => s >= 80 ? "text-bull" : s >= 60 ? "text-gold" : "text-muted-foreground";

  return (
    <Card className="border-border bg-panel">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">15-Minute Opening Strategy — Option Chart (Immediate OTM)</CardTitle>
        <p className="text-xs text-muted-foreground">For every F&O stock and option index, the immediate OTM call and put are read on their own 15M option chart. A setup qualifies when the option's RSI breaks above {rsiMin} from the open and stays above it on every completed candle through the session (9:15–3:30 IST). Results are kept for today, newest on top, and cleared automatically after 3:30 PM. Results are ranked by score (0–100): break 30 · sustain 25 · RSI strength 15 · opening candle 10 · volume 10 · premium gain 10.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <label>RSI above<Input type="number" className="h-8 w-20" value={rsiMin} onChange={e => setRsiMin(+e.target.value || 60)} /></label>
          <label>Volume ×<Input type="number" step="0.1" className="h-8 w-20" value={volMult} onChange={e => setVolMult(+e.target.value || 0)} /></label>
          <div className="flex gap-1">{(["ALL", "CE", "PE"] as const).map(s => <Button key={s} size="sm" variant={side === s ? "default" : "outline"} className="h-8" onClick={() => setSide(s)}>{s}</Button>)}</div>
          <label className="flex items-center gap-2"><Switch checked={onlyHits} onCheckedChange={setOnlyHits} />Only sustained</label>
          {running
            ? <Button size="sm" variant="outline" onClick={() => { stop.current = true; }}><Square className="h-3.5 w-3.5" />Stop ({progress}/{FNO_UNIVERSE.length})</Button>
            : <Button size="sm" onClick={() => void run()}>Scan {FNO_UNIVERSE.length} F&O names</Button>}
          <label className="flex items-center gap-2"><Switch checked={auto} onCheckedChange={v => { setAuto(v); lastSlot.current = -1; if (v) toast.info("Auto-scan on — rescans every 15 minutes, 9:15 to 3:30 IST"); }} />Auto-scan every 15 min</label>
          <Button size="sm" variant="outline" onClick={clearAll}><Trash2 className="h-3.5 w-3.5" />Clear all</Button>
          {lastRun && <span className="text-muted-foreground">Last scan {fmt(lastRun)} IST · {rows.filter(r => r.ok).length} saved setups today</span>}
          {running && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>#</TableHead><TableHead>Spotted</TableHead><TableHead>Score</TableHead><TableHead>Underlying</TableHead><TableHead>Option (OTM)</TableHead><TableHead>Break time</TableHead>
              <TableHead>RSI open → now</TableHead><TableHead>Morning low RSI</TableHead><TableHead>Held</TableHead><TableHead>Premium open → now</TableHead><TableHead>Vol ×</TableHead><TableHead>Status</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {shown.map((r, i) => (
                <TableRow key={r.symbol}>
                  <TableCell>{i + 1}</TableCell>
                  <TableCell className="whitespace-nowrap">{fmt(r.firstSeen)}{isNew(r) && <Badge className="ml-1 text-[9px]">NEW</Badge>}<div className="text-[10px] text-muted-foreground">upd {fmt(r.lastSeen)}</div></TableCell>
                  <TableCell className={`font-semibold ${tone(r.score)}`}>{r.score}</TableCell>
                  <TableCell className="font-medium">{r.underlying} {r.isIndex && <Badge variant="outline" className="ml-1 text-[9px]">Index</Badge>}<div className="text-[10px] text-muted-foreground">Spot {r.spot.toFixed(2)}</div></TableCell>
                  <TableCell><span className={r.side === "CE" ? "text-bull" : "text-bear"}>{r.strike} {r.side}</span><div className="text-[10px] text-muted-foreground">{r.expiry} · LTP ₹{r.ltp}</div></TableCell>
                  <TableCell>{r.breakTime}</TableCell>
                  <TableCell>{r.rsiOpen} → {r.rsiNow}</TableCell>
                  <TableCell>{Number.isFinite(r.rsiMinMorning) ? r.rsiMinMorning : "—"}</TableCell>
                  <TableCell>{r.barsAbove}/{r.morningBars}</TableCell>
                  <TableCell>{r.open.toFixed(2)} → {r.close.toFixed(2)} <span className={r.premChgPct >= 0 ? "text-bull" : "text-bear"}>({r.premChgPct}%)</span></TableCell>
                  <TableCell>{r.volRatio ?? "n/a"}</TableCell>
                  <TableCell className={r.ok ? "text-bull" : "text-muted-foreground"}>{r.reason}</TableCell>
                </TableRow>
              ))}
              {!shown.length && <TableRow><TableCell colSpan={12} className="text-center text-xs text-muted-foreground">{running ? "Scanning…" : "No results yet — connect Fyers and run a scan after 9:30 AM IST."}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
        <p className="text-[11px] text-muted-foreground">Research only — not advice. A call holding RSI above {rsiMin} points to upside momentum in the stock; a put doing so points to downside. Option premiums can fall quickly.</p>
      </CardContent>
    </Card>
  );
}
