import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Loader2, Plug, Search, Send, FileDown, FileSpreadsheet, Trash2, Sun, Moon } from "lucide-react";
import { toast } from "sonner";
import { fyersStatus } from "@/lib/obo.functions";
import { analyzeAsk, askAnalystChat, searchAskInstruments, type AaReport, type AaAi } from "@/lib/aa.functions";
import type { AaInstrument } from "@/lib/aa-instruments";
import { FNO_STOCKS, isFnoStock } from "@/lib/fno-universe";
import { downloadPdf, downloadXlsx, stamp } from "@/lib/exporters";
import type { Candle } from "@/lib/indicators";
import { AskAnalystOi, oiHighlight } from "@/components/AskAnalystOi";
import { SaveToSticky } from "@/components/SaveToSticky";
import { buildBuyerPlan, type BuyerSide } from "@/lib/aa-buyer-plan";

type Snap = { at: number; price: number; regime: string; bias: string; tech: number; conf: number; buildup: string | null; pcr: number | null; rsiD: number };
const MEM = "aa-memory";
const readMem = (): Record<string, Snap[]> => { try { return JSON.parse(localStorage.getItem(MEM) ?? "{}"); } catch { return {}; } };
const fmt = (x: number | null | undefined) => (x == null ? "—" : x.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const tone = (b: string) => (/BULL|POSITIVE/.test(b) ? "text-bull" : /BEAR|NEGATIVE/.test(b) ? "text-bear" : "text-gold");

function Chart({ c, levels, title }: { c: Candle[]; levels: { label: string; price: number; kind: string }[]; title: string }) {
  const W = 760, H = 240, P = 4;
  const lv = levels.filter(l => l.price > 0);
  const hi = Math.max(...c.map(x => x.h)), lo = Math.min(...c.map(x => x.l));
  const inRange = lv.filter(l => l.price <= hi * 1.08 && l.price >= lo * 0.92);
  const top = Math.max(hi, ...inRange.map(l => l.price)), bot = Math.min(lo, ...inRange.map(l => l.price));
  const y = (p: number) => P + ((top - p) / (top - bot || 1)) * (H - 2 * P), bw = (W - 90) / c.length;
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold text-muted-foreground">{title}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded border border-border bg-background">
        {c.map((x, i) => { const up = x.c >= x.o, cx = i * bw + bw / 2; return (
          <g key={i} className={up ? "text-bull" : "text-bear"}>
            <line x1={cx} x2={cx} y1={y(x.h)} y2={y(x.l)} stroke="currentColor" strokeWidth={1} />
            <rect x={cx - bw * 0.35} width={bw * 0.7} y={y(Math.max(x.o, x.c))} height={Math.max(1, Math.abs(y(x.o) - y(x.c)))} fill="currentColor" />
          </g>); })}
        {inRange.map((l, i) => (
          <g key={i} className={l.kind === "resistance" ? "text-bear" : l.kind === "trigger" ? "text-gold" : "text-bull"}>
            <line x1={0} x2={W - 90} y1={y(l.price)} y2={y(l.price)} stroke="currentColor" strokeDasharray="4 3" strokeWidth={0.8} opacity={0.8} />
            <text x={W - 88} y={y(l.price) + 3} fontSize={9} fill="currentColor">{l.label} {fmt(l.price)}</text>
          </g>))}
      </svg>
    </div>
  );
}

