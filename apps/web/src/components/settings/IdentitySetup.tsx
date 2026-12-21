"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  isAutoProfileSlug,
  profileSlugFromHandle,
  SlugSchema,
  suggestedProfileSlug,
} from "@agenda/domain";
import { clientApiPatch } from "@/lib/api-client";
import { track } from "@/lib/analytics";

type IdentitySetupProps = {
  displayName: string;
  slug: string;
  instagramHandle?: string | null;
  onSaved?: (identity: { displayName: string; slug: string }) => void;
  compact?: boolean;
};

export function IdentitySetup({
  displayName,
  slug,
  instagramHandle,
  onSaved,
  compact = false,
}: IdentitySetupProps) {
  const router = useRouter();
  const placeholderName = displayName.startsWith("Persona ");
  const initialSlug = suggestedProfileSlug({
    instagram: instagramHandle,
    displayName: placeholderName ? "" : displayName,
    currentSlug: slug,
  });
  const [name, setName] = useState(placeholderName ? "" : displayName);
  const [instagram, setInstagram] = useState(instagramHandle ?? "");
  const [username, setUsername] = useState(initialSlug);
  const [usernameTouched, setUsernameTouched] = useState(!isAutoProfileSlug(slug) && Boolean(initialSlug));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const preview = useMemo(() => profileSlugFromHandle(username) ?? "", [username]);

  function applyInstagram(value: string) {
    setInstagram(value);
    if (!usernameTouched) {
      setUsername(suggestedProfileSlug({ instagram: value, displayName: name, currentSlug: slug }));
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const nextName = name.trim();
    const nextSlug = profileSlugFromHandle(username);
    if (!nextName) {
      setError("Escribí el nombre que va a ver la gente.");
      return;
    }
    if (!nextSlug || !SlugSchema.safeParse(nextSlug).success) {
      setError("El usuario puede tener letras, números y guiones.");
      return;
    }

    startTransition(async () => {
      try {
        await clientApiPatch("/profiles/me", {
          displayName: nextName,
          slug: nextSlug,
          ...(instagram.trim()
            ? { instagramHandle: instagram.trim(), allowContact: true }
            : {}),
        });
        track(onSaved ? "onboarding" : "perfil", "guardar", "perfil");
        onSaved?.({ displayName: nextName, slug: nextSlug });
        router.refresh();
        if (!onSaved) router.replace(`/a/${nextSlug}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudo guardar el usuario");
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className={compact ? "space-y-4" : "card mt-6 space-y-4 text-left"}>
      {!compact && (
        <div>
          <h2 className="text-lg font-medium text-ink">Elegí tu usuario</h2>
          <p className="mt-1 text-sm text-ink-muted">
            Es la dirección de tu perfil. Si tenés Instagram, lo usamos como sugerencia.
          </p>
        </div>
      )}
      <label className="block text-sm">
        <span className="text-ink-muted">Nombre</span>
        <input
          className="input-field mt-1"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!usernameTouched) {
              setUsername(
                suggestedProfileSlug({
                  instagram,
                  displayName: e.target.value,
                  currentSlug: slug,
                }),
              );
            }
          }}
          autoComplete="name"
        />
      </label>
      <label className="block text-sm">
        <span className="text-ink-muted">Instagram</span>
        <input
          className="input-field mt-1"
          value={instagram}
          onChange={(e) => applyInstagram(e.target.value)}
          placeholder="@usuario"
          autoComplete="off"
        />
      </label>
      <label className="block text-sm">
        <span className="text-ink-muted">Usuario</span>
        <input
          className="input-field mt-1"
          value={username}
          onChange={(e) => {
            setUsernameTouched(true);
            setUsername(e.target.value);
          }}
          placeholder="tu-usuario"
          autoComplete="username"
          spellCheck={false}
        />
        <span className="mt-1 block text-xs text-ink-faint">
          Tu perfil: /a/{preview || "tu-usuario"}
        </span>
      </label>
      {error && (
        <p className="text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Guardando…" : "Guardar usuario"}
      </button>
    </form>
  );
}
