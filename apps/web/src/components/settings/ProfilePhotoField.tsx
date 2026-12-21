"use client";

import { useEffect, useId, useState } from "react";
import { ImagePlus } from "lucide-react";
import { clientApiPatch, clientApiPost } from "@/lib/api-client";
import { imageFromClipboard, uploadProfileImage } from "@/lib/media";
import { profileMediaUrl } from "@/lib/profile-media";

type ProfilePhotoFieldProps = {
  avatarUrl: string | null;
  displayName: string;
  onChange: (avatarUrl: string | null) => void;
};

export function ProfilePhotoField({ avatarUrl, displayName, onChange }: ProfilePhotoFieldProps) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleAvailable, setGoogleAvailable] = useState(false);

  async function save(next: string | null) {
    await clientApiPatch("/profiles/me", { avatarUrl: next });
    onChange(next);
  }

  async function addFile(file: File | null) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const uploaded = await uploadProfileImage(file);
      await save(uploaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo subir la foto");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      const file = imageFromClipboard(event);
      if (!file) return;
      event.preventDefault();
      void addFile(file);
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  async function importGooglePhoto() {
    setError(null);
    setBusy(true);
    try {
      const { profile } = await clientApiPost<{ profile: { avatarUrl: string | null } }>(
        "/profiles/me/avatar/google",
        {},
      );
      if (profile.avatarUrl) onChange(profile.avatarUrl);
      else setError("No encontramos una foto en tu cuenta de Google.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo traer la foto de Google");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void import("@/lib/supabase/client").then(({ createClient }) =>
      createClient().auth.getUser().then(({ data }) => {
        const meta = data.user?.user_metadata ?? {};
        setGoogleAvailable(
          typeof meta.picture === "string" || typeof meta.avatar_url === "string",
        );
      }),
    );
  }, []);

  const preview = profileMediaUrl(avatarUrl);

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm text-ink-muted">Foto</p>
        <p className="text-xs text-ink-faint">Pegá con ⌘V o elegí un archivo</p>
      </div>
      <div className="flex items-center gap-4">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="size-20 rounded-2xl object-cover" />
        ) : (
          <div className="flex size-20 items-center justify-center rounded-2xl bg-surface text-xl text-accent">
            {displayName.charAt(0) || "?"}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <label htmlFor={inputId} className="btn-secondary cursor-pointer">
            <ImagePlus className="size-4" aria-hidden />
            {avatarUrl ? "Cambiar foto" : "Subir foto"}
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              event.target.value = "";
              void addFile(file);
            }}
          />
          {!avatarUrl && googleAvailable ? (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void importGooglePhoto()}>
              Usar foto de Google
            </button>
          ) : null}
          {avatarUrl ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError(null);
                void save(null)
                  .catch((err) => setError(err instanceof Error ? err.message : "No se pudo quitar la foto"))
                  .finally(() => setBusy(false));
              }}
            >
              Quitar
            </button>
          ) : null}
        </div>
      </div>
      {busy ? <p className="text-xs text-ink-faint">Subiendo…</p> : null}
      {error ? <p className="text-sm text-red-400">{error}</p> : null}
    </div>
  );
}
