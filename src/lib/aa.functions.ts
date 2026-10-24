import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { analyzeStock, type AaReport } from "./aa-scan";
import { resample, type Candle } from "./indicators";
import { aaFutures, loadAaHistory, matchAaInstruments } from "./aa-instruments";
import { isFnoStock, FNO_LIST_AS_OF } from "./fno-universe";
import { errCompleted } from "./err-candles";

export type { AaReport };
export type AaNews = { title: string; source: string; link: string; date: string; category: string; impact: "POSITIVE" | "NEGATIVE" | "NEUTRAL"; why: string };
export type AaAi = { news: AaNews[]; catalysts: string[]; verdict: string; why: string[]; newsState: string } | null;

const GATEWAY = "https://ai.gateway.lovable.dev/v1/chat/completions";
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function dropForming(c: Candle[], now: number) {
  const lc = c[c.length - 1]; if (!lc) return c;
  const ist = new Date(now + 5.5 * 3600_000), l = new Date(lc.t + 5.5 * 3600_000);
  if (l.toISOString().slice(0, 10) === ist.toISOString().slice(0, 10) && ist.getUTCHours() * 60 + ist.getUTCMinutes() < 930) return c.slice(0, -1);
  return c;
}
const decode = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

async function googleNews(q: string) {
  try {
    const res = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}+when:30d&hl=en-IN&gl=IN&ceid=IN:en`);
    if (!res.ok) return [];
    const xml = await res.text();
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 20).map(m => {
      const g = (t: string) => decode(m[1]!.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "");
      return { title: g("title"), link: g("link"), date: g("pubDate"), source: g("source") };
    }).filter(x => x.title);
  } catch { return []; }
}

async function ai(messages: unknown[], json: boolean) {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new Error("AI is not configured.");
  const res = await fetch(GATEWAY, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "Lovable-API-Key": key },
    body: JSON.stringify({ model: "google/gemini-3-flash-preview", messages, ...(json ? { response_format: { type: "json_object" } } : {}) }),
  });
  if (res.status === 429) throw new Error("AI rate limit — try again in a moment.");
  if (res.status === 402) throw new Error("AI credits exhausted for this workspace.");
  if (!res.ok) throw new Error(`AI request failed (${res.status}).`);
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? "";
}

/** Compact report summary given to the AI — numbers only from FYERS-derived report. */
const brief = (r: AaReport) => JSON.stringify({
  symbol: r.symbol, name: r.name, price: r.ltp ?? r.price, chgPct: r.chgPct, regime: r.regime, bias: r.bias, daily: r.daily, weekly: r.weekly,
  techScore: r.tech.score, indicators: r.indicators, futures: r.futures, options: r.options && { ...r.options, rows: undefined }, relative: r.relative,
  bull: r.bull, bear: r.bear, conflicts: r.conflicts,
});

export const searchAskInstruments = createServerFn({ method: "GET" })
  .inputValidator(i => z.object({ q: z.string().trim().min(1).max(80) }).parse(i))
  .handler(async ({ data }) => {
    const { aaDirectory } = await import("./aa-instruments.server");
    const rows = (await Promise.all([aaDirectory("NSE_CM"), aaDirectory("BSE_CM")])).flat();
    return matchAaInstruments(rows, data.q);
  });

export const analyzeAsk = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({ symbol: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9&\-_.: ]+$/) }).parse(i))
  .handler(async ({ data }): Promise<{ report: AaReport | null; ai: AaAi; error: string | null; aiError: string | null }> => {
    const f = await import("./fyers.server");
    const token = getCookie(f.TOKEN_COOKIE);
    if (!token) return { report: null, ai: null, error: "Fyers not connected — click Connect Fyers and log in (daily).", aiError: null };
    let sym = data.symbol.toUpperCase(), eq = f.toFyersUnderlying(sym);
    const now = Date.now();
    try {
      const { aaDirectory } = await import("./aa-instruments.server");
      const isIndex = eq.endsWith("-INDEX") && !sym.includes(":");
      const equities = isIndex ? [] : (await Promise.all([aaDirectory("NSE_CM"), aaDirectory("BSE_CM")])).flat();
      const candidates = matchAaInstruments(equities, sym);
      const exact = candidates.filter(r => r.symbol === sym || r.fy === sym || `${r.exchange}:${r.symbol}` === sym || r.code === sym);
      // Same company listed on NSE and BSE shares an ISIN: prefer the NSE listing (sorted first).
      const sameCompany = candidates.length > 0 && new Set(candidates.map(r => r.isin || r.fy)).size === 1;
      const instrument = exact[0] ?? (sameCompany ? candidates[0] : undefined);
      if (!isIndex && !instrument) return { report: null, ai: null, error: candidates.length ? "Several stocks match — tap the exact NSE or BSE stock from the list below." : `No NSE or BSE stock found for "${sym}". Try the NSE symbol (e.g. SWIGGY), company name or BSE code.`, aiError: null };
      if (instrument) { eq = instrument.fy; sym = instrument.symbol; }
      const daily = dropForming(await loadAaHistory(offset => f.fetchCandles15(token, eq, 360, "D", offset)), now);
      if (daily.length < 60) return { report: null, ai: null, error: `Not enough FYERS history for ${sym} — check the symbol.`, aiError: null };
      const weekly = errCompleted(resample(daily, "weekly"), 7 * 86400_000, now);
      if (weekly.length < 20) return { report: null, ai: null, error: `Only ${weekly.length} completed weekly candles available for ${sym}; the report needs 20.`, aiError: null };
      let nifty: Candle[] = []; try { nifty = await f.fetchDailyLong(token, "NSE:NIFTY50-INDEX", 60); } catch { /* optional */ }
      let ltp: number | null = null, chgPct: number | null = null, name = instrument?.name ?? sym;
      try { const q = (await f.fetchQuotes(token, [eq]))[eq]; if (q) { ltp = q.lp; chgPct = q.chp; name = q.name ?? sym; } } catch { /* fallback to close */ }
      // Nearest-expiry futures: try this month, then next month
      let fut: Parameters<typeof analyzeStock>[0]["fut"] = null;
      const ist = new Date(now + 5.5 * 3600_000);
      // SENSEX/BANKEX futures trade on BSE; NIFTY50 alias maps to NIFTY futures
      const futRoot = sym === "NIFTY50" ? "NIFTY" : sym;
      const futEx = eq.startsWith("BSE:") ? "BSE" : "NSE";
      let futuresIssue = "", optionsIssue = "";
      // A BSE cash listing can share NSE stock derivatives; match the ISIN, never a similar company name.
      const derivativesInstrument = instrument?.exchange === "BSE" && instrument.isin ? equities.find(r => r.exchange === "NSE" && r.isin === instrument.isin && isFnoStock(r.symbol)) ?? instrument : instrument;
      const derivativeEq = derivativesInstrument?.fy ?? eq;
      const contractSymbols: string[] = [];
      if (derivativesInstrument) {
        try { contractSymbols.push(...aaFutures(await aaDirectory(derivativeEq.startsWith("BSE:") ? "BSE_FO" : "NSE_FO"), derivativesInstrument, now).map(r => r.fy).slice(0, 3)); } catch { futuresIssue = "Contract directory unavailable; attempted standard expiry symbols."; }
      }
      for (let k = 0; k < 3 && (!instrument || !contractSymbols.length); k++) {
        const dt = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + k, 1));
        const fs = `${futEx}:${futRoot}${String(dt.getUTCFullYear()).slice(2)}${MON[dt.getUTCMonth()]}FUT`;
        contractSymbols.push(fs);
      }
      for (const fs of contractSymbols) {
        if (fut) break;
        try { const dp = await f.fetchDepth(token, fs); if (dp?.ltp) fut = { symbol: fs, ltp: dp.ltp, chp: dp.chp, oi: dp.oi, pdoi: dp.pdoi, volume: dp.volume }; } catch { futuresIssue = "Fyers did not return a futures quote; this does not change the F&O classification."; }
      }
      let chain: Parameters<typeof analyzeStock>[0]["chain"] = null;
      // Fetch the option chain even if the futures quote failed (indices always have options)
      try { const ch = await f.fetchChain(token, derivativeEq, 10); if (ch.rows.length) chain = { expiry: ch.expiries[0]?.label ?? "", expiryTs: ch.expiries[0]?.ts ?? null, rows: ch.rows }; } catch { optionsIssue = "Fyers option-chain data unavailable for this instrument; no OI values assumed."; }
      const report = analyzeStock({ symbol: sym, name, daily, weekly, nifty, ltp, chgPct, fut, chain });
      if (!report) return { report: null, ai: null, error: "Insufficient data to analyse.", aiError: null };
      report.coverage = { exchange: eq.startsWith("BSE:") ? "BSE" : "NSE", fy: eq, kind: isIndex ? "Index" : isFnoStock(sym) ? "F&O" : "Non-F&O", asOf: FNO_LIST_AS_OF, dailyBars: daily.length, weeklyBars: weekly.length, futures: fut ? "Available" : futuresIssue || "No futures contract data returned by Fyers.", options: chain ? "Available" : optionsIssue || "No option contracts returned by Fyers." };

      // News + AI narrative (headlines from Google News RSS; AI never invents news)
      let aiOut: AaAi = null, aiError: string | null = null;
      const heads = await googleNews(`${name.replace(/\s+(LTD|LIMITED)\.?$/i, "")} share`);
      try {
        const txt = await ai([
          { role: "system", content: "You are a professional Indian equity & derivatives research analyst. Use ONLY the supplied FYERS-derived report and the supplied headlines. Never invent news, numbers, dates or events. If no headline is relevant, return an empty news list and say news is unclear. Not investment advice; be balanced. Reply JSON only: {\"news\":[{\"title\":string,\"source\":string,\"link\":string,\"date\":string,\"category\":\"Corporate\"|\"Deal/Order\"|\"Regulatory\"|\"Results\"|\"Sector/Market\"|\"Other\",\"impact\":\"POSITIVE\"|\"NEGATIVE\"|\"NEUTRAL\",\"why\":string}],\"catalysts\":string[],\"newsState\":string,\"verdict\":string,\"why\":string[]}. news: max 8 genuinely relevant items, copied title/link/source/date exactly. catalysts: upcoming events only if mentioned in headlines, else []. verdict: 2-3 sentences. why: 3-5 bullets." },
          { role: "user", content: `REPORT:\n${brief(report)}\n\nHEADLINES:\n${JSON.stringify(heads)}` },
        ], true);
        const p = JSON.parse(txt.match(/\{[\s\S]*\}/)?.[0] ?? "{}");
        const links = new Set(heads.map(h => h.link));
        aiOut = {
          news: (Array.isArray(p.news) ? p.news : []).filter((n: AaNews) => links.has(n.link)).slice(0, 8),
          catalysts: Array.isArray(p.catalysts) ? p.catalysts.map(String).slice(0, 6) : [],
          verdict: String(p.verdict ?? ""), why: Array.isArray(p.why) ? p.why.map(String).slice(0, 6) : [], newsState: String(p.newsState ?? "Unclear"),
        };
      } catch (e) { aiError = e instanceof Error ? e.message : "AI unavailable"; }
      return { report, ai: aiOut, error: null, aiError };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/token|auth|-16|-15|-8/i.test(msg)) return { report: null, ai: null, error: "Fyers session expired — reconnect Fyers.", aiError: null };
      return { report: null, ai: null, error: `Could not analyse ${sym}: ${msg}`, aiError: null };
    }
  });

export const askAnalystChat = createServerFn({ method: "POST" })
  .inputValidator(i => z.object({ report: z.string().max(60_000), question: z.string().trim().min(1).max(500), history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(10) }).parse(i))
  .handler(async ({ data }) => {
    try {
      const answer = await ai([
        { role: "system", content: "You are ASK ANALYST, an Indian equity/derivatives research analyst. Answer ONLY from the supplied report (FYERS data + vetted headlines). If the report lacks the information, say so. Cite exact levels. Keep answers under 150 words, plain language, balanced, no guarantees, not personalised investment advice." },
        { role: "user", content: `REPORT:\n${data.report}` },
        ...data.history, { role: "user", content: data.question },
      ], false);
      return { answer, error: null as string | null };
    } catch (e) { return { answer: "", error: e instanceof Error ? e.message : "AI unavailable" }; }
  });
