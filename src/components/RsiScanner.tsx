import { DEFAULT_ZONE_SWING, type ZoneSwingConfig } from "@/lib/rsi-zone-swing";
import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerFn } from "@tanstack/react-start";
import { scanRsiSetups, type RsiHit } from "@/lib/rsi.functions";
import { FNO_STOCKS } from "@/lib/fno-universe";
import { PA_UNIVERSE_500 } from "@/lib/pa-universe";
import { NSE_ALL } from "@/lib/nse-all";
import { fyersStatus } from "@/lib/obo.functions";
import { DEFAULT_RSI_CONFIG, type RsiConfig, type RsiZone } from "@/lib/rsi-setups";
import { DEFAULT_ZONE_TWO, type ZoneTwoConfig } from "@/lib/rsi-zone-two";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { RefreshCw, Loader2, TrendingUp, TrendingDown, LineChart as LineIcon, Search, Plug, Download, Moon, Printer, Sun, FileText } from "lucide-react";
import { ExportButtons } from "@/components/ExportButtons";
import { SaveToSticky } from "@/components/SaveToSticky";
import { appendScanLog } from "@/lib/trade-log";
import { downloadJpeg, downloadPdf, stamp } from "@/lib/exporters";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, ReferenceArea, ReferenceLine, Tooltip as RTooltip } from "recharts";

type Bias = "both" | "bull" | "bear";

type ZoneSettings = {
  /** Bullish: weekly RSI support level it should pull back to. */
  bullWeekly: number;
  /** Bullish: daily RSI support level it should bounce from. */
  bullDaily: number;
  /** Bearish: weekly RSI resistance level it should rise into. */
  bearWeekly: number;
  /** Bearish: daily RSI resistance level it should be rejected from. */
  bearDaily: number;
  /** Bullish: weekly RSI must have reached at least this high earlier. */
  bullPeak: number;
  /** Bearish: weekly RSI must have fallen at least this low earlier. */
  bearTrough: number;
  width: number;
};

const DEFAULT_ZONES: ZoneSettings = {
  bullWeekly: 60, bullDaily: 45, bearWeekly: 40, bearDaily: 55, bullPeak: 65, bearTrough: 35, width: 3,
};

function buildCfg(z: ZoneSettings, minScore: number): RsiConfig {
  const zone = (lvl: number): RsiZone => [lvl - z.width, lvl + z.width];
  return {
    weekly60: zone(z.bullWeekly), weekly40: zone(z.bearWeekly),
    daily40: zone(z.bullDaily - 5), daily50: zone(z.bullDaily), daily60: zone(z.bearDaily),
    weeklyPeakMin: z.bullPeak, weeklyTroughMax: z.bearTrough,
    dailyPeakMin: Math.max(50, z.bullPeak - 5), dailyTroughMax: Math.min(50, z.bearTrough + 5),
    minScore,
  };
}

const BATCH = 12;
const FNO_SET = new Set<string>(FNO_STOCKS);
/** F&O first, then Nifty 500, then other NSE-listed names — 1,000 total. */
const RSI_UNIVERSE: string[] = Array.from(new Set([...FNO_STOCKS, ...PA_UNIVERSE_500, ...NSE_ALL]))
  .filter(s => !s.startsWith("NIFTY") && s !== "SENSEX" && s !== "BANKNIFTY" && s !== "FINNIFTY" && s !== "MIDCPNIFTY")
  .slice(0, 1000);
const isFno = (s: string) => FNO_SET.has(s);

export function RsiScanner({ onScreen }: { onScreen: (symbol: string) => void }) {
  const [strategy, setStrategy] = useState<"a" | "b" | "c">("a");
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2" aria-label="RSI strategy">
      <Button variant={strategy === "a" ? "default" : "outline"} aria-pressed={strategy === "a"} onClick={() => setStrategy("a")}>A — Current Setup</Button>
      <Button variant={strategy === "b" ? "default" : "outline"} aria-pressed={strategy === "b"} onClick={() => setStrategy("b")}>B — Zone Two</Button>
      <Button variant={strategy === "c" ? "default" : "outline"} aria-pressed={strategy === "c"} onClick={() => setStrategy("c")}>C — Swing Trade by RSI</Button>
    </div>
    <div hidden={strategy !== "a"}><RsiStrategy onScreen={onScreen} strategy="a" /></div>
    <div hidden={strategy !== "b"}><RsiStrategy onScreen={onScreen} strategy="b" /></div>
    <div hidden={strategy !== "c"}><RsiStrategy onScreen={onScreen} strategy="c" /></div>
  </div>;
}

