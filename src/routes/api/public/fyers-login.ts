import { createFileRoute } from "@tanstack/react-router";
import { FYERS_API, FYERS_REDIRECT, STATE_COOKIE, fyersCreds } from "@/lib/fyers.server";

export const Route = createFileRoute("/api/public/fyers-login")({
  server: {
    handlers: {
      GET: async () => {
        const { appId } = fyersCreds();
        const state = crypto.randomUUID();
        const q = new URLSearchParams({ client_id: appId, redirect_uri: FYERS_REDIRECT, response_type: "code", state });
        const headers = new Headers({ Location: `${FYERS_API}/api/v3/generate-authcode?${q}` });
        headers.append("Set-Cookie", `${STATE_COOKIE}=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
