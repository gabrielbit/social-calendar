"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Mail } from "lucide-react";
import { GoogleIcon } from "@/components/icons/GoogleIcon";
import { Container } from "@/components/layout/Container";
import { authErrorMessage } from "@/lib/auth-errors";
import { accessPath, loginContext } from "@/lib/auth-return";
import { cancelDestination, cancelLogin, finishPasswordLogin, pendingLogin, returnToPage } from "@/lib/social-login";
import { createClient } from "@/lib/supabase/client";
import { track } from "@/lib/analytics";

type Mode = "email" | "password" | "signup";
type Props = { initialMode?: Mode; checkEmail?: boolean };

export function AccessForm(props: Props) {
  return (
    <Container className="flex min-h-[calc(100dvh-10rem)] items-center py-10">
      <div className="mx-auto w-full max-w-md text-center">
        <Suspense fallback={<p role="status">Preparando el acceso…</p>}>
          <AccessOptions {...props} />
        </Suspense>
      </div>
    </Container>
  );
}

function AccessOptions({ initialMode = "email", checkEmail = false }: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const { next, flow } = loginContext(params);
  const context = { next, flow };
  const [pending, setPending] = useState<ReturnType<typeof pendingLogin>>(null);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);
  const signup = checkEmail ? params.get("type") === "signup" : mode === "signup";
  const emailKey = `agenda:login-email:${flow ?? "default"}`;

  useEffect(() => {
    setPending(pendingLogin({ next, flow }));
    if (checkEmail || params.get("error") === "auth") {
      try {
        const address = sessionStorage.getItem(emailKey) ?? "";
        setEmail(address);
        if (checkEmail) setSentTo(address);
      } catch {
        // Se puede pedir un enlace nuevo incluso sin almacenamiento de sesión.
      }
    }
  }, [next, flow, checkEmail, params, emailKey]);

  function switchMode(value: Mode) {
    setMode(value);
    setPassword("");
    setConfirm("");
    setError(null);
  }

  async function enter(method: Mode | "google") {
    if (loading) return;
    if (method === "signup" && !checkEmail && password !== confirm) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setError(null);
    setResent(false);
    setLoading(true);
    const measured: [string, string] = method === "google" ? ["entrar", "google"]
      : method === "signup" ? ["crear", "cuenta"]
      : method === "password" ? ["entrar", "contrasena"]
      : ["entrar", "correo"];
    track("acceso", measured[0], measured[1], { valor: checkEmail ? "reenviar" : signup ? "alta" : "acceso" });
    try {
      const { auth } = createClient();
      const callback = new URL(accessPath("/auth/callback", context), window.location.origin).href;
      const address = email.trim();
      if (method === "google") {
        const { error } = await auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: callback },
        });
        if (error) throw error;
        return;
      }

      const options = { emailRedirectTo: callback };
      if (checkEmail) {
        const { error } = signup
          ? await auth.resend({ type: "signup", email: address, options })
          : await auth.signInWithOtp({ email: address, options });
        if (error) throw error;
        setSentTo(address);
        setResent(true);
        setLoading(false);
        return;
      }

      if (method === "email") {
        const { error } = await auth.signInWithOtp({ email: address, options });
        if (error) throw error;
      } else {
        const { data, error } = method === "signup"
          ? await auth.signUp({ email: address, password, options })
          : await auth.signInWithPassword({ email: address, password });
        if (error) throw error;
        if (data.session) {
          finishPasswordLogin(context, data.session.user.id);
          return;
        }
      }

      try {
        sessionStorage.setItem(emailKey, address);
      } catch {
        // No incluir el correo en la URL.
      }
      router.push(accessPath("/auth/check-email", context, { type: method }));
    } catch (err) {
      setLoading(false);
      setError(err instanceof Error ? authErrorMessage(err.message) : "No pudimos completar el acceso.");
    }
  }

  const title = pending?.intent === "save" ? "Guardá este plan en Mi agenda"
    : pending?.intent === "going" ? "Entrá para marcar que vas"
    : pending?.intent === "repost" ? "Entrá para recomendar este plan"
    : pending?.intent === "follow" ? "Entrá para seguir este perfil"
    : pending?.intent === "venue" ? "Entrá para seguir este lugar"
    : next.startsWith("/invitacion/") ? "Entrá para revisar la invitación"
    : next.startsWith("/events/new") ? "Entrá para publicar un plan"
    : "Entrá o creá tu cuenta";

  return (
    <>
      <h1 className="page-title">{checkEmail ? "Revisá tu correo" : title}</h1>
      {pending?.label && <p className="mt-3 break-words font-medium text-accent">{pending.label}</p>}
      {checkEmail ? (
        <p className="page-lede">
          Te enviamos un enlace{sentTo && <> a <strong className="break-all">{sentTo}</strong></>}.
          Abrilo en este mismo navegador para retomar lo que estabas haciendo.
        </p>
      ) : (
        <>
          <p className="page-lede">
            {pending?.intent === "save" ? "Solo vos vas a verlo en tu agenda."
              : pending?.intent === "going" ? "«Voy» es privado. Después de entrar vas a confirmarlo."
              : pending?.intent === "repost" ? "Antes de recomendarlo vas a ver con qué nombre lo hacés."
              : pending?.intent === "follow" ? "Antes de seguir o enviar la solicitud vas a ver con qué nombre lo hacés."
              : pending?.intent === "venue" ? "Antes de seguir el lugar vas a confirmarlo."
              : "Podés usar la misma opción aunque sea tu primera vez."}
          </p>
          {params.get("error") === "auth" && (
            <p className="card mt-5 text-sm" role="alert">
              No pudimos completar el acceso. Si abriste el enlace en otro navegador,
              volvé al que usaste para pedirlo y abrí ahí el último correo.
              También podés pedir un nuevo enlace acá.
            </p>
          )}
          <button type="button" disabled={loading} onClick={() => enter("google")} className="btn-primary mt-6 w-full">
            <GoogleIcon className="size-4" /> Continuar con Google
          </button>
          <p className="mt-2 text-xs text-ink-muted">Entrar con Google no conecta Calendar.</p>
        </>
      )}
      <form
        className="mt-6 space-y-4 text-left"
        onSubmit={(e) => {
          e.preventDefault();
          void enter(mode);
        }}
      >
        <fieldset className="space-y-4" disabled={loading}>
          {(!checkEmail || !sentTo) && (
            <label className="block text-sm">
              Correo electrónico
              <input type="email" autoComplete="email" required value={email}
                onChange={(e) => setEmail(e.target.value)} className="input-field mt-1.5" />
            </label>
          )}
          {!checkEmail && mode !== "email" && (
            <label className="block text-sm">
              {signup ? "Contraseña (8 caracteres como mínimo)" : "Contraseña"}
              <input type="password" autoComplete={signup ? "new-password" : "current-password"}
                required minLength={signup ? 8 : undefined} value={password}
                onChange={(e) => setPassword(e.target.value)} className="input-field mt-1.5" />
            </label>
          )}
          {!checkEmail && signup && (
            <label className="block text-sm">
              Repetir contraseña
              <input type="password" autoComplete="new-password" required minLength={8} value={confirm}
                onChange={(e) => setConfirm(e.target.value)} className="input-field mt-1.5" />
            </label>
          )}
          <button type="submit" className="btn-secondary w-full">
            {mode === "email" && <Mail className="size-4" aria-hidden />}
            {loading ? "Un momento…" : checkEmail ? "Reenviar enlace"
              : signup ? "Crear cuenta" : mode === "email" ? "Enviame un enlace" : "Entrar con contraseña"}
          </button>
        </fieldset>
      </form>
      {error && <p className="mt-4 text-sm text-red-400" role="alert">{error}</p>}
      {resent && <p className="mt-4 text-sm" role="status">Te enviamos otro enlace. Usá el más reciente.</p>}
      <div className="mt-5 flex flex-col items-center gap-4 text-sm text-ink-muted">
        {checkEmail ? (
          <>
            {process.env.NODE_ENV !== "production" && (
              <a href="http://127.0.0.1:54324" target="_blank" rel="noopener noreferrer">Abrir Mailpit</a>
            )}
            <button type="button" onClick={() => router.replace(accessPath("/auth/login", context))}>
              Usar otra opción de acceso
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={loading} onClick={() => switchMode(mode === "email" ? "password" : "email")}>
              {mode === "email" ? "Usar contraseña" : "Recibir un enlace por correo"}
            </button>
            <button type="button" disabled={loading} onClick={() => switchMode(signup ? "password" : "signup")}>
              {signup ? "Ya tengo contraseña" : "Crear cuenta con contraseña"}
            </button>
          </>
        )}
        <button type="button" onClick={() => {
          track("acceso", "cancelar", "acceso");
          cancelLogin(context);
          returnToPage(router, cancelDestination(next), pending?.scroll);
        }}>
          ← Volver sin entrar
        </button>
      </div>
    </>
  );
}
