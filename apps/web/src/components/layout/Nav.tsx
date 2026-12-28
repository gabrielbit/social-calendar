import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { AgentChat } from "@/components/agent/AgentChat";
import { Container } from "@/components/layout/Container";
import { NavLinks } from "@/components/layout/NavLinks";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { SignInLink } from "@/components/layout/SignInLink";
import { HeaderSearch } from "@/components/layout/HeaderSearch";
import { profileMediaUrl } from "@/lib/profile-media";

function googleAvatarUrl(user: {
  user_metadata?: Record<string, unknown>;
}): string | null {
  const meta = user.user_metadata ?? {};
  if (typeof meta.avatar_url === "string" && meta.avatar_url) return meta.avatar_url;
  if (typeof meta.picture === "string" && meta.picture) return meta.picture;
  return null;
}

export async function Nav() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const name =
    (typeof user?.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
    (typeof user?.user_metadata?.name === "string" && user.user_metadata.name) ||
    user?.email ||
    "Cuenta";

  let profile = "/";
  let avatarUrl = user ? googleAvatarUrl(user) : null;
  let isAdmin = false;
  let hasAgent = false;
  if (user) {
    const { data } = await supabase
      .from("profiles_public")
      .select("slug, avatar_url")
      .eq("id", user.id)
      .maybeSingle();
    profile = data ? `/a/${data.slug}` : "/onboarding";
    avatarUrl = data ? profileMediaUrl(data.avatar_url) : googleAvatarUrl(user);
    const [{ data: admin }, { data: entitlement }] = await Promise.all([
      supabase.from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle(),
      supabase.from("agent_entitlements").select("enabled").eq("user_id", user.id).maybeSingle(),
    ]);
    isAdmin = Boolean(admin);
    hasAgent = Boolean(entitlement?.enabled);
  }

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-nav border-b border-border bg-canvas/80 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <Container className="flex h-14 items-center justify-between gap-4">
          <Link href="/" className="hidden items-center gap-2.5 sm:flex" aria-label="Agenda">
            <span
              className="flex size-7 items-center justify-center rounded-lg bg-surface text-accent"
              aria-hidden
            >
              <span className="size-2.5 rounded-full bg-accent" />
            </span>
            <span className="text-sm font-medium text-ink">Agenda</span>
          </Link>

          <div className="flex w-full items-center justify-between gap-1 sm:w-auto sm:flex-1 sm:justify-end sm:gap-2">
            <Suspense>
              <NavLinks profile={profile} signedIn={Boolean(user)} />
            </Suspense>
            <HeaderSearch />
            {user ? (
              <div className="flex items-center gap-1">
                <NotificationBell userId={user.id} />
                <AccountMenu name={name} avatarUrl={avatarUrl} profilePath={profile} isAdmin={isAdmin} />
              </div>
            ) : (
              <Suspense>
                <SignInLink />
              </Suspense>
            )}
          </div>
        </Container>
      </header>
      {hasAgent ? <AgentChat /> : null}
    </>
  );
}