function RsiStrategy({ onScreen, strategy }: { onScreen: (symbol: string) => void; strategy: "a" | "b" | "c" }) {
  const scan = useServerFn(scanRsiSetups);
  const status = useServerFn(fyersStatus);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const stopRef = useRef(false);
  const [hits, setHits] = useState<RsiHit[] | null>(null);
  const [meta, setMeta] = useState<{ scanned: number; failed: number; ranAt: number } | null>(null);
  const [bias, setBias] = useState<Bias>("both");
  const [minScore, setMinScore] = useState(DEFAULT_RSI_CONFIG.minScore);
  const [query, setQuery] = useState("");
  const [zones, setZones] = useState<ZoneSettings>(DEFAULT_ZONES);
  const [zoneTwo, setZoneTwo] = useState<ZoneTwoConfig>(DEFAULT_ZONE_TWO);
  const [zoneSwing, setZoneSwing] = useState<ZoneSwingConfig>(DEFAULT_ZONE_SWING);
  const [openHit, setOpenHit] = useState<RsiHit | null>(null);
  const [size, setSize] = useState(250);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => { status().then(r => setConnected(r.connected)).catch(() => {}); }, [status]);

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return (hits ?? []).filter(h => !q || h.symbol.includes(q) || h.name.toUpperCase().includes(q));
  }, [hits, query]);

  const exportRows = () =>
    shown.map(h => ({
      Stock: h.symbol,
      Segment: isFno(h.symbol) ? "F&O" : "Non-F&O",
      Setup: h.bias === "bull" ? "Bullish" : "Bearish",
      Strategy: h.zoneSwing ? "C — Swing Trade by RSI" : h.zoneTwo ? "B — Zone Two" : "A — Current Setup",
      "Monthly RSI": h.monthlyRsi ?? "Unavailable",
      "Monthly filter": h.zoneTwo?.monthly ? "On" : "Off",
      "Weekly filter": h.zoneTwo ? h.zoneTwo.weekly !== false ? "On" : "Off" : "—",
      "Daily filter": h.zoneTwo ? h.zoneTwo.daily !== false ? "On" : "Off" : "—",
      Classification: h.classification,
      "Weekly RSI": h.weeklyRsi,
      "Daily RSI": h.dailyRsi,
      "RSI structure": h.structure,
      "Zone tested": h.zoneTested,
      Score: h.score,
      Signal: h.signal,
      Price: h.price,
      "Change %": h.changePct,
      Explanation: h.explanation,
      Invalidation: h.invalidation,
    }));

  async function run() {
    setBusy(true); stopRef.current = false; setProgress(0);
    const all: RsiHit[] = []; let scanned = 0, failed = 0;
    const cfg = buildCfg(zones, minScore);
    const list = RSI_UNIVERSE.slice(0, size);
    try {
      for (let i = 0; i < list.length && !stopRef.current; i += BATCH) {
        const res = await scan({ data: { bias, config: cfg, strategy, zoneTwo: strategy === "b" ? zoneTwo : undefined, zoneSwing: strategy === "c" ? zoneSwing : undefined, symbols: list.slice(i, i + BATCH) } });
        if (res.error) { setConnected(false); toast.error(res.error); return; }
        all.push(...res.hits); scanned += res.scanned; failed += res.failed;
        all.sort((a, b) => b.score - a.score);
        setHits([...all]);
        setMeta({ scanned, failed, ranAt: Date.now() });
        setProgress(Math.min(list.length, i + BATCH) / list.length);
      }
      appendScanLog(all.map(h => ({
        kind: "rsi-scan" as const, symbol: h.symbol, label: h.name, setup: h.classification,
        bias: h.bias === "bull" ? "Bullish" : "Bearish", price: h.price, rsi: h.dailyRsi, score: h.score,
        notes: `Weekly RSI ${h.weeklyRsi} · ${h.zoneTested} · ${h.structure}`,
      })));
      toast.success(`${all.length} RSI setup${all.length === 1 ? "" : "s"} across ${scanned} stocks`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Scan failed");
      if (e instanceof Error && /Fyers/.test(e.message)) setConnected(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-sm uppercase tracking-wide text-gold">{strategy === "c" ? "RSI Setup · C — Swing Trade by RSI" : strategy === "b" ? "RSI Setup · B — Zone Two" : "RSI Positional Setups"}</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                {strategy === "c" ? "Stocks whose Weekly and Daily RSI (14) are both inside your selected zones · F&O and Non-F&O." : strategy === "b" ? "Custom RSI support/rejection sequence · Weekly + Daily · Monthly optional · F&O and Non-F&O." : <>
                Weekly + Daily RSI (14). Bullish = strong stock pulling back to weekly RSI support with daily RSI bouncing from support.
                Bearish = weak stock bouncing into weekly RSI resistance with daily RSI rejection. Live Fyers data, F&amp;O and non-F&amp;O stocks (F&amp;O scanned first).
                </>}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={`${connected ? "bg-bull" : "bg-bear"} text-primary-foreground text-[10px]`}>{connected ? "Fyers live" : "Fyers not connected"}</Badge>
              <Button asChild variant="outline" size="sm" className="h-10">
                <a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect Fyers" : "Connect Fyers"}</a>
              </Button>
              <ExportButtons targetRef={resultsRef} rows={exportRows} filename="rsi-positional-setups" sheet="RSI Setups" className="h-10" />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search stock in results" value={query} onChange={e => setQuery(e.target.value)} className="h-11 pl-8 sm:h-10" />
            </div>
            <Select value={bias} onValueChange={v => setBias(v as Bias)}>
              <SelectTrigger className="h-11 sm:h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="both">Bullish + Bearish</SelectItem>
                <SelectItem value="bull">Bullish only</SelectItem>
                <SelectItem value="bear">Bearish only</SelectItem>
              </SelectContent>
            </Select>
            <Select value={String(size)} onValueChange={v => setSize(Number(v))}>
              <SelectTrigger className="h-11 sm:h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[250, 500, 1000].map(n => <SelectItem key={n} value={String(n)}>Scan {n.toLocaleString()} stocks</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={String(minScore)} onValueChange={v => setMinScore(Number(v))}>
              <SelectTrigger className="h-11 sm:h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[50, 60, 70, 80].map(n => <SelectItem key={n} value={String(n)}>Min score {n}</SelectItem>)}
              </SelectContent>
            </Select>
            {busy ? (
              <Button variant="outline" onClick={() => { stopRef.current = true; }} className="h-11 w-full sm:h-10">
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Stop ({Math.round(progress * 100)}%)
              </Button>
            ) : (
              <Button disabled={strategy === "b" && !zoneTwoAnyOn(zoneTwo)} onClick={() => void run()} className="h-11 w-full bg-gold text-primary-foreground hover:bg-gold/90 sm:h-10">
                <RefreshCw className="mr-1.5 h-4 w-4" /> Scan {size.toLocaleString()} stocks
              </Button>
            )}
          </div>

          {strategy === "c" ? <ZoneSwingSettings value={zoneSwing} onChange={setZoneSwing} disabled={busy} /> : strategy === "b" ? <ZoneTwoSettings value={zoneTwo} onChange={setZoneTwo} disabled={busy} /> : <div className="grid gap-3 rounded-md border border-border bg-background/40 p-3 sm:grid-cols-3">
            <div className="space-y-2">
              <div className="text-[11px] uppercase tracking-wide text-bull">Bullish zones — set your own levels</div>
              <ZoneNum label="Weekly RSI pulls back to" value={zones.bullWeekly} min={45} max={70}
                onChange={v => setZones(s => ({ ...s, bullWeekly: v }))} />
              <ZoneNum label="Daily RSI bounces from" value={zones.bullDaily} min={30} max={60}
                onChange={v => setZones(s => ({ ...s, bullDaily: v }))} />
              <ZoneNum label="Weekly RSI reached at least (earlier)" value={zones.bullPeak} min={55} max={80}
                onChange={v => setZones(s => ({ ...s, bullPeak: v }))} />
            </div>
            <div className="space-y-2">
              <div className="text-[11px] uppercase tracking-wide text-bear">Bearish zones — set your own levels</div>
              <ZoneNum label="Weekly RSI rises into" value={zones.bearWeekly} min={30} max={55}
                onChange={v => setZones(s => ({ ...s, bearWeekly: v }))} />
              <ZoneNum label="Daily RSI rejected from" value={zones.bearDaily} min={45} max={70}
                onChange={v => setZones(s => ({ ...s, bearDaily: v }))} />
              <ZoneNum label="Weekly RSI fell at least to (earlier)" value={zones.bearTrough} min={20} max={45}
                onChange={v => setZones(s => ({ ...s, bearTrough: v }))} />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Zone width — how close RSI must be</div>
              <div className="mt-1.5 flex gap-1">
                {[2, 3, 4, 5].map(w => (
                  <Button key={w} size="sm" variant={zones.width === w ? "default" : "outline"} className="h-9 flex-1"
                    onClick={() => setZones(s => ({ ...s, width: w }))}>±{w}</Button>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-muted-foreground">
                Example ±{zones.width}: a level of {zones.bullWeekly} accepts RSI {zones.bullWeekly - zones.width}–{zones.bullWeekly + zones.width}.
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">
                "Reached at least / fell at least to" = how strong the earlier move must have been before the pullback. Higher = fewer, cleaner results.
              </p>
              <Button size="sm" variant="ghost" className="mt-1 h-8 text-[11px]" onClick={() => setZones(DEFAULT_ZONES)}>Reset to defaults</Button>
            </div>
          </div>}

          {meta && (
            <p className="font-mono text-[11px] text-muted-foreground">
              Last run {new Date(meta.ranAt).toLocaleString("en-IN")} · {meta.scanned} stocks scanned
              {meta.failed > 0 && <span className="text-warn"> · {meta.failed} unavailable</span>}
            </p>
          )}
        </CardContent>
      </Card>

      {hits && shown.length === 0 && (
        <Card className="bg-panel border-border">
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            No stock matches the RSI retracement sequence on the latest completed candle. Lower the minimum score or rescan after the next close.
          </CardContent>
        </Card>
      )}

      <div ref={resultsRef} className="space-y-4">
        {shown.length > 0 && (
          <Card className="bg-panel border-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm uppercase tracking-wide text-gold">
                {shown.length} stock{shown.length === 1 ? "" : "s"} matching
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Stock</TableHead>
                    <TableHead>Setup</TableHead>
                    <TableHead className="text-right">Weekly RSI</TableHead>
                    <TableHead className="text-right">Daily RSI</TableHead>
                    {strategy === "b" && <TableHead className="text-right">Monthly RSI / Filter</TableHead>}
                    <TableHead>{strategy === "c" ? "Zone matched" : "RSI structure"}</TableHead>
                    <TableHead className="text-right">Score</TableHead>
                    <TableHead>Signal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map(h => (
                    <TableRow key={h.symbol} className="cursor-pointer" onClick={() => setOpenHit(h)}>
                      <TableCell>
                        <div className="text-xs font-semibold">{h.name || h.symbol}</div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-muted-foreground">{h.symbol}</span>
                          <Badge variant="outline" className={`px-1.5 py-0 text-[9px] ${isFno(h.symbol) ? "border-gold text-gold" : "border-border text-muted-foreground"}`}>{isFno(h.symbol) ? "F&O" : "Non-F&O"}</Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge className={`${h.bias === "bull" ? "bg-bull" : "bg-bear"} text-primary-foreground text-[10px]`}>
                          {h.bias === "bull" ? <TrendingUp className="mr-1 h-3 w-3" /> : <TrendingDown className="mr-1 h-3 w-3" />}
                          {h.bias === "bull" ? "Bullish" : "Bearish"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">{h.weeklyRsi}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{h.dailyRsi}</TableCell>
                      {strategy === "b" && <TableCell className="text-right font-mono text-xs">{h.monthlyRsi ?? "—"}<div className="text-[10px] text-muted-foreground">{h.zoneTwo?.monthly ? "Required" : "Off"}</div></TableCell>}
                      <TableCell className="text-xs">{h.zoneSwing ? <>{h.zoneTested.replace("C · ", "")}<div className="text-[10px] text-muted-foreground">Δ W {h.weeklyPrevExtreme} · D {h.dailyPrevExtreme} · W {h.weeklyTurning} / D {h.dailyTurning} · {new Date(h.asOf).toLocaleDateString("en-IN")}</div></> : h.structure}</TableCell>
                      <TableCell className="text-right font-mono text-xs font-semibold">{h.score}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">{h.signal}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Separator className="my-3" />
              <p className="text-[11px] text-muted-foreground">
                RSI 14 on completed weekly and daily candles from live market data. Educational use only — not investment advice.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      <Dialog open={!!openHit} onOpenChange={o => !o && setOpenHit(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {openHit && (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
                  <span className="font-mono">{openHit.symbol}</span>
                  <Badge className={`${openHit.bias === "bull" ? "bg-bull" : "bg-bear"} text-primary-foreground text-[10px]`}>
                    {openHit.classification.toUpperCase()}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground">Score {openHit.score}</span>
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground">{openHit.name}</p>
                <RsiPoster hit={openHit} zones={zones} />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Cell label="Weekly RSI" value={String(openHit.weeklyRsi)} />
                  <Cell label="Daily RSI" value={String(openHit.dailyRsi)} />
                  <Cell label="Prev weekly extreme" value={String(openHit.weeklyPrevExtreme)} />
                  <Cell label="Prev daily extreme" value={String(openHit.dailyPrevExtreme)} />
                  <Cell label="Weekly turning" value={openHit.weeklyTurning} />
                  <Cell label="Daily turning" value={openHit.dailyTurning} />
                  <Cell label="Zone tested" value={openHit.zoneTested} />
                  <Cell label="Price" value={`₹${openHit.price.toLocaleString("en-IN")} (${openHit.changePct >= 0 ? "+" : ""}${openHit.changePct}%)`} />
                </div>

                <RsiChart title="Weekly RSI (14)" data={openHit.weeklySeries} color="var(--gold)" />
                <RsiChart title="Daily RSI (14)" data={openHit.dailySeries} color="var(--gold)" />
                {openHit.zoneTwo?.monthly && <RsiChart title="Monthly RSI (14)" data={openHit.monthlySeries ?? []} color="var(--gold)" />}
                <PriceChart data={openHit.priceSeries} bias={openHit.bias} />

                <Block title="Setup explanation">{openHit.explanation}</Block>
                <div className="rounded-md border border-border bg-background/40 p-3">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Confirmation status</div>
                  <ul className="mt-1 space-y-1 text-[11px] text-muted-foreground">
                    {openHit.confirmation.map((c, i) => (
                      <li key={i} className="flex gap-1.5"><span className="text-gold">•</span><span>{c}</span></li>
                    ))}
                  </ul>
                </div>
                <Block title="Invalidation condition">{openHit.invalidation}</Block>
                <Button variant="outline" className="w-full sm:w-auto" onClick={() => { onScreen(openHit.symbol); setOpenHit(null); }}>
                  <LineIcon className="mr-1.5 h-4 w-4" /> Screen {openHit.symbol}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RsiPoster({ hit, zones }: { hit: RsiHit; zones: ZoneSettings }) {
  const ref = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const bull = hit.bias === "bull";
  const testedLevel = bull
    ? (hit.zoneTested.includes("Daily 40") ? zones.bullDaily - 5 : zones.bullDaily)
    : (hit.zoneTested.includes("Daily 60") ? zones.bearDaily : zones.bearDaily - 5);
  const weeklyLevel = hit.zoneSwing ? bull ? hit.zoneSwing.bullWeekly : hit.zoneSwing.bearWeekly : hit.zoneTwo ? bull ? hit.zoneTwo.bullWeekly : hit.zoneTwo.bearWeekly : bull ? zones.bullWeekly : zones.bearWeekly;
  const dailyLevel = hit.zoneSwing ? bull ? hit.zoneSwing.bullDaily : hit.zoneSwing.bearDaily : hit.zoneTwo ? bull ? hit.zoneTwo.bullDaily : hit.zoneTwo.bearDaily : testedLevel;
  const zoneWidth = hit.zoneSwing ? bull ? hit.zoneSwing.bullFlex : hit.zoneSwing.bearFlex : hit.zoneTwo?.width ?? zones.width;
  const status = hit.zoneSwing ? `Weekly and Daily RSI are inside the selected ${bull ? "bullish" : "bearish"} zones.` : hit.signal === "Confirmed"
    ? `${hit.structure} completed — ${bull ? "RSI has turned up from support" : "RSI has turned down from resistance"}.`
    : `${hit.structure} is on watch — wait for ${bull ? "RSI to turn up and hold support" : "RSI to turn down and remain below resistance"}.`;
  const printPoster = () => {
    const poster = ref.current;
    if (!poster) return;
    const scale = Math.min(1, 1070 / poster.scrollWidth, 740 / poster.scrollHeight);
    poster.style.setProperty("--poster-print-scale", String(scale));
    poster.style.setProperty("--poster-print-width", `${100 / scale}%`);
    window.print();
  };

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="text-[11px] uppercase text-gold">Complete RSI setup poster</div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="flex rounded-md border border-border bg-background p-0.5" aria-label="RSI poster theme">
            <Button size="sm" variant={theme === "light" ? "secondary" : "ghost"} className="h-7 px-2" onClick={() => setTheme("light")} aria-pressed={theme === "light"}>
              <Sun className="h-3.5 w-3.5" />White
            </Button>
            <Button size="sm" variant={theme === "dark" ? "secondary" : "ghost"} className="h-7 px-2" onClick={() => setTheme("dark")} aria-pressed={theme === "dark"}>
              <Moon className="h-3.5 w-3.5" />Dark
            </Button>
          </div>
          <Button size="sm" variant="outline" onClick={printPoster}><Printer className="mr-1.5 h-4 w-4" />Print</Button>
          <Button size="sm" variant="outline" onClick={() => downloadJpeg(ref.current, `rsi-${hit.symbol}-${theme}-${stamp()}`).then(() => toast.success(`${theme === "light" ? "White" : "Dark"} RSI poster downloaded`)).catch(e => toast.error(String(e)))}>
            <Download className="mr-1.5 h-4 w-4" />Download poster
          </Button>
          <Button size="sm" variant="outline" onClick={() => downloadPdf(ref.current, `rsi-${hit.symbol}-${theme}-${stamp()}`).then(() => toast.success("A4 PDF ready")).catch(e => toast.error(String(e)))}>
            <FileText className="mr-1.5 h-4 w-4" />A4 PDF
          </Button>
          <SaveToSticky snapshot={() => ({ module: hit.zoneSwing ? "RSI Setups · C — Swing Trade by RSI" : hit.zoneTwo ? "RSI Setups · B — Zone Two" : "RSI Setups", symbol: hit.symbol, subtitle: `${hit.structure} · ${hit.zoneTested}`, direction: bull ? "bull" : "bear", badge: hit.signal, score: hit.score, grade: hit.classification, current: hit.price, targets: [], invalidates: hit.invalidation, stats: [["Weekly RSI", String(hit.weeklyRsi)], ["Daily RSI", String(hit.dailyRsi)], ["Day change", `${hit.changePct}%`]] })} />
        </div>
      </div>
      <div ref={ref} data-poster-theme={theme} className={`trade-poster-print poster-theme-${theme} space-y-3 rounded-lg border-2 border-gold bg-panel p-5`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[10px] uppercase text-gold">TradeStrike AI · {hit.zoneSwing ? "C — Swing Trade by RSI" : hit.zoneTwo ? "B — Zone Two" : "RSI Positional Setup"} · {isFno(hit.symbol) ? "F&O" : "Non-F&O"}</div>
            <div className="text-2xl font-black">{hit.name || hit.symbol}</div>
            <div className="font-mono text-xs text-muted-foreground">{hit.symbol} · Completed weekly and daily candles</div>
          </div>
          <div className="text-right">
            <div className={`text-lg font-black ${bull ? "text-bull" : "text-bear"}`}>{hit.classification.toUpperCase()}</div>
            <div className="text-xs">{hit.signal} · {hit.score}/100 · {hit.structure}</div>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-2">
          <PosterStat label="Live price" value={`₹${hit.price.toLocaleString("en-IN")}`} tone={hit.changePct >= 0 ? "text-bull" : "text-bear"} />
          <PosterStat label="Day change" value={`${hit.changePct >= 0 ? "+" : ""}${hit.changePct}%`} tone={hit.changePct >= 0 ? "text-bull" : "text-bear"} />
          <PosterStat label="Weekly RSI" value={String(hit.weeklyRsi)} />
          <PosterStat label="Daily RSI" value={String(hit.dailyRsi)} />
          {hit.zoneTwo && <PosterStat label={`Monthly RSI · ${hit.zoneTwo.monthly ? "Required" : "Filter off"}`} value={String(hit.monthlyRsi ?? "—")} />}
          <PosterStat label="Zone tested" value={hit.zoneTested} />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <PosterRsiChart title="Weekly RSI 14" data={hit.weeklySeries} level={weeklyLevel} width={zoneWidth} mode={bull ? "support" : "resistance"} />
          <PosterRsiChart title="Daily RSI 14" data={hit.dailySeries} level={dailyLevel} width={zoneWidth} mode={bull ? "support" : "resistance"} />
          {hit.zoneTwo?.monthly && <PosterRsiChart title="Monthly RSI 14" data={hit.monthlySeries ?? []} level={bull ? hit.zoneTwo.bullMonthly : hit.zoneTwo.bearMonthly} width={zoneWidth} mode={bull ? "support" : "resistance"} />}
          <PosterPriceChart data={hit.priceSeries} bias={hit.bias} />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-border bg-background/40 p-3">
            <div className="text-[10px] uppercase text-gold">Status — {hit.signal}</div>
            <p className={`mt-1 text-xs font-semibold ${bull ? "text-bull" : "text-bear"}`}>{status}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{hit.explanation}</p>
          </div>
          <div className="rounded-md border border-border bg-background/40 p-3">
            <div className="text-[10px] uppercase text-gold">Why this setup qualified</div>
            <ul className="mt-1 space-y-0.5 text-[10px]">
              {hit.confirmation.map((reason, index) => <li key={`${reason}-${index}`}>• {reason}</li>)}
            </ul>
          </div>
        </div>

        <div className="rounded-md border border-bear/60 bg-background/40 p-2 text-[10px]">
          <span className="font-bold text-bear">Setup fails if: </span>{hit.invalidation}
        </div>
        <div className="flex justify-between border-t border-border pt-2 text-[9px] text-muted-foreground">
          <span>Data through {new Date(hit.asOf).toLocaleString("en-IN")}</span>
          <span>Planning setup from completed candles · Research only, not investment advice</span>
        </div>
      </div>
    </div>
  );
}

function PosterStat({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return <div className="rounded-md border border-border bg-background/40 p-2">
    <div className="text-[9px] uppercase text-muted-foreground">{label}</div>
    <div className={`font-mono text-xs font-bold ${tone}`}>{value}</div>
  </div>;
}

function PosterRsiChart({ title, data, level, width, mode }: { title: string; data: { t: number; v: number }[]; level: number; width: number; mode: "support" | "resistance" }) {
  return <div className="rounded-md border border-border bg-background/40 p-2">
    <div className="flex justify-between text-[9px] uppercase"><span className="text-muted-foreground">{title}</span><span className={mode === "support" ? "text-bull" : "text-bear"}>{mode} {level} ±{width}</span></div>
    <div className="h-36 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
          <XAxis dataKey="t" tickFormatter={fmt} tick={{ fontSize: 8, fill: "var(--muted-foreground)" }} minTickGap={35} />
          <YAxis domain={[20, 80]} ticks={[30, 40, 50, 60, 70]} tick={{ fontSize: 8, fill: "var(--muted-foreground)" }} />
          <ReferenceArea y1={level - width} y2={level + width} fill={mode === "support" ? "var(--bull)" : "var(--bear)"} fillOpacity={0.14} />
          <ReferenceLine y={level} stroke={mode === "support" ? "var(--bull)" : "var(--bear)"} strokeDasharray="4 3" label={{ value: `${mode.toUpperCase()} ${level}`, position: "insideTopRight", fill: mode === "support" ? "var(--bull)" : "var(--bear)", fontSize: 8 }} />
          <ReferenceLine y={50} stroke="var(--border)" strokeDasharray="2 3" />
          <Line type="monotone" dataKey="v" stroke="var(--gold)" strokeWidth={2.2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  </div>;
}

function PosterPriceChart({ data, bias }: { data: { t: number; v: number }[]; bias: "bull" | "bear" }) {
  return <div className="rounded-md border border-border bg-background/40 p-2">
    <div className="flex justify-between text-[9px] uppercase"><span className="text-muted-foreground">Price action · daily close</span><span className={bias === "bull" ? "text-bull" : "text-bear"}>{bias === "bull" ? "Support response" : "Resistance rejection"}</span></div>
    <div className="h-36 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <XAxis dataKey="t" tickFormatter={fmt} tick={{ fontSize: 8, fill: "var(--muted-foreground)" }} minTickGap={35} />
          <YAxis domain={["auto", "auto"]} tick={{ fontSize: 8, fill: "var(--muted-foreground)" }} />
          <Line type="monotone" dataKey="v" stroke={bias === "bull" ? "var(--bull)" : "var(--bear)"} strokeWidth={2.2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  </div>;
}

function ZoneNum({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="outline" className="h-7 w-7 p-0" disabled={value <= min} onClick={() => onChange(value - 1)}>−</Button>
        <span className="w-8 text-center font-mono text-xs font-semibold">{value}</span>
        <Button size="sm" variant="outline" className="h-7 w-7 p-0" disabled={value >= max} onClick={() => onChange(value + 1)}>+</Button>
      </div>
    </div>
  );
}

function ZoneSwingSettings({ value, onChange, disabled }: { value: ZoneSwingConfig; onChange: (v: ZoneSwingConfig) => void; disabled: boolean }) {
  return <fieldset disabled={disabled} className="space-y-3 border-t border-border pt-3">
    <div className="grid gap-4 sm:grid-cols-2">
      {(["bull", "bear"] as const).map(side => {
        const w = side === "bull" ? "bullWeekly" : "bearWeekly", d = side === "bull" ? "bullDaily" : "bearDaily", f = side === "bull" ? "bullFlex" : "bearFlex";
        return <div key={side} className="space-y-2">
          <h3 className={`text-xs font-bold ${side === "bull" ? "text-bull" : "text-bear"}`}>{side === "bull" ? "Bullish zones" : "Bearish zones"}</h3>
          <ZoneNum label="RSI weekly zone" value={value[w]} min={5} max={95} onChange={v => onChange({ ...value, [w]: v })} />
          <ZoneNum label="RSI daily zone" value={value[d]} min={5} max={95} onChange={v => onChange({ ...value, [d]: v })} />
          <div className="flex flex-wrap items-center gap-1 text-xs"><span className="mr-1">Flexibility</span>{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => <Button key={n} type="button" size="sm" className="h-8 px-2" variant={value[f] === n ? "default" : "outline"} onClick={() => onChange({ ...value, [f]: n })}>±{n}</Button>)}</div>
          <p className="font-mono text-[11px] text-muted-foreground">Scanning: Weekly {value[w] - value[f]}–{value[w] + value[f]} · Daily {value[d] - value[f]}–{value[d] + value[f]}</p>
        </div>;
      })}
    </div>
    <Button size="sm" variant="ghost" onClick={() => onChange(DEFAULT_ZONE_SWING)}>Reset C zones</Button>
  </fieldset>;
}

const tfOn = (v: ZoneTwoConfig, tf: "Weekly" | "Daily" | "Monthly") => tf === "Monthly" ? v.monthly : tf === "Weekly" ? v.weekly !== false : v.daily !== false;
const zoneTwoAnyOn = (v: ZoneTwoConfig) => v.monthly || v.weekly !== false || v.daily !== false;
function ZoneTwoSettings({ value, onChange, disabled }: { value: ZoneTwoConfig; onChange: (v: ZoneTwoConfig) => void; disabled: boolean }) {
  return <fieldset disabled={disabled} className="space-y-3 border-t border-border pt-3">
    <div className="grid gap-4 sm:grid-cols-2">
      {(["bull", "bear"] as const).map(side => <div key={side} className="space-y-2">
        <h3 className={`text-xs font-bold ${side === "bull" ? "text-bull" : "text-bear"}`}>{side === "bull" ? "Bullish — fall into support, turn up" : "Bearish — rise into resistance, turn down"}</h3>
        {(["Weekly", "Daily", "Monthly"] as const).map(tf => {
          const key = `${side}${tf}` as keyof ZoneTwoConfig;
          return <div key={tf} className={!tfOn(value, tf) ? "opacity-50" : ""}><ZoneNum label={`${tf} RSI ${side === "bull" ? "support" : "resistance"}${!tfOn(value, tf) ? " (off)" : ""}`} value={Number(value[key])} min={5} max={95} onChange={v => onChange({ ...value, [key]: v })} /></div>;
        })}
        <div className={!value.earlier || value.daily === false ? "opacity-50" : ""}><ZoneNum label={`Daily RSI ${side === "bull" ? "was at least (before fall)" : "was at most (before rise)"}${!value.earlier ? " (filter off)" : ""}`} value={side === "bull" ? value.bullEarlier : value.bearEarlier} min={0} max={100} onChange={v => onChange({ ...value, [side === "bull" ? "bullEarlier" : "bearEarlier"]: v })} /></div>
      </div>)}
    </div>
    <div className="flex flex-wrap items-center gap-4">
      <label className="flex items-center gap-2 text-xs"><Switch checked={value.monthly} onCheckedChange={v => onChange({ ...value, monthly: v })} aria-label="Monthly RSI on" />Monthly RSI</label>
      <label className="flex items-center gap-2 text-xs"><Switch checked={value.weekly !== false} onCheckedChange={v => onChange({ ...value, weekly: v })} aria-label="Weekly RSI on" />Weekly RSI</label>
      <label className="flex items-center gap-2 text-xs"><Switch checked={value.daily !== false} onCheckedChange={v => onChange({ ...value, daily: v })} aria-label="Daily RSI on" />Daily RSI</label>
      <label className="flex items-center gap-2 text-xs"><Switch disabled={value.daily === false} checked={value.earlier} onCheckedChange={v => onChange({ ...value, earlier: v })} aria-label="Require daily RSI earlier high/low" />Require daily RSI earlier high/low</label>
      <div className="flex items-center gap-1 text-xs"><span className="mr-1">Zone width</span>{[2, 3, 4, 5].map(w => <Button key={w} type="button" size="sm" variant={value.width === w ? "default" : "outline"} onClick={() => onChange({ ...value, width: w })}>±{w}</Button>)}</div>
      <Button size="sm" variant="ghost" onClick={() => onChange(DEFAULT_ZONE_TWO)}>Reset Zone Two</Button>
    </div>
    {!zoneTwoAnyOn(value) && <p className="text-xs text-destructive">Switch on at least one of Monthly, Weekly or Daily RSI to scan.</p>}
  </fieldset>;
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border bg-background/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="font-mono text-xs font-semibold capitalize">{value}</div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-background/40 p-3">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{title}</div>
      <p className="mt-1 text-[11px] text-muted-foreground">{children}</p>
    </div>
  );
}

const fmt = (t: number) => new Date(t).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });

function RsiChart({ title, data, color }: { title: string; data: { t: number; v: number }[]; color: string }) {
  return (
    <div className="rounded-md border border-border bg-background/40 p-2">
      <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">{title}</div>
      <div className="h-40 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
            <XAxis dataKey="t" tickFormatter={fmt} tick={{ fontSize: 10 }} minTickGap={30} />
            <YAxis domain={[20, 80]} ticks={[30, 40, 50, 60, 70]} tick={{ fontSize: 10 }} />
            <RTooltip labelFormatter={v => new Date(Number(v)).toLocaleDateString("en-IN")} formatter={(v) => [String(v), "RSI"]} />
            {[30, 40, 50, 60, 70].map(l => (
              <ReferenceLine key={l} y={l} stroke="var(--border)" strokeDasharray="3 3" />
            ))}
            <Line type="monotone" dataKey="v" stroke={color} strokeWidth={1.8} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function PriceChart({ data, bias }: { data: { t: number; v: number }[]; bias: "bull" | "bear" }) {
  return (
    <div className="rounded-md border border-border bg-background/40 p-2">
      <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Price (daily close)</div>
      <div className="h-40 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 8, left: -10, bottom: 0 }}>
            <XAxis dataKey="t" tickFormatter={fmt} tick={{ fontSize: 10 }} minTickGap={30} />
            <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} />
            <RTooltip labelFormatter={v => new Date(Number(v)).toLocaleDateString("en-IN")} formatter={(v) => [String(v), "Close"]} />
            <Line type="monotone" dataKey="v" stroke={bias === "bull" ? "var(--bull)" : "var(--bear)"} strokeWidth={1.8} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
