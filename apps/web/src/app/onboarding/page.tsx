"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Container } from "@/components/layout/Container";
import { clientApiPost } from "@/lib/api-client";
import { IdentitySetup } from "@/components/settings/IdentitySetup";
import { isAutoProfileSlug } from "@agenda/domain";
import { accessPath, completedPath, loginContext } from "@/lib/auth-return";
import { cancelLogin, consumeLogin, pendingLogin, returnToPage } from "@/lib/social-login";
import { createClient } from "@/lib/supabase/client";
import { track } from "@/lib/analytics";

type Identity = { id: string; displayName: string; slug: string };
type Follow = { actor: Identity; target: string; name: string; isPrivate: boolean };

function publicDisplayName(user: { user_metadata?: Record<string, unknown> }, fallback: string) {
  const meta = user.user_metadata ?? {};
  const name =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    "";
  return name.slice(0, 120) || fallback;
}

async function ensureProfile(user: { id: string; user_metadata?: Record<string, unknown> }): Promise<Identity> {
  const { data, error } = await createClient()
    .from("profiles_public")
    .select("id, display_name, slug")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (data) return { id: user.id, displayName: data.display_name, slug: data.slug };

  // No hacer públicos el correo ni el ID de autenticación. El nombre visible se puede cambiar.
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const { profile } = await clientApiPost<{ profile: Identity }>("/profiles/onboarding", {
    displayName: publicDisplayName(user, `Persona ${suffix.slice(0, 6)}`),
    slug: `persona-${suffix}`,
    allowContact: false,
  });
  if (profile.id !== user.id) throw new Error("Cambió la cuenta.");
  return profile;
}

export default function OnboardingPage() {
  return (
    <Container className="py-16">
      <div className="mx-auto max-w-md text-center">
        <Suspense fallback={<p role="status">Preparando tu cuenta…</p>}>
          <CompleteAccess />
        </Suspense>
      </div>
    </Container>
  );
}

function CompleteAccess() {
  const router = useRouter();
  const { next, flow } = loginContext(useSearchParams());
  const [follow, setFollow] = useState<Follow | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const resumeAfterIdentity = useRef<Identity | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const scroll = useRef(0);
  const profileReady = useRef(false);

  useEffect(() => {
    let active = true;
    async function resume() {
      const context = { next, flow };
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!active) return;
      if (!user) {
        window.location.replace(accessPath("/auth/login", context));
        return;
      }
      const actor = await ensureProfile(user);
      if (!active) return;
      await clientApiPost("/profiles/me/avatar/google", {}).catch(() => undefined);
      if (!active) return;
      profileReady.current = true;
      if (isAutoProfileSlug(actor.slug) && !resumeAfterIdentity.current) {
        setIdentity(actor);
        return;
      }
      const pending = pendingLogin(context);
      scroll.current = pending?.scroll ?? 0;
      if (pending?.intent === "follow") {
        const { data, error } = await supabase.from("profiles_public")
          .select("display_name, is_private").eq("id", pending.target).maybeSingle();
        if (!active) return;
        if (error || !data || user.id === pending.target) {
          setError("No se puede seguir este perfil. Volvé para ver las opciones disponibles.");
          return;
        }
        setFollow({ actor, target: pending.target, name: data.display_name, isPrivate: data.is_private });
        return;
      }

      let destination = next;
      if (pending) {
        const action = await consumeLogin(context, user.id);
        if (!active) return;
        if (action?.intent === "save") {
          const { error } = await supabase.rpc("set_plan_state", { p_id: action.target, p_action: "save" });
          if (error) {
            setError("No pudimos guardar el plan. Puede haber terminado o ya no estar disponible.");
            return;
          }
          track("acceso", "completar", "guardado", { ocurrencia: action.target });
          destination = completedPath(next, "save", action.target);
        }
      }
      if (active) returnToPage(router, destination, scroll.current);
    }
    void resume().catch(() => {
      if (active) setError(profileReady.current
        ? "No pudimos confirmar la acción. Volvé para comprobar el estado."
        : "No pudimos preparar tu cuenta. Probá de nuevo.");
    });
    return () => { active = false; };
  }, [next, flow, router, attempt]);

  function continueWithIdentity(nextIdentity: Identity) {
    resumeAfterIdentity.current = nextIdentity;
    setIdentity(null);
    setAttempt((value) => value + 1);
  }

  async function confirmFollow() {
    if (!follow || busy) return;
    setBusy(true);
    try {
      const { data: { user } } = await createClient().auth.getUser();
      const action = user?.id === follow.actor.id ? await consumeLogin({ next, flow }, user.id) : null;
      if (action?.intent !== "follow" || action.target !== follow.target) {
        setError("El acceso cambió o venció. Volvé al perfil para confirmar de nuevo.");
        return;
      }
      const result = await clientApiPost<{ status: string }>(`/community/follow/${action.target}`, {});
      if (result.status !== "following" && result.status !== "pending") throw new Error("Sin confirmar");
      track("acceso", "completar", "seguimiento", { valor: result.status });
      const destination = completedPath(next, "follow", action.target, result.status === "pending");
      returnToPage(router, destination, scroll.current);
    } catch {
      setError("No pudimos confirmar el seguimiento. Volvé al perfil para revisar el estado.");
    }
  }

  if (!error && identity) {
    return (
      <div className="text-left">
        <h1 className="page-title text-center">Elegí tu usuario</h1>
        <p className="page-lede text-center">
          Así te van a encontrar. Si tenés Instagram, lo usamos como sugerencia.
        </p>
        <IdentitySetup
          displayName={identity.displayName}
          slug={identity.slug}
          compact
          onSaved={(saved) => continueWithIdentity({ ...identity, ...saved })}
        />
      </div>
    );
  }
  if (!error && !follow) return <p role="status">Preparando tu cuenta…</p>;
  return (
    <>
      {error ? (
        <>
          <p role="alert" className="page-lede">{error}</p>
          {!profileReady.current && (
            <button className="btn-primary mt-5" onClick={() => {
              setError(null);
              setAttempt(attempt + 1);
            }}>Reintentar</button>
          )}
        </>
      ) : follow && (
        <>
          <h1 className="page-title break-words">
            {follow.isPrivate ? "¿Solicitar seguir" : "¿Seguir"} a {follow.name}?
          </h1>
          <p className="page-lede break-words">
            Te verá como <strong>{follow.actor.displayName}</strong> (@{follow.actor.slug}).
            {follow.isPrivate && " Vas a ver sus planes cuando acepte tu solicitud."}
          </p>
          <button className="btn-primary mt-6" disabled={busy} onClick={confirmFollow}>
            {busy ? "Confirmando…" : follow.isPrivate ? "Enviar solicitud" : "Seguir"}
          </button>
        </>
      )}
      <div className="mt-5">
        <button className="text-sm text-ink-muted" disabled={busy && !error} onClick={() => {
          cancelLogin({ next, flow });
          returnToPage(router, next, scroll.current);
        }}>{error ? "Volver" : "Ahora no"}</button>
      </div>
    </>
  );
}
