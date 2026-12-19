import { NextResponse } from "next/server";
import { ACCESS_COOKIE, ACCESS_SECONDS, accessPath, loginContext } from "@/lib/auth-return";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const context = loginContext(searchParams);

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user && data.session) {
      const response = NextResponse.redirect(new URL(accessPath("/onboarding", context), origin));
      if (context.flow) {
        response.cookies.set(ACCESS_COOKIE, `${data.user.id}.${context.flow}`, {
          path: "/onboarding",
          sameSite: "lax",
          secure: origin.startsWith("https:"),
          maxAge: ACCESS_SECONDS,
        });
      }
      return response;
    }
  }

  return NextResponse.redirect(new URL(accessPath("/auth/login", context, { error: "auth" }), origin));
}
