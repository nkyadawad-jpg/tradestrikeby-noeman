import { createFileRoute } from "@tanstack/react-router";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

export const Route = createFileRoute("/api/public/dbg")({
  server: {
    handlers: {
      GET: async () => {
        const urls = [
          "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=1mo&interval=1d",
          "https://query2.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=1mo&interval=1d",
          "https://query1.finance.yahoo.com/v7/finance/quote?symbols=RELIANCE.NS",
          "https://stooq.com/q/d/l/?s=rel.in&i=d",
        ];
        const out: Record<string, unknown> = {};
        for (const u of urls) {
          try {
            const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "application/json" } });
            const t = await r.text();
            out[u] = { status: r.status, body: t.slice(0, 120) };
          } catch (e) {
            out[u] = { error: (e as Error).message };
          }
        }
        return Response.json(out);
      },
    },
  },
});