function Sec({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-lg border border-border bg-panel/60 p-3"><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-gold">{title}</h3><div className="space-y-1 text-xs">{children}</div></section>;
}

export function AskAnalyst() {
  const status = useServerFn(fyersStatus), run = useServerFn(analyzeAsk), chat = useServerFn(askAnalystChat);
  const lookup = useServerFn(searchAskInstruments);
  const [matches, setMatches] = useState<AaInstrument[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [reportError, setReportError] = useState("");
  const [connected, setConnected] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [q, setQ] = useState(""); const [busy, setBusy] = useState(false);
  const [rep, setRep] = useState<AaReport | null>(null); const [aiRes, setAi] = useState<AaAi>(null);
  const [prev, setPrev] = useState<Snap | null>(null); const [mem, setMem] = useState<Record<string, Snap[]>>({});
  const [msgs, setMsgs] = useState<{ role: "user" | "assistant"; content: string }[]>([]); const [ask, setAsk] = useState(""); const [asking, setAsking] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { status().then(s => setConnected(s.connected)).catch(() => {}); setMem(readMem()); }, [status]);
  useEffect(() => {
    let active = true;
    if (q.trim().length < 2) { setMatches([]); return; }
    const timer = setTimeout(() => {
      lookup({ data: { q } }).then(rows => { if (active) { setMatches(rows); setLookupError(""); } }).catch(() => { if (active) { setMatches([]); setLookupError("Stock directory unavailable — retry shortly."); } });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [q, lookup]);

  async function analyse(sym = q) {
    const s = sym.trim().toUpperCase(); if (!s) return;
    setBusy(true); setQ(s); setRep(null); setAi(null); setReportError("");
    try {
      const r = await run({ data: { symbol: s } });
      if (r.error || !r.report) { setReportError(r.error ?? "No result"); toast.error(r.error ?? "No result"); return; }
      if (r.aiError) toast.warning(`News/verdict unavailable: ${r.aiError}`);
      const m = readMem(), list = m[s] ?? [];
      setPrev(list[0] ?? null); setRep(r.report); setAi(r.ai); setMsgs([]);
      const snap: Snap = { at: Date.now(), price: r.report.ltp ?? r.report.price, regime: r.report.regime, bias: r.report.bias, tech: r.report.tech.score, conf: r.report.confidence.score, buildup: r.report.futures?.buildup ?? null, pcr: r.report.options?.pcr ?? null, rsiD: r.report.indicators.rsiD };
      m[s] = [snap, ...list].slice(0, 20); localStorage.setItem(MEM, JSON.stringify(m)); setMem(m);
    } catch (e) { const message = e instanceof Error ? e.message : "Failed"; setReportError(message); toast.error(message); } finally { setBusy(false); }
  }
  async function send() {
    if (!rep || !ask.trim()) return;
    const question = ask.trim(); setAsk(""); setAsking(true);
    const hist = msgs.slice(-8); setMsgs([...msgs, { role: "user", content: question }]);
    const r = await chat({ data: { report: JSON.stringify({ ...rep, chart: undefined, ai: aiRes }).slice(0, 60000), question, history: hist } }).catch(e => ({ answer: "", error: String(e) }));
    setMsgs(x => [...x, { role: "assistant", content: r.error ? `⚠ ${r.error}` : r.answer }]); setAsking(false);
  }
  const delMem = (s: string) => { const m = readMem(); delete m[s]; localStorage.setItem(MEM, JSON.stringify(m)); setMem(m); };
  const excel = () => rep && downloadXlsx([
    ...[["Symbol", rep.symbol], ["Name", rep.name], ["Price", rep.ltp ?? rep.price], ["Change %", rep.chgPct ?? ""], ["Regime", rep.regime], ["Bias", rep.bias], ["Risk", rep.riskLevel], ["Technical score", rep.tech.score], ["Confidence", rep.confidence.score],
      ["Daily trend", rep.daily.trend], ["Daily structure", rep.daily.structure], ["Weekly trend", rep.weekly.trend], ["Weekly structure", rep.weekly.structure],
      ["Futures", rep.futures ? `${rep.futures.symbol} ₹${rep.futures.ltp} · OI ${rep.futures.oi ?? "—"} (${rep.futures.oiChgPct ?? "—"}%) · ${rep.futures.buildup}` : "N/A"],
      ["Options", rep.options ? `PCR ${rep.options.pcr} · Call wall ${rep.options.callWall} · Put wall ${rep.options.putWall}` : rep.coverage?.options ?? "Unavailable"],
      ["Instrument", rep.coverage ? `${rep.coverage.fy} · ${rep.coverage.kind} · F&O list ${rep.coverage.asOf}` : rep.symbol],
      ["Futures availability", rep.coverage?.futures ?? "Unavailable"],
      ["Relative strength", rep.relative.label], ["Bull trigger", rep.bull.confirm], ["Bull targets", rep.bull.targets.join(" / ")], ["Bear trigger", rep.bear.confirm], ["Bear targets", rep.bear.targets.join(" / ")],
      ["Conflicts", rep.conflicts.join("; ")], ["Verdict", aiRes?.verdict ?? ""], ["News", (aiRes?.news ?? []).map(n => `[${n.impact}] ${n.title}`).join(" | ")], ["Watch", rep.watch.join("; ")]].map(([k, v]) => ({ Field: k, Value: v })),
    ...(plan ? [["Buyer plan — window", `${plan.window} ${plan.expiryNote}`], ["Buyer plan — preferred", plan.preferred], ["Buyer plan — CALL", sideText(plan.call)], ["Buyer plan — PUT", sideText(plan.put)], ["Buyer plan — OI exit (CALL)", plan.call.oiExit], ["Buyer plan — OI exit (PUT)", plan.put.oiExit], ["Buyer plan — time stop", plan.timeStop], ["Buyer plan — no-trade", plan.noTrade.join("; ") || "None"]].map(([k, v]) => ({ Field: k, Value: v })) : []),
    ...rep.tech.rows.map(r => ({ Field: r.name, Value: `${r.value} — ${r.signal}` })),
    ...rep.levels.map(l => ({ Field: `Level: ${l.label}`, Value: l.price })),
    ...(rep.options?.buildup.contracts ?? []).map(c => ({ Field: `Option ${c.strike} ${c.type} · ${c.symbol}`, Value: `${c.state} · Premium change ${c.priceChangePct ?? "unavailable"}% · OI ${c.oi ?? "unavailable"} · OI addition ${c.oiChg ?? "unavailable"} · Expiry ${rep.options?.expiry}` })),
  ], `ask-analyst-${rep.symbol}-${stamp()}`, "Ask Analyst");

  const [cap, setCap] = useState(200000), [riskPct, setRiskPct] = useState(1.5), [lot, setLot] = useState(75);
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem("aa-buyer-risk") ?? "null"); if (v) { setCap(v.cap); setRiskPct(v.riskPct); setLot(v.lot); } } catch { /* ignore */ } }, []);
  useEffect(() => { localStorage.setItem("aa-buyer-risk", JSON.stringify({ cap, riskPct, lot })); }, [cap, riskPct, lot]);
  const plan = rep ? buildBuyerPlan({ price: rep.ltp ?? rep.price, bias: rep.bias, atr: rep.indicators.atr, conflicts: rep.conflicts, bull: rep.bull, bear: rep.bear, options: rep.options }) : null;
  const sideText = (s: BuyerSide) => `${s.type === "CE" ? "BUY CALL" : "BUY PUT"} ${s.strike ?? "—"}${s.type} when price closes ${s.type === "CE" ? "above" : "below"} ${s.trigger} · premium ${s.premium ?? "—"} · premium stop ${s.premiumStop ?? "—"} · underlying stop ${s.underlyingStop} · targets ${s.targets.join(" / ")}`;
  const recent = Object.entries(mem).sort((a, b) => (b[1][0]?.at ?? 0) - (a[1][0]?.at ?? 0)).slice(0, 12);
  const r = rep;
  return (
    <div className="space-y-4">
      <Card className="border-gold/20">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><CardTitle className="text-lg">ASK ANALYST</CardTitle><p className="text-xs text-muted-foreground">Ask the Stock. Understand the Context. Make the Decision.</p></div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={connected ? "text-bull" : "text-bear"}>{connected ? "Fyers live" : "Fyers not connected"}</Badge>
              <Button asChild size="sm" variant="outline"><a href="/api/public/fyers-login"><Plug className="mr-1.5 h-4 w-4" />{connected ? "Reconnect" : "Connect Fyers"}</a></Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); analyse(); }}>
            <Input aria-label="Stock or index" value={q} onChange={e => setQ(e.target.value)} placeholder="SWIGGY, company name, BSE code or index" className="h-11 text-base" />
            <Button type="submit" disabled={busy} className="h-11">{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Search className="mr-1.5 h-4 w-4" />}Analyse</Button>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted-foreground" htmlFor="aa-fno">F&O stocks · {FNO_STOCKS.length}</label>
            <select id="aa-fno" aria-label="F&O stock" value="" onChange={e => { if (e.target.value) setQ(e.target.value); }} className="max-w-full rounded border border-border bg-background p-2 text-xs"><option value="">Select F&O stock</option>{FNO_STOCKS.map(s => <option key={s} value={s}>{s}</option>)}</select>
          </div>
          {!busy && !!matches.length && (!rep || ![rep.symbol, rep.coverage?.fy].includes(q.trim().toUpperCase())) && <div className="grid gap-1 sm:grid-cols-2" aria-label="Matching stocks">{matches.map(s => <Button key={s.fy} variant="outline" disabled={busy} onClick={() => analyse(s.fy)} className="h-auto justify-between gap-2 whitespace-normal py-2 text-left text-xs"><span className="min-w-0">{s.name}<span className="block text-muted-foreground">{s.fy} · {s.code}</span></span><Badge variant="outline">{isFnoStock(s.symbol) ? "F&O" : "Non-F&O"}</Badge></Button>)}</div>}
          {lookupError && <p className="text-xs text-gold">{lookupError}</p>}
          {reportError && <p role="alert" className="text-sm text-bear">{reportError}</p>}
          {!!recent.length && <div className="flex flex-wrap gap-1.5 text-[11px]"><span className="text-muted-foreground">Recently analysed:</span>
            {recent.map(([s, l]) => <span key={s} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5">
              <button onClick={() => analyse(s)} className="font-semibold hover:text-gold">{s}</button><span className={tone(l[0]!.bias)}>{l[0]!.bias}</span>
              <button aria-label={`Delete ${s}`} onClick={() => delMem(s)}><Trash2 className="h-3 w-3 text-muted-foreground" /></button></span>)}</div>}
          {busy && <p className="text-xs text-muted-foreground">Reading FYERS daily/weekly candles, futures, option chain and recent news… (≈10–20 s)</p>}
        </CardContent>
      </Card>

      {r && <>
        <div className="flex flex-wrap justify-end gap-2">
          <div className="flex rounded-md border border-border p-0.5" aria-label="Report theme">
            <Button size="sm" variant={theme === "light" ? "secondary" : "ghost"} aria-pressed={theme === "light"} onClick={() => setTheme("light")}><Sun className="h-4 w-4" />White</Button>
            <Button size="sm" variant={theme === "dark" ? "secondary" : "ghost"} aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}><Moon className="h-4 w-4" />Dark</Button>
          </div>
          <Button size="sm" variant="outline" onClick={excel}><FileSpreadsheet className="mr-1.5 h-4 w-4" />Excel</Button>
          <Button size="sm" variant="outline" onClick={() => downloadPdf(ref.current, `ask-analyst-${r.symbol}-${theme}-${stamp()}`).then(() => toast.success("A4 PDF ready")).catch(e => toast.error(String(e)))}><FileDown className="mr-1.5 h-4 w-4" />A4 PDF</Button>
          <SaveToSticky snapshot={() => ({ module: "Ask Analyst", symbol: r.symbol, subtitle: `${r.regime} · ${r.bias}`, direction: /BEAR|NEGATIVE/.test(r.bias) ? "bear" : "bull", badge: r.bias, score: r.confidence.score, current: r.ltp ?? r.price, targets: [], stats: [["Technical score", String(r.tech.score)], ["Daily RSI", String(r.indicators.rsiD)], ["Futures", r.futures?.buildup ?? "—"]] })} />
        </div>
        <div ref={ref} data-poster-theme={theme} className={`poster-theme-${theme} space-y-3 p-3`}>
          <section className="rounded-lg border border-gold/30 bg-panel p-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div><div className="text-xl font-bold">{r.name} <span className="text-sm text-muted-foreground">({r.symbol})</span></div>
                {r.coverage && <div className="text-xs text-muted-foreground">{r.coverage.fy} · {r.coverage.kind} · F&O list as of {r.coverage.asOf} · {r.coverage.dailyBars} daily / {r.coverage.weeklyBars} weekly bars</div>}
                <div className="text-2xl font-bold">₹{fmt(r.ltp ?? r.price)} {r.chgPct != null && <span className={`text-sm ${r.chgPct >= 0 ? "text-bull" : "text-bear"}`}>{r.chgPct >= 0 ? "+" : ""}{r.chgPct}%</span>}</div>
                <div className="text-[10px] text-muted-foreground">Last completed daily candle {new Date(r.asOf).toLocaleDateString("en-IN")} · analysed {new Date().toLocaleString("en-IN")}</div></div>
              <div className="text-right"><div className={`text-lg font-bold ${tone(r.bias)}`}>{r.regime}</div>
                <div className="text-xs">Technical {r.tech.score}/100 · Confidence {r.confidence.score}/100 · Risk {r.riskLevel}</div></div>
            </div>
          </section>

          <div className="grid gap-3 md:grid-cols-2">
            <Sec title="Final verdict">{aiRes?.verdict ? <p>{aiRes.verdict}</p> : <p className="text-muted-foreground">Bias {r.bias.toLowerCase()} — {r.regime.toLowerCase()}.</p>}
              {aiRes?.why.map((w, i) => <div key={i}>• {w}</div>)}</Sec>
            <Sec title="Signal conflicts">{r.conflicts.length ? r.conflicts.map((c, i) => <div key={i} className="text-gold">⚠ {c}</div>) : <div className="text-bull">No major conflicts between timeframes, technicals and F&O data.</div>}</Sec>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <Chart c={r.chart.daily} levels={r.levels} title="Daily chart (last 120 completed candles) with key levels" />
            <Chart c={r.chart.weekly} levels={r.levels.filter(l => l.kind !== "trigger")} title="Weekly chart (last 60 completed weeks)" />
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <Sec title="Daily price action"><div className={tone(r.daily.trend.includes("up") ? "BULL" : r.daily.trend.includes("down") ? "BEAR" : "")}>{r.daily.trend}</div><div>{r.daily.structure}</div>
              <div>Support: {r.daily.supports.map(fmt).join(" · ") || "—"}</div><div>Resistance: {r.daily.resistances.map(fmt).join(" · ") || "—"}</div>{r.daily.notes.map((n, i) => <div key={i} className="text-muted-foreground">{n}</div>)}</Sec>
            <Sec title="Weekly structure"><div className={tone(r.weekly.regime)}>{r.weekly.trend}</div><div>{r.weekly.structure}</div>{r.weekly.notes.map((n, i) => <div key={i} className="text-muted-foreground">{n}</div>)}</Sec>
            <Sec title="Sector & market context"><div>Stock 20-day: {r.relative.r20}% · NIFTY 20-day: {r.relative.nifty20 ?? "—"}%</div><div className="font-semibold">{r.relative.label}</div></Sec>
          </div>

          <Sec title={`Technical confluence — ${r.tech.score}/100 (${r.tech.bias})`}>
            <div className="grid gap-x-4 sm:grid-cols-2">{r.tech.rows.map(x => <div key={x.name} className="flex justify-between border-b border-border/40 py-0.5"><span>{x.name}</span><span>{x.value} <b className={tone(x.signal)}>{x.signal}</b></span></div>)}</div>
          </Sec>

          <div className="grid gap-3 md:grid-cols-2">
            <Sec title="Futures intelligence">{r.futures ? <>
              <div>{r.futures.symbol} · ₹{fmt(r.futures.ltp)} ({r.futures.chp ?? "—"}%)</div>
              <div>Basis ₹{fmt(r.futures.basis)} ({r.futures.basisPct}%) · Volume {fmt(r.futures.volume)}</div>
              <div>OI {fmt(r.futures.oi)} · Prev OI {fmt(r.futures.pdoi)} · Change {r.futures.oiChgPct ?? "—"}%</div>
              <div className={`font-semibold ${tone(/Long build|covering/.test(r.futures.buildup) ? "BULL" : /Short build|unwinding/.test(r.futures.buildup) ? "BEAR" : "")}`}>{r.futures.buildup}</div><div className="text-muted-foreground">{r.futures.read}</div>
            </> : <div className="text-muted-foreground">{r.coverage?.futures ?? "Futures data unavailable — no classification inferred."}</div>}</Sec>
            <Sec title="Options / OI positioning">{r.options ? <>
              <div>Expiry {r.options.expiry} · PCR {r.options.pcr ?? "—"}</div>
              <div><mark className={r.options.callWall != null && r.options.buildup.contracts.some(c => c.type === "CE" && c.strike === r.options?.callWall && (c.oi ?? 0) > 0) ? `${oiHighlight} inline-block rounded px-1.5 py-0.5` : "bg-transparent text-bear"}>Call resistance (highest CE OI): {fmt(r.options.callWall)}</mark> · largest CE OI addition {fmt(r.options.callWriting)}</div>
              <div><mark className={r.options.putWall != null && r.options.buildup.contracts.some(c => c.type === "PE" && c.strike === r.options?.putWall && (c.oi ?? 0) > 0) ? `${oiHighlight} inline-block rounded px-1.5 py-0.5` : "bg-transparent text-bull"}>Put support (highest PE OI): {fmt(r.options.putWall)}</mark> · largest PE OI addition {fmt(r.options.putWriting)}</div>
              <div className="text-muted-foreground">{r.options.read}</div>
            </> : <div className="text-muted-foreground">{r.coverage?.options ?? "No option chain available."}</div>}</Sec>
          </div>

          {r.options && <Sec title="Strike-level buildup — nearest expiry">
            <AskAnalystOi options={r.options} />
            <p className="pt-2 text-muted-foreground">Expiry {r.options.expiry}. Ranked by largest OI addition among fetched strikes (10 around ATM per side), not the entire exchange chain. Long buildup = premium rises + OI rises; short buildup = premium falls + OI rises. CE/PE buildup describes the option premium, not a guaranteed stock direction.</p>
          </Sec>}

          {plan && <Sec title="Option buyer plan — 2–4 day / weekly expiry (buy CALL or PUT only)">
            <div className="flex flex-wrap gap-2 pb-1 text-[11px]" data-html2canvas-ignore>
              <label>Capital ₹<input type="number" value={cap} onChange={e => setCap(+e.target.value || 0)} className="ml-1 w-24 rounded border border-border bg-background px-1" /></label>
              <label>Risk %<input type="number" step="0.5" value={riskPct} onChange={e => setRiskPct(+e.target.value || 0)} className="ml-1 w-14 rounded border border-border bg-background px-1" /></label>
              <label>Lot size<input type="number" value={lot} onChange={e => setLot(+e.target.value || 0)} className="ml-1 w-16 rounded border border-border bg-background px-1" /></label>
            </div>
            <div>{plan.window} {plan.expiryNote}</div>
            <div>OI map: {plan.oiMap.join(" · ") || "unavailable"}</div>
            <div className="font-semibold">Preferred side: <span className={plan.preferred === "CALL" ? "text-bull" : plan.preferred === "PUT" ? "text-bear" : "text-gold"}>{plan.preferred === "NONE" ? "None — trade only the side that triggers" : `${plan.preferred} (other side only if triggered)`}</span></div>
            <div className="grid gap-2 pt-1 md:grid-cols-2">
              {[plan.call, plan.put].map(s => { const z = plan.sizing(cap, riskPct, lot, s); const bull = s.type === "CE"; return (
                <div key={s.type} className={`rounded border p-2 ${bull ? "border-bull/40" : "border-bear/40"}`}>
                  <div className={`font-bold ${bull ? "text-bull" : "text-bear"}`}>Aggressive {bull ? "CALL" : "PUT"} buy point</div>
                  <div>Buy {s.strike ?? "—"} {s.type} when a 15-min/hourly candle closes {bull ? "above" : "below"} <b>₹{fmt(s.trigger)}</b></div>
                  <div>Premium now ₹{fmt(s.premium)} · premium stop ₹{fmt(s.premiumStop)} (−35%)</div>
                  <div>Underlying stop ₹{fmt(s.underlyingStop)} — exit at whichever stop hits first</div>
                  <div>Targets ₹{s.targets.map(fmt).join(" / ₹") || "—"} (book half at T1, trail rest)</div>
                  <div>Risk ₹{fmt(z.risk)} → max {z.lots ?? "—"} lot(s)</div>
                  <div className="text-muted-foreground">{s.oiExit}</div>
                </div>); })}
            </div>
            <div>Time stop: {plan.timeStop}</div>
            {plan.noTrade.length ? plan.noTrade.map((n, i) => <div key={i} className="text-gold">⚠ No-trade/caution: {n}</div>) : <div className="text-bull">No no-trade conditions detected.</div>}
            <p className="text-muted-foreground">Planning points from live OI and completed daily candles — not guaranteed outcomes. Option buying can lose the full premium.</p>
          </Sec>}

          <Sec title={`News & deals — ${aiRes?.newsState ?? "unavailable"}`}>
            {aiRes?.news.length ? aiRes.news.map((n, i) => <div key={i} className="border-b border-border/40 pb-1">
              <a href={n.link} target="_blank" rel="noreferrer" className="font-semibold hover:text-gold">{n.title}</a>
              <div className="text-[10px] text-muted-foreground">{n.source} · {n.date} · {n.category} · <b className={tone(n.impact)}>{n.impact}</b></div><div>{n.why}</div></div>)
              : <div className="text-muted-foreground">No relevant recent news found. Nothing is assumed.</div>}
            {!!aiRes?.catalysts.length && <div className="pt-1"><b>Upcoming catalysts:</b> {aiRes.catalysts.join(" · ")}</div>}
          </Sec>

          <div className="grid gap-3 md:grid-cols-2">
            <Sec title="Bullish scenario">{r.bull.case.map((c, i) => <div key={i}>• {c}</div>)}<div className="text-bull">Confirm above ₹{fmt(r.bull.confirm)} → targets ₹{r.bull.targets.map(fmt).join(" / ₹")}</div><div className="text-bear">Bull thesis invalid below ₹{fmt(r.bull.invalidation)}</div></Sec>
            <Sec title="Bearish scenario">{r.bear.case.map((c, i) => <div key={i}>• {c}</div>)}<div className="text-bear">Confirm below ₹{fmt(r.bear.confirm)} → targets ₹{r.bear.targets.map(fmt).join(" / ₹")}</div><div className="text-bull">Bear thesis invalid above ₹{fmt(r.bear.invalidation)}</div></Sec>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <Sec title="Key levels">{[...r.levels].sort((a, b) => b.price - a.price).map((l, i) => <div key={i} className="flex justify-between"><span>{l.label}</span><b className={l.kind === "resistance" ? "text-bear" : l.kind === "trigger" ? "text-gold" : "text-bull"}>₹{fmt(l.price)}</b></div>)}</Sec>
            <Sec title="Tradeability"><div><b>Intraday:</b> {r.tradeability.intraday}</div><div><b>Positional:</b> {r.tradeability.positional}</div><div><b>Options:</b> {r.tradeability.options}</div><div><b>Investment:</b> {r.tradeability.investment}</div></Sec>
            <Sec title="What I would watch">{r.watch.map((w, i) => <div key={i}>{i + 1}. {w}</div>)}</Sec>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <Sec title="What changed since last analysis">{prev ? <>
              <div className="text-muted-foreground">Previous: {new Date(prev.at).toLocaleString("en-IN")}</div>
              <div>Price ₹{fmt(prev.price)} → ₹{fmt(r.ltp ?? r.price)} ({(((r.ltp ?? r.price) - prev.price) / prev.price * 100).toFixed(2)}%)</div>
              <div>Regime: {prev.regime} → <b className={tone(r.bias)}>{r.regime}</b></div>
              <div>Technical score {prev.tech} → {r.tech.score} · Daily RSI {prev.rsiD} → {r.indicators.rsiD}</div>
              <div>Futures: {prev.buildup ?? "—"} → {r.futures?.buildup ?? "—"} · PCR {prev.pcr ?? "—"} → {r.options?.pcr ?? "—"}</div>
            </> : <div className="text-muted-foreground">First analysis of this stock on this device.</div>}</Sec>
            <Sec title={`Analysis journey & confidence (${r.confidence.score}/100)`}>
              {r.confidence.parts.map(p => <div key={p.label} className="flex justify-between"><span>{p.label}</span><span>{p.pts}/{p.max}</span></div>)}
              {(mem[r.symbol] ?? []).slice(0, 6).map((s, i) => <div key={i} className="text-[10px] text-muted-foreground">{new Date(s.at).toLocaleDateString("en-IN")} · ₹{fmt(s.price)} · <span className={tone(s.bias)}>{s.regime}</span></div>)}
            </Sec>
          </div>
          <p className="text-[10px] text-muted-foreground">Research view from FYERS completed candles, live quotes, futures/option OI and public headlines. Scenarios are conditional on the stated levels — not a guarantee or investment advice.</p>
        </div>

        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Ask about {r.symbol}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <div className="flex flex-wrap gap-1.5">{["Why is this bullish or bearish?", "Where is the best confirmation level?", "What are F&O participants doing?", "Which news matters most?", "What would invalidate the view?"].map(s => <Button key={s} size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setAsk(s)}>{s}</Button>)}</div>
            <div className="max-h-80 space-y-2 overflow-auto">{msgs.map((m, i) => <div key={i} className={`rounded p-2 text-xs ${m.role === "user" ? "bg-muted" : "border border-gold/20"}`}>{m.content}</div>)}</div>
            <form className="flex gap-2" onSubmit={e => { e.preventDefault(); send(); }}>
              <Input value={ask} onChange={e => setAsk(e.target.value)} placeholder="Ask anything about this stock…" />
              <Button type="submit" disabled={asking}>{asking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</Button>
            </form>
          </CardContent>
        </Card>
      </>}
    </div>
  );
}
