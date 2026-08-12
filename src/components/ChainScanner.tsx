import { useMemo, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import { useServerFn } from "@tanstack/react-start";
import { readChainImage } from "@/lib/options.functions";
import { buildScanRows, type ChainRead, type ScanRow } from "@/lib/chain-scoring";
import { parseChainCsv, isCsvFile } from "@/lib/chain-csv";
import { ExportButtons } from "@/components/ExportButtons";
import { appendScanLog } from "@/lib/trade-log";

import { toast } from "sonner";
import {
  Upload, Loader2, TrendingUp, TrendingDown, Trash2, RefreshCw,
  ChevronDown, ChevronUp, CalendarClock, LineChart, AlertTriangle,
} from "lucide-react";

type FileState = { id: string; name: string; status: "queued" | "reading" | "done" | "error"; error?: string; file: File };

const CONCURRENCY = 3;
const fmt = (v: number | null, prefix = "") =>
  v === null ? "—" : `${prefix}${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function ScoreBar({ label, value }: { label: string; value: number | null }) {
  const v = value ?? 0;
  const tone = v >= 70 ? "text-bull" : v >= 45 ? "text-gold" : "text-muted-foreground";
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
        <span className={`font-mono text-xs font-semibold ${tone}`}>{value === null ? "not screened" : v}</span>
      </div>
      <Progress value={v} className="mt-1 h-1.5" />
    </div>
  );
}

function RowDetail({ row, onScreen }: { row: ScanRow; onScreen: (s: string) => void }) {
  const chains = [row.near, row.far].filter(Boolean) as ChainRead[];
  return (
    <div className="space-y-3 border-t border-border bg-background/40 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {chains.map((c, i) => (
          <div key={c.expiry + i} className="rounded-md border border-border p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {i === 0 ? "Current month" : "Next month"}
              </span>
              <Badge variant="outline" className="font-mono text-[10px]">{c.expiryLabel}</Badge>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs">
              <dt className="text-muted-foreground">Spot</dt><dd>{fmt(c.spot)}</dd>
              <dt className="text-muted-foreground">PCR</dt><dd>{fmt(c.pcr)}</dd>
              <dt className="text-muted-foreground">Max pain</dt><dd>{fmt(c.maxPain)}</dd>
              <dt className="text-muted-foreground">ATM IV</dt>
              <dd>{c.atmCallIv === null && c.atmPutIv === null ? "—" : `${fmt(c.atmCallIv)}/${fmt(c.atmPutIv)}%`}</dd>
              <dt className="text-muted-foreground">Call OI</dt><dd>{c.callBuildup}</dd>
              <dt className="text-muted-foreground">Put OI</dt><dd>{c.putBuildup}</dd>
            </dl>
            {c.warnings.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-[11px] text-warn">
                {c.warnings.map((w, k) => <li key={k}>• {w}</li>)}
              </ul>
            )}
          </div>
        ))}
      </div>

      <div>
        <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Why this ranks here</div>
        <ul className="space-y-1 text-xs text-muted-foreground">
          {row.chain.notes.map((n, i) => (
            <li key={i} className="flex gap-1.5"><span className="text-gold">•</span><span>{n}</span></li>
          ))}
        </ul>
      </div>

      {row.plan && (
        <div className="rounded-md border border-gold/40 bg-gold/10 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={`${row.plan.action === "BUY CALL" ? "bg-bull" : "bg-bear"} text-primary-foreground`}>
              {row.plan.action === "BUY CALL" ? <TrendingUp className="mr-1 h-3 w-3" /> : <TrendingDown className="mr-1 h-3 w-3" />}
              {row.plan.action}
            </Badge>
            <span className="font-mono text-sm">{fmt(row.plan.strike)} strike</span>
            {row.plan.lotSize !== null && <Badge variant="outline" className="font-mono text-[10px]">Lot {row.plan.lotSize}</Badge>}
            {row.plan.iv !== null && <Badge variant="outline" className="font-mono text-[10px]">IV {row.plan.iv}%</Badge>}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-xs">
            <div><div className="text-[10px] uppercase text-muted-foreground">Entry</div>{fmt(row.plan.premiumEntry, "₹")}</div>
            <div><div className="text-[10px] uppercase text-muted-foreground">Target</div><span className="text-bull">{fmt(row.plan.premiumTarget, "₹")}</span></div>
            <div><div className="text-[10px] uppercase text-muted-foreground">Stop</div><span className="text-bear">{fmt(row.plan.premiumStop, "₹")}</span></div>
          </div>
          <div className="mt-2 flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
            <CalendarClock className="h-3.5 w-3.5" />
            {row.plan.holdingDays} trading days · target by <span className="font-semibold text-gold">{row.plan.targetDate}</span>
            {row.plan.confidence !== null && <> · ~{row.plan.confidence}% confidence</>}
          </div>
        </div>
      )}

      {row.techScore === null && (
        <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => onScreen(row.symbol)}>
          <LineChart className="mr-1.5 h-4 w-4" /> Screen {row.symbol} for the technical score
        </Button>
      )}
    </div>
  );
}

export function ChainScanner({
  rrTarget,
  techScores,
  onScreen,
}: {
  rrTarget: number;
  techScores: Record<string, { score: number; bias: "long" | "short" | "neutral" }>;
  onScreen: (symbol: string) => void;
}) {
  const read = useServerFn(readChainImage);
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<FileState[]>([]);
  const [reads, setReads] = useState<ChainRead[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => buildScanRows(reads, techScores, rrTarget), [reads, techScores, rrTarget]);
  const done = files.filter(f => f.status === "done").length;
  const failed = files.filter(f => f.status === "error");

  async function toDataUrl(file: File) {
    return new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("Could not read the file"));
      r.readAsDataURL(file);
    });
  }

  async function processAll(queue: FileState[]) {
    setBusy(true);
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const item = queue[cursor++]!;
        setFiles(prev => prev.map(f => (f.id === item.id ? { ...f, status: "reading" } : f)));
        try {
          let result: ChainRead;
          if (isCsvFile(item.file)) {
            const text = await item.file.text();
            result = parseChainCsv(text, item.file.name);
          } else {
            if (item.file.size > 8_000_000) throw new Error("Image over 8 MB");
            const dataUrl = await toDataUrl(item.file);
            result = await read({ data: { image: dataUrl } });
          }
          setReads(prev => {
            const dedup = prev.filter(r => !(r.underlying === result.underlying && r.expiry === result.expiry));
            return [...dedup, result];
          });
          setFiles(prev => prev.map(f => (f.id === item.id ? { ...f, status: "done" } : f)));
        } catch (e) {
          setFiles(prev => prev.map(f => (f.id === item.id ? { ...f, status: "error", error: e instanceof Error ? e.message : "Failed" } : f)));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    setBusy(false);
    setReads(prev => {
      appendScanLog(
        buildScanRows(prev, techScores, rrTarget).map(r => ({
          kind: "chain-scan" as const,
          symbol: r.symbol,
          label: r.near?.expiryLabel ?? "chain upload",
          setup: r.plan?.action ?? r.chain.direction,
          bias: r.plan?.action === "BUY CALL" ? "Bullish" : r.plan?.action === "BUY PUT" ? "Bearish" : undefined,
          score: r.combined,
          notes: r.chain.notes.slice(0, 3).join(" | "),
        })),
      );
      return prev;
    });
  }

  function addFiles(list: FileList | null) {
    const picked = Array.from(list ?? []).filter(f => f.type.startsWith("image/") || isCsvFile(f));
    if (picked.length === 0) { toast.error("Pick option chain screenshots or .csv exports"); return; }
    const queue: FileState[] = picked.map(f => ({ id: crypto.randomUUID(), name: f.name, status: "queued", file: f }));
    setFiles(prev => [...prev, ...queue]);
    void processAll(queue).then(() => toast.success(`${picked.length} chain file(s) processed`));
  }


  function retryFailed() {
    const again = failed.map(f => ({ ...f, status: "queued" as const, error: undefined }));
    if (again.length === 0) return;
    setFiles(prev => prev.map(f => (f.status === "error" ? { ...f, status: "queued", error: undefined } : f)));
    void processAll(again);
  }

  function clearAll() {
    setFiles([]);
    setReads([]);
    setOpen(null);
  }

  return (
    <div className="space-y-4">
      <Card className="bg-panel border-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm uppercase tracking-wide text-gold">Advance chain scanner</CardTitle>
          <p className="text-xs text-muted-foreground">
            Upload current-month and next-month option chain screenshots or .csv exports for as many stocks as you like. Symbol and expiry
            are detected automatically, then every stock is ranked by chain conviction and your Double Screen Check read.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <input
            ref={inputRef}
            type="file"
            accept="image/*,.csv,text/csv"
            multiple
            className="hidden"
            onChange={e => { addFiles(e.target.files); e.target.value = ""; }}
          />
          <div
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
            className="rounded-lg border border-dashed border-border bg-background/40 p-4 text-center"
          >
            <Button
              variant="outline"
              className="h-12 w-full sm:w-auto"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {busy ? `Reading ${done}/${files.length}…` : "Upload chain screenshots or CSV"}
            </Button>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Or drop files here — screenshots (.png/.jpg) or option chain .csv exports. Two per stock (this month + next month) gives the best read.
            </p>
          </div>

          {files.length > 0 && (
            <>
              <Progress value={(done / files.length) * 100} className="h-1.5" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="font-mono">
                  {done}/{files.length} read · {rows.length} stock{rows.length === 1 ? "" : "s"} ranked
                  {failed.length > 0 && <span className="text-warn"> · {failed.length} failed</span>}
                </span>
                <div className="flex gap-2">
                  {failed.length > 0 && (
                    <Button size="sm" variant="outline" onClick={retryFailed} disabled={busy}>
                      <RefreshCw className="mr-1 h-3.5 w-3.5" /> Retry failed
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={clearAll} disabled={busy}>
                    <Trash2 className="mr-1 h-3.5 w-3.5" /> Clear scan
                  </Button>
                </div>
              </div>
              {failed.length > 0 && (
                <ul className="space-y-0.5 text-[11px] text-warn">
                  {failed.slice(0, 5).map(f => (
                    <li key={f.id} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      <span className="truncate">{f.name}: {f.error}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {rows.length > 0 && (
        <Card ref={resultsRef} className="bg-panel border-border">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm uppercase tracking-wide text-gold">
                Ranked candidates · R:R 1:{rrTarget}
              </CardTitle>
              <ExportButtons
                targetRef={resultsRef}
                rows={() => rows.map(r => ({
                  Symbol: r.symbol,
                  Action: r.plan?.action ?? "—",
                  Strike: r.plan?.strike ?? "",
                  "Premium entry": r.plan?.premiumEntry ?? "",
                  "Premium target": r.plan?.premiumTarget ?? "",
                  "Premium stop": r.plan?.premiumStop ?? "",
                  IV: r.plan?.iv ?? "",
                  "Holding days": r.plan?.holdingDays ?? "",
                  "Chain direction": r.chain.direction,
                  "Chain conviction": r.chain.conviction,
                  "Tech score": r.techScore ?? "",
                  "Tech bias": r.techBias ?? "",
                  Combined: r.combined,
                  Notes: r.chain.notes.join(" | "),
                }))}
                filename="chain-scan"
                sheet="Chain Scan"
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {rows.map(row => {
              const expanded = open === row.symbol;
              const dir = row.plan?.action;
              return (
                <div key={row.symbol} className="overflow-hidden rounded-md border border-border">
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : row.symbol)}
                    className="w-full p-3 text-left transition hover:bg-background/40"
                  >
                    <div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-center">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold">{row.symbol}</span>
                        {dir ? (
                          <Badge className={`${dir === "BUY CALL" ? "bg-bull" : "bg-bear"} text-primary-foreground text-[10px]`}>{dir}</Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px]">Avoid — no edge</Badge>
                        )}
                        <Badge variant="outline" className="font-mono text-[10px]">{row.far ? "2 expiries" : "1 expiry"}</Badge>
                      </div>
                      <ScoreBar label="Chain score" value={row.chain.score} />
                      <ScoreBar label="Technical score" value={row.techScore} />
                      <div className="flex items-center justify-between gap-3 md:justify-end">
                        <div className="text-right">
                          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Combined</div>
                          <div className="font-mono text-lg font-bold text-gold">{row.combined}</div>
                        </div>
                        {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                      </div>
                    </div>
                    {row.plan && (
                      <div className="mt-2 font-mono text-[11px] text-muted-foreground">
                        {fmt(row.plan.strike)} @ {fmt(row.plan.premiumEntry, "₹")} → {fmt(row.plan.premiumTarget, "₹")} by {row.plan.targetDate}
                      </div>
                    )}
                  </button>
                  {expanded && <RowDetail row={row} onScreen={onScreen} />}
                </div>
              );
            })}
            <Separator />
            <p className="text-[11px] text-muted-foreground">
              Buy-only output: long CALL or long PUT, never selling. Scores read from the screenshots you uploaded, so
              refresh the images before acting. Educational use only.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
