import { useMemo, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useServerFn } from "@tanstack/react-start";
import { scanRsiSetups, type RsiHit } from "@/lib/rsi.functions";
import { DEFAULT_RSI_CONFIG, type RsiConfig, type RsiZone } from "@/lib/rsi-setups";
import { toast } from "sonner";
import { RefreshCw, Loader2, TrendingUp, TrendingDown, LineChart as LineIcon, Search, Settings2 } from "lucide-react";
import { ExportButtons } from "@/components/ExportButtons";
import { appendScanLog } from "@/lib/trade-log";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, ReferenceLine, Tooltip as RTooltip } from "recharts";

type Bias = "both" | "bull" | "bear";

const ZONE_FIELDS: { key: keyof Pick<RsiConfig, "weekly60" | "weekly40" | "daily40" | "daily50" | "daily60">; label: string }[] = [
  { key: "weekly60", label: "Weekly 60 zone" },
  { key: "weekly40", label: "Weekly 40 zone" },
  { key: "daily40", label: "Daily 40 zone" },
  { key: "daily50", label: "Daily 50 zone" },
  { key: "daily60", label: "Daily 60 zone" },
];

export function RsiScanner({ onScreen }: { onScreen: (symbol: string) => void }) {
  const scan = useServerFn(scanRsiSetups);
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<RsiHit[] | null>(null);
  const [meta, setMeta] = useState<{ scanned: number; failed: number; ranAt: number } | null>(null);
  const [bias, setBias] = useState<Bias>("both");
  const [minScore, setMinScore] = useState(DEFAULT_RSI_CONFIG.minScore);
  const [query, setQuery] = useState("");
  const [cfg, setCfg] = useState<RsiConfig>(DEFAULT_RSI_CONFIG);
  const [openHit, setOpenHit] = useState<RsiHit | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return (hits ?? []).filter(h => !q || h.symbol.includes(q) || h.name.toUpperCase().includes(q));
  }, [hits, query]);

  const exportRows = () =>
    shown.map(h => ({
      Stock: h.symbol,
      Name: h.name,
      Setup: h.bias === "bull" ? "Bullish" : "Bearish",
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

  async function run(symbols?: string[]) {
    setBusy(true);
    try {
      const res = await scan({ data: { bias, config: { ...cfg, minScore }, ...(symbols?.length ? { symbols } : {}) } });
      setHits(res.hits);
      setMeta({ scanned: res.scanned, failed: res.failed, ranAt: res.ranAt });
      appendScanLog(res.hits.map(h => ({
        kind: "rsi-scan" as const,
        symbol: h.symbol,
        label: h.name,
        setup: h.classification,
        bias: h.bias === "bull" ? "Bullish" : "Bearish",
        price: h.price,
        rsi: h.dailyRsi,
        score: h.score,
        notes: `Weekly RSI ${h.weeklyRsi} · ${h.zoneTested} · ${h.structure}`,
      })));
      toast.success(`${res.hits.length} RSI setup${res.hits.length === 1 ? "" : "s"} across ${res.scanned} stocks`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Scan failed");
    } finally {
      setBusy(false);
    }
  }

  const setZone = (key: (typeof ZONE_FIELDS)[number]["key"], idx: 0 | 1, val: number) =>
    setCfg(prev => {
      const z = [...prev[key]] as RsiZone;
      z[idx] = val;
      return { ...prev, [key]: z };
    });

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-sm uppercase tracking-wide text-gold">RSI Positional Setups</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Weekly + Daily 14-period RSI confirmation. Bullish = prior strength above 60/70 retracing into weekly 60 support with
                daily 40/50 support recovery. Bearish = prior weakness below 40/30 recovering into weekly 40 resistance with daily
                50/60 rejection.
              </p>
            </div>
            <ExportButtons targetRef={resultsRef} rows={exportRows} filename="rsi-positional-setups" sheet="RSI Setups" className="h-11 sm:h-10" />
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search stock in results"
                value={query}
                onChange={e => setQuery(e.target.value)}
                className="h-11 pl-8 sm:h-10"
              />
            </div>
            <Select value={bias} onValueChange={v => setBias(v as Bias)}>
              <SelectTrigger className="h-11 sm:h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="both">Both</SelectItem>
                <SelectItem value="bull">Bullish</SelectItem>
                <SelectItem value="bear">Bearish</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex items-center gap-2 rounded-md border border-border bg-background/40 px-2">
              <span className="whitespace-nowrap text-[11px] uppercase tracking-wide text-muted-foreground">Min score</span>
              <Input
                type="number" min={0} max={100}
                value={minScore}
                onChange={e => setMinScore(Number(e.target.value) || 0)}
                className="h-9 border-0 bg-transparent p-0 font-mono text-sm shadow-none focus-visible:ring-0"
              />
            </div>
            <Button onClick={() => void run()} disabled={busy} className="h-11 w-full bg-gold text-primary-foreground hover:bg-gold/90 sm:h-10">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
              {busy ? "Scanning…" : "Scan all stocks"}
            </Button>
          </div>

          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="sm" className="h-9">
                <Settings2 className="mr-1.5 h-4 w-4" /> Zone settings
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {ZONE_FIELDS.map(f => (
                <div key={f.key} className="rounded-md border border-border bg-background/40 p-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{f.label}</div>
                  <div className="mt-1 flex items-center gap-1">
                    <Input type="number" value={cfg[f.key][0]} onChange={e => setZone(f.key, 0, Number(e.target.value))} className="h-9 font-mono text-xs" />
                    <span className="text-muted-foreground">–</span>
                    <Input type="number" value={cfg[f.key][1]} onChange={e => setZone(f.key, 1, Number(e.target.value))} className="h-9 font-mono text-xs" />
                  </div>
                </div>
              ))}
              <NumSetting label="Weekly prior peak ≥" value={cfg.weeklyPeakMin} onChange={v => setCfg({ ...cfg, weeklyPeakMin: v })} />
              <NumSetting label="Weekly prior trough ≤" value={cfg.weeklyTroughMax} onChange={v => setCfg({ ...cfg, weeklyTroughMax: v })} />
              <NumSetting label="Daily prior peak ≥" value={cfg.dailyPeakMin} onChange={v => setCfg({ ...cfg, dailyPeakMin: v })} />
              <NumSetting label="Daily prior trough ≤" value={cfg.dailyTroughMax} onChange={v => setCfg({ ...cfg, dailyTroughMax: v })} />
            </CollapsibleContent>
          </Collapsible>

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
                    <TableHead>RSI structure</TableHead>
                    <TableHead className="text-right">Score</TableHead>
                    <TableHead>Signal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map(h => (
                    <TableRow key={h.symbol} className="cursor-pointer" onClick={() => setOpenHit(h)}>
                      <TableCell className="font-mono text-xs font-semibold">{h.symbol}</TableCell>
                      <TableCell>
                        <Badge className={`${h.bias === "bull" ? "bg-bull" : "bg-bear"} text-primary-foreground text-[10px]`}>
                          {h.bias === "bull" ? <TrendingUp className="mr-1 h-3 w-3" /> : <TrendingDown className="mr-1 h-3 w-3" />}
                          {h.bias === "bull" ? "Bullish" : "Bearish"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">{h.weeklyRsi}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{h.dailyRsi}</TableCell>
                      <TableCell className="text-xs">{h.structure}</TableCell>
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

                <RsiChart title="Weekly RSI (14)" data={openHit.weeklySeries} color="hsl(var(--gold))" />
                <RsiChart title="Daily RSI (14)" data={openHit.dailySeries} color="hsl(var(--gold))" />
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

function NumSetting({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="rounded-md border border-border bg-background/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <Input type="number" value={value} onChange={e => onChange(Number(e.target.value))} className="mt-1 h-9 font-mono text-xs" />
    </div>
  );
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
              <ReferenceLine key={l} y={l} stroke="hsl(var(--border))" strokeDasharray="3 3" />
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
            <Line type="monotone" dataKey="v" stroke={bias === "bull" ? "hsl(var(--bull))" : "hsl(var(--bear))"} strokeWidth={1.8} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
