import { createFileRoute } from "@tanstack/react-router";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

export const Route = createFileRoute("/api/public/dbg")({
  server: {
    handlers: {
      GET: async () => {
        const y = "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=1mo&interval=1d";
        const urls = [
          "https://stooq.com/q/d/l/?s=reliance.in&i=d",
          "https://stooq.pl/q/l/?s=reliance.in&f=sd2t2ohlcv&h&e=csv",
          `https://api.allorigins.win/raw?url=${encodeURIComponent(y)}`,
          `https://api.allorigins.win/get?url=${encodeURIComponent(y)}`,
          `https://corsproxy.io/?url=${encodeURIComponent(y)}`,
          `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(y)}`,
          `https://thingproxy.freeboard.io/fetch/${y}`,
          "https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=RELIANCE.BSE&apikey=demo",
        ];
        const out: Record<string, unknown> = {};
        await Promise.all(
          urls.map(async (u) => {
            try {
              const r = await fetch(u, { headers: { "User-Agent": UA } });
              out[u] = { status: r.status, body: (await r.text()).slice(0, 100) };
            } catch (e) {
              out[u] = { error: (e as Error).message };
            }
          }),
        );
        return Response.json(out);
      },
    },
  },
});
