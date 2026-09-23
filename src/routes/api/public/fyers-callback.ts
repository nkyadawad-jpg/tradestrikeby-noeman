import { createFileRoute } from "@tanstack/react-router";
import { FYERS_API, STATE_COOKIE, TOKEN_COOKIE, appIdHash, fyersCreds, secondsUntilTokenExpiry } from "@/lib/fyers.server";

function readCookie(req: Request, name: string) {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

const back = (msg: string) =>
  new Response(null, { status: 302, headers: { Location: `/?tab=obo&fyers=${encodeURIComponent(msg)}` } });

export const Route = createFileRoute("/api/public/fyers-callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const code = url.searchParams.get("auth_code");
        const state = url.searchParams.get("state");
        if (!code || !/^[\w.\-]+$/.test(code)) return back("login_failed");
        const expected = readCookie(request, STATE_COOKIE);
        if (!expected || expected !== state) return back("state_mismatch");

        const { appId, secret } = fyersCreds();
        const res = await fetch(`${FYERS_API}/api/v3/validate-authcode`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ grant_type: "authorization_code", appIdHash: appIdHash(appId, secret), code }),
        });
        const j: any = await res.json().catch(() => ({}));
        if (!res.ok || j.s !== "ok" || !j.access_token) {
          console.error("Fyers token exchange failed", res.status, JSON.stringify(j).slice(0, 300));
          return back("token_failed");
        }
        const headers = new Headers({ Location: "/?tab=obo&fyers=connected" });
        headers.append("Set-Cookie", `${TOKEN_COOKIE}=${encodeURIComponent(j.access_token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${secondsUntilTokenExpiry()}`);
        headers.append("Set-Cookie", `${STATE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
