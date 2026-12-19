import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { apiUrl } from "@/lib/api-url";

type Provider = "google" | "microsoft";

async function call(path: string, data: unknown) {
  const client = await createClient();
  const { data: { session } } = await client.auth.getSession();
  if (!session || process.env.NEXT_PUBLIC_CALENDAR_SYNC_ENABLED !== "true") return null;
  // La API verifica el JWT con getUser antes de consultar o intercambiar nada.
  const res = await fetch(apiUrl(`/calendar/${path}`), {
    method: "POST", cache: "no-store", redirect: "error",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) return null;
  return res.json();
}

export function start(provider: Provider) {
  return async (req: NextRequest) => {
    if (req.headers.get("x-calendar") !== "connect" ||
        (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin")) {
      return new NextResponse(null, { status: 403 });
    }
    const result = await call(`${provider}/connect`, await req.json());
    const state = result?.url && new URL(result.url).searchParams.get("state");
    if (!state) return new NextResponse(null, { status: 400 });
    const res = NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    res.cookies.set(`calendar-${provider}`, state, {
      httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax",
      path: `/auth/${provider}-calendar/callback`, maxAge: 600,
    });
    return res;
  };
}

export function finish(provider: Provider) {
  return async (req: NextRequest) => {
    const { searchParams, origin } = req.nextUrl;
    const state = searchParams.get("state");
    const key = `calendar-${provider}`;
    const valid = state && req.cookies.get(key)?.value === state;
    const code = searchParams.has("error") ? undefined : searchParams.get("code") ?? undefined;
    const result = valid && await call(`${provider}/callback`, { code, state }).catch(() => null);
    const destination = /^\/e\/[a-f0-9-]{36}$/i.test(result?.destination) ? result.destination : "/settings";
    const url = new URL(destination, origin);
    url.searchParams.set("calendar", result?.result ?? "error");
    const res = NextResponse.redirect(url, { headers: {
      "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
    } });
    if (valid) res.cookies.set(key, "", { path: `/auth/${provider}-calendar/callback`, maxAge: 0 });
    return res;
  };
}
