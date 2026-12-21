"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { clientApiDelete, clientApiPost } from "@/lib/api-client";
import { socialLoginUrl } from "@/lib/social-login";
import { track, type AnalyticsOrigin } from "@/lib/analytics";

type FollowButtonProps = {
  profileId: string;
  agendaSlug: string;
  initialFollowing: boolean;
  loggedIn: boolean;
  isPrivate?: boolean;
  initialPending?: boolean;
  displayName?: string;
  origen?: AnalyticsOrigin;
};

type Status = "none" | "pending" | "following";

export function FollowButton({
  profileId,
  agendaSlug,
  initialFollowing,
  loggedIn,
  isPrivate = false,
  initialPending = false,
  displayName = agendaSlug,
  origen = "perfil",
}: FollowButtonProps) {
  const router = useRouter();
  const initialStatus = initialFollowing ? "following" : initialPending ? "pending" : "none";
  const [status, setStatus] = useState<Status>(initialStatus);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useEffect(() => setStatus(initialStatus), [profileId, initialStatus, loggedIn]);

  function toggle() {
    if (!loggedIn) {
      track(origen, "pedir", "acceso", { valor: "seguir" });
      router.push(socialLoginUrl("follow", profileId, displayName));
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const path = `/community/follow/${profileId}`;
        const following = status === "none";
        const result = following
          ? await clientApiPost<{ status: Status }>(path, {})
          : await clientApiDelete<{ status: Status }>(path);
        track(origen, following ? "seguir" : "dejar", "perfil", { valor: result.status });
        setStatus(result.status);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo actualizar");
      }
    });
  }

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        className={status === "none" ? "btn-accent" : "btn-secondary"}
        aria-pressed={status === "following"}
        aria-label={status === "pending" ? `Cancelar solicitud a ${displayName}`
          : status === "following" ? `Dejar de seguir a ${displayName}`
          : `${isPrivate ? "Solicitar seguir" : "Seguir"} a ${displayName}`}
      >
        {status === "pending" ? "Cancelar solicitud" : status === "following" ? "Siguiendo"
          : isPrivate ? "Solicitar seguir" : "Seguir"}
      </button>
      {status === "pending" ? (
        <p role="status" className="mt-2 text-sm text-ink-muted">Solicitud enviada</p>
      ) : null}
      {error ? (
        <p className="mt-2 text-sm text-red-400" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}