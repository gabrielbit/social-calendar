"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clientApiDelete, clientApiGet, clientApiPatch, clientApiPost } from "@/lib/api-client";

type Person = {
  followerId: string;
  profile: { displayName: string; slug: string };
};
type Audience = { requests: Person[]; followers: Person[] };

export function ProfilePrivacy({ profileId, isPrivate, requestCount }: {
  profileId: string;
  isPrivate: boolean;
  requestCount: number;
}) {
  const router = useRouter();
  const [audience, setAudience] = useState<Audience>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, startTransition] = useTransition();

  async function load() {
    const [requests, followers] = await Promise.all([
      clientApiGet<Pick<Audience, "requests">>("/community/requests"),
      clientApiGet<Pick<Audience, "followers">>(`/community/followers/${profileId}`),
    ]);
    setAudience({ ...requests, ...followers });
  }

  function run(task: () => Promise<void>) {
    setError("");
    setMessage("");
    startTransition(async () => {
      try {
        await task();
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudo actualizar. Probá de nuevo.");
      }
    });
  }

  function changePrivacy() {
    run(async () => {
      await clientApiPatch("/profiles/me", { isPrivate: !isPrivate });
      setMessage(isPrivate ? "Tu perfil ahora es público." : "Tu perfil ahora es privado.");
      router.refresh();
    });
  }

  function decide(person: Person, action: "accept" | "reject" | "remove") {
    if (action === "remove" && !window.confirm(`¿Retirar a ${person.profile.displayName} de tus seguidores?`)) return;
    run(async () => {
      if (action === "remove") await clientApiDelete(`/community/followers/${person.followerId}`);
      else await clientApiPost(`/community/requests/${person.followerId}`, { action });
      setMessage({ accept: "Solicitud aceptada.", reject: "Solicitud rechazada.", remove: "Seguidor retirado." }[action]);
      router.refresh();
      await load();
    });
  }

  return (
    <details className="mt-5 rounded-2xl border border-border p-4 text-sm"
      onToggle={(e) => { if (e.currentTarget.open) run(load); }}>
      <summary className="cursor-pointer font-medium">
        Privacidad y seguidores{requestCount > 0 ? ` · ${requestCount} ${requestCount === 1 ? "solicitud" : "solicitudes"}` : ""}
      </summary>
      <div className="mt-4 space-y-4" aria-busy={busy}>
        <p className="max-w-prose text-ink-muted">
          {isPrivate
            ? "Si hacés público tu perfil, cualquiera podrá ver tus publicaciones, reposts, frases y datos de contacto habilitados. Las solicitudes pendientes no se aceptarán solas."
            : "Si hacés privado tu perfil, solo tus seguidores actuales y quienes aceptes verán tus publicaciones, reposts, frases y contacto. Tu nombre, usuario y foto seguirán visibles."}
        </p>
        <button type="button" className="btn-secondary" onClick={changePrivacy} disabled={busy}>
          Hacer {isPrivate ? "público" : "privado"} mi perfil
        </button>
        {message ? <p role="status">{message}</p> : null}
        {error ? <p role="alert">{error} <button type="button" disabled={busy} className="underline" onClick={() => run(load)}>Actualizar lista</button></p> : null}
        {audience ? (["requests", "followers"] as const).map((group) => (
          <section key={group} className="border-t border-border pt-4">
            <h2 className="font-medium">{group === "requests" ? "Solicitudes" : "Seguidores"} · {audience[group].length}</h2>
            <ul>
              {audience[group].map((person) => (
                <li key={person.followerId} className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/a/${person.profile.slug}`} className="break-words">
                    {person.profile.displayName} <span className="text-ink-muted">@{person.profile.slug}</span>
                  </Link>
                  <div className="flex gap-2">
                    {group === "requests" ? (
                      <>
                        <button className="btn-accent" disabled={busy} onClick={() => decide(person, "accept")}>Aceptar</button>
                        <button className="btn-secondary" disabled={busy} onClick={() => decide(person, "reject")}>Rechazar</button>
                      </>
                    ) : (
                      <button className="btn-secondary" disabled={busy} onClick={() => decide(person, "remove")}>Retirar</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )) : busy ? <p>Cargando solicitudes y seguidores…</p> : null}
      </div>
    </details>
  );
}
