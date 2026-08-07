import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/dbg")({
  server: {
    handlers: {
      GET: async () => {
        const r = await fetch("https://httpbin.org/headers", {
          headers: { "User-Agent": "Mozilla/5.0 Chrome/122.0", Accept: "application/json" },
        });
        return new Response(await r.text(), { headers: { "content-type": "application/json" } });
      },
    },
  },
});
