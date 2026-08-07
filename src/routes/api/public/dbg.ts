import { createFileRoute } from "@tanstack/react-router";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

export const Route = createFileRoute("/api/public/dbg")({
  server: {
    handlers: {
      GET: async () => {
        const y = "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=1mo&interval=1d";
        const urls = [
          `https://r.jina.ai/${y}`,
          "https://api.twelvedata.com/time_series?symbol=RELIANCE&exchange=NSE&interval=1day&outputsize=5&apikey=demo",
          "https://finnhub.io/api/v1/quote?symbol=AAPL&token=demo",
          "https://priceapi.moneycontrol.com/pricefeed/nse/equitycash/RI",
          "https://api.allorigins.win/raw?url=" + encodeURIComponent(y),
          "https://proxy.corsfix.com/?" + y,
          "https://api.cors.lol/?url=" + encodeURIComponent(y),
        ];
        const out: Record<string, unknown> = {};
        await Promise.all(
          urls.map(async (u) => {
            try {
              const r = await fetch(u, { headers: { "User-Agent": UA } });
              out[u] = { status: r.status, body: (await r.text()).slice(0, 120) };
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
