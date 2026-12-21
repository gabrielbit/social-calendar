"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Pencil, X } from "lucide-react";
import { clientApiPatch } from "@/lib/api-client";
import { uploadVenueImage } from "@/lib/media";
import { profileMediaUrl } from "@/lib/profile-media";

type VenueEditDialogProps = {
  venue: {
    slug: string;
    name: string;
    address: string | null;
    bio: string | null;
    website_url: string | null;
    avatar_url: string | null;
  };
};

export function VenueEditDialog({ venue }: VenueEditDialogProps) {
  const router = useRouter();
  const fileId = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(venue.name);
  const [address, setAddress] = useState(venue.address ?? "");
  const [bio, setBio] = useState(venue.bio ?? "");
  const [websiteUrl, setWebsiteUrl] = useState(venue.website_url ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(venue.avatar_url);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Escribí el nombre del lugar.");
      return;
    }
    const web = websiteUrl.trim();
    if (web && !/^https?:\/\//i.test(web)) {
      setError("El enlace debe comenzar con https:// o http://.");
      return;
    }
    setSaving(true);
    try {
      await clientApiPatch(`/venues/${venue.slug}`, {
        name: trimmedName,
        address: address.trim() || null,
        bio: bio.trim() || null,
        websiteUrl: web || null,
        avatarUrl,
      });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el lugar");
    } finally {
      setSaving(false);
    }
  }

  const preview = profileMediaUrl(avatarUrl);

  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        <Pencil className="size-3.5" aria-hidden />
        Editar lugar
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-overlay flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Editar lugar"
        >
          <form
            onSubmit={(e) => void onSubmit(e)}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-medium text-ink">Editar lugar</h2>
              <button
                type="button"
                className="rounded-lg p-1 text-ink-muted hover:text-ink"
                onClick={() => setOpen(false)}
                aria-label="Cerrar"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex items-center gap-4">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="" className="size-16 rounded-2xl object-cover" />
              ) : (
                <div className="flex size-16 items-center justify-center rounded-2xl bg-accent-soft text-lg font-medium text-accent">
                  {name.charAt(0).toUpperCase() || "?"}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={fileId} className="btn-secondary cursor-pointer text-xs">
                  <ImagePlus className="size-3.5" aria-hidden />
                  {avatarUrl ? "Cambiar foto" : "Subir foto"}
                </label>
                <input
                  id={fileId}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = "";
                    if (!file) return;
                    setError(null);
                    setUploading(true);
                    void uploadVenueImage(file)
                      .then(setAvatarUrl)
                      .catch((err) =>
                        setError(err instanceof Error ? err.message : "No se pudo subir la foto"),
                      )
                      .finally(() => setUploading(false));
                  }}
                />
                {avatarUrl ? (
                  <button
                    type="button"
                    className="text-xs text-ink-muted hover:text-ink"
                    onClick={() => setAvatarUrl(null)}
                  >
                    Quitar
                  </button>
                ) : null}
                {uploading ? <span className="text-xs text-ink-faint">Subiendo…</span> : null}
              </div>
            </div>

            <label className="block text-sm text-ink-muted">
              Nombre
              <input
                type="text"
                required
                maxLength={120}
                className="input-field mt-1"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>

            <label className="block text-sm text-ink-muted">
              Dirección
              <input
                type="text"
                maxLength={300}
                className="input-field mt-1"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </label>

            <label className="block text-sm text-ink-muted">
              Sitio web o Instagram
              <input
                type="url"
                maxLength={500}
                className="input-field mt-1"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://…"
              />
            </label>

            <label className="block text-sm text-ink-muted">
              Descripción
              <textarea
                rows={3}
                maxLength={2000}
                className="input-field mt-1"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Qué tipo de eventos pasan acá…"
              />
            </label>

            {error ? <p className="text-sm text-red-400">{error}</p> : null}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={saving || uploading}>
                {saving ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
