import { useRouter } from "expo-router";
import { useState } from "react";
import { api } from "@/lib/api";
import { saveIntent } from "@/lib/intent";
import { useSession } from "@/state/session";
import { Button, Muted } from "./ui";

export function FollowButton({
  profileId,
  displayName,
  isPrivate,
  following,
  pending,
}: {
  profileId: string;
  displayName: string;
  isPrivate?: boolean;
  following: boolean;
  pending: boolean;
}) {
  const router = useRouter();
  const { audience, demo, refresh } = useSession();
  const [status, setStatus] = useState<"none" | "pending" | "following">(following ? "following" : pending ? "pending" : "none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    if (!audience.id) {
      await saveIntent({ intent: "follow", target: profileId, next: "/", label: displayName });
      router.push("/login");
      return;
    }
    if (demo) {
      setError("La vista de ejemplo no guarda cambios.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const path = `/community/follow/${profileId}`;
      const result = status === "none" ? await api.post<{ status: typeof status }>(path, {}) : await api.delete<{ status: typeof status }>(path);
      setStatus(result.status);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo actualizar");
    } finally {
      setBusy(false);
    }
  }

  const label =
    status === "pending" ? "Cancelar solicitud" : status === "following" ? "Siguiendo" : isPrivate ? "Solicitar seguir" : "Seguir";

  return (
    <>
      <Button compact label={label} kind={status === "none" ? "accent" : "secondary"} disabled={busy} onPress={() => void toggle()} />
      {error ? <Muted>{error}</Muted> : null}
    </>
  );
}
