"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Building2, ImagePlus, MapPin, Plus, X } from "lucide-react";
import {
  fetchGooglePlaceSuggestions,
  type GooglePlaceSuggestion,
} from "@/lib/google-maps";
import { uploadVenueImage } from "@/lib/media";
import { profileMediaUrl } from "@/lib/profile-media";
import { cn } from "@/lib/utils";
import {
  searchAppVenues,
  venueDisplayName,
  venueSubtitle,
  type VenueSummary,
} from "@/lib/venues";

export type VenuePickerValue =
  | { mode: "venue"; venue: VenueSummary }
  | { mode: "address"; label: string }
  | {
      mode: "create";
      name: string;
      address: string;
      googlePlaceId: string | null;
      avatarUrl: string | null;
      websiteUrl: string;
    };

type VenuePickerFieldProps = {
  id?: string;
  value: VenuePickerValue;
  onChange: (next: VenuePickerValue) => void;
  placeholder?: string;
};

type GooglePickPrompt = {
  suggestion: GooglePlaceSuggestion;
  duplicate: VenueSummary | null;
};

function VenueAvatar({ name, avatarUrl, size = "sm" }: { name: string; avatarUrl: string | null; size?: "sm" | "md" }) {
  const src = profileMediaUrl(avatarUrl);
  const dim = size === "md" ? "size-12 text-base" : "size-8 text-xs";
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" className={cn("shrink-0 rounded-lg object-cover", dim)} />
    );
  }
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg bg-accent-soft font-medium text-accent",
        dim,
      )}
    >
      {name.charAt(0).toUpperCase() || "?"}
    </div>
  );
}

export function VenuePickerField({
  id,
  value,
  onChange,
  placeholder = "Bebop Club, Konex o una dirección",
}: VenuePickerFieldProps) {
  const listId = useId();
  const fileId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);
  const timerRef = useRef<number>(0);

  const [appResults, setAppResults] = useState<VenueSummary[]>([]);
  const [googleResults, setGoogleResults] = useState<GooglePlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [googlePrompt, setGooglePrompt] = useState<GooglePickPrompt | null>(null);
  const [createDuplicate, setCreateDuplicate] = useState<VenueSummary | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.clearTimeout(timerRef.current);
    };
  }, []);

  function scheduleSearch(query: string) {
    window.clearTimeout(timerRef.current);
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      requestRef.current += 1;
      setAppResults([]);
      setGoogleResults([]);
      setOpen(false);
      return;
    }

    timerRef.current = window.setTimeout(() => {
      const requestId = ++requestRef.current;
      void Promise.all([
        searchAppVenues({ q: trimmed, limit: 6 }).catch(() => [] as VenueSummary[]),
        fetchGooglePlaceSuggestions(trimmed).catch(() => [] as GooglePlaceSuggestion[]),
      ]).then(([venues, places]) => {
        if (requestId !== requestRef.current) return;
        const onlyPlaces = venues.filter((v) => v.kind === "place");
        setAppResults(onlyPlaces);
        setGoogleResults(places);
        setOpen(onlyPlaces.length > 0 || places.length > 0 || trimmed.length >= 2);
      });
    }, 250);
  }

  async function pickGoogleSuggestion(suggestion: GooglePlaceSuggestion) {
    onChange({ mode: "address", label: suggestion.label });
    setOpen(false);
    setGooglePrompt({ suggestion, duplicate: null });
    try {
      const matches = await searchAppVenues({ googlePlaceId: suggestion.placeId, limit: 1 });
      const exact = matches.find((v) => v.kind === "place") ?? null;
      if (exact) {
        setGooglePrompt({ suggestion, duplicate: exact });
        return;
      }
      const nameGuess = venueDisplayName(suggestion.label);
      if (nameGuess.length >= 2) {
        const byName = await searchAppVenues({ q: nameGuess, limit: 3 });
        const similar = byName.find(
          (v) =>
            v.kind === "place" &&
            v.name.toLocaleLowerCase("es") === nameGuess.toLocaleLowerCase("es"),
        );
        if (similar) setGooglePrompt({ suggestion, duplicate: similar });
      }
    } catch {
      // Si falla la verificación de duplicados, igual dejamos elegir crear o usar dirección.
    }
  }

  function startCreatePlace(opts: { name: string; address: string; googlePlaceId: string | null }) {
    setOpen(false);
    setGooglePrompt(null);
    setCreateDuplicate(null);
    setPhotoError(null);
    onChange({
      mode: "create",
      name: opts.name,
      address: opts.address,
      googlePlaceId: opts.googlePlaceId,
      avatarUrl: null,
      websiteUrl: "",
    });
    if (opts.name.trim().length >= 2) {
      void searchAppVenues({
        q: opts.name.trim(),
        googlePlaceId: opts.googlePlaceId ?? undefined,
        limit: 3,
      })
        .then((matches) => {
          const found = matches.find((v) => v.kind === "place") ?? null;
          setCreateDuplicate(found);
        })
        .catch(() => {});
    }
  }

  if (value.mode === "venue") {
    const sub = venueSubtitle(value.venue);
    return (
      <div className="mt-1 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <VenueAvatar name={value.venue.name} avatarUrl={value.venue.avatarUrl} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-medium text-ink">{value.venue.name}</p>
              {value.venue.kind === "place" ? (
                <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
                  Lugar
                </span>
              ) : null}
            </div>
            {sub ? <p className="truncate text-xs text-ink-muted">{sub}</p> : null}
          </div>
        </div>
        <button
          type="button"
          className="btn-secondary shrink-0 px-2.5 py-1 text-xs"
          onClick={() => {
            setGooglePrompt(null);
            onChange({ mode: "address", label: value.venue.address ?? value.venue.name });
          }}
        >
          Cambiar
        </button>
      </div>
    );
  }

  if (value.mode === "create") {
    return (
      <div className="mt-1 space-y-3 rounded-xl border border-border bg-surface p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <Building2 className="size-4 text-accent" aria-hidden />
            Crear lugar nuevo
          </div>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink"
            onClick={() => {
              setCreateDuplicate(null);
              onChange({ mode: "address", label: value.address || value.name });
            }}
          >
            <X className="size-3.5" aria-hidden />
            Usar solo dirección
          </button>
        </div>

        {createDuplicate ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent-soft/40 px-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <VenueAvatar name={createDuplicate.name} avatarUrl={createDuplicate.avatarUrl} />
              <div className="min-w-0">
                <p className="text-ink">
                  ¿Es este <strong className="font-medium">{createDuplicate.name}</strong>?
                </p>
                {venueSubtitle(createDuplicate) ? (
                  <p className="truncate text-ink-muted">{venueSubtitle(createDuplicate)}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              className="btn-secondary px-2.5 py-1 text-xs"
              onClick={() => {
                setCreateDuplicate(null);
                onChange({ mode: "venue", venue: createDuplicate });
              }}
            >
              Usar este lugar
            </button>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-ink-muted">
            Nombre del lugar
            <input
              type="text"
              required
              maxLength={120}
              className="input-field mt-1"
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              placeholder="Ej. Bebop Club"
            />
          </label>
          <label className="block text-xs text-ink-muted">
            Dirección
            <input
              type="text"
              maxLength={300}
              className="input-field mt-1"
              value={value.address}
              onChange={(e) => onChange({ ...value, address: e.target.value })}
              placeholder="Calle, altura, barrio"
            />
          </label>
        </div>

        <label className="block text-xs text-ink-muted">
          Sitio web o Instagram (opcional)
          <input
            type="url"
            maxLength={500}
            className="input-field mt-1"
            value={value.websiteUrl}
            onChange={(e) => onChange({ ...value, websiteUrl: e.target.value })}
            placeholder="https://…"
          />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <VenueAvatar name={value.name || "?"} avatarUrl={value.avatarUrl} size="md" />
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={fileId} className="btn-secondary cursor-pointer px-2.5 py-1.5 text-xs">
              <ImagePlus className="size-3.5" aria-hidden />
              {value.avatarUrl ? "Cambiar foto" : "Foto del lugar (opcional)"}
            </label>
            <input
              id={fileId}
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={uploadingPhoto}
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                event.target.value = "";
                if (!file) return;
                setPhotoError(null);
                setUploadingPhoto(true);
                void uploadVenueImage(file)
                  .then((url) => onChange({ ...value, avatarUrl: url }))
                  .catch((err) =>
                    setPhotoError(err instanceof Error ? err.message : "No se pudo subir la foto"),
                  )
                  .finally(() => setUploadingPhoto(false));
              }}
            />
            {value.avatarUrl ? (
              <button
                type="button"
                className="text-xs text-ink-muted hover:text-ink"
                onClick={() => onChange({ ...value, avatarUrl: null })}
              >
                Quitar
              </button>
            ) : null}
          </div>
          {uploadingPhoto ? <span className="text-xs text-ink-faint">Subiendo…</span> : null}
        </div>
        {photoError ? <p className="text-xs text-red-400">{photoError}</p> : null}

        <p className="text-xs text-ink-faint">
          Al guardar el plan se crea el perfil del lugar. Después podés sumarle portada, redes y contacto.
        </p>
      </div>
    );
  }

  const trimmed = value.label.trim();

  return (
    <div ref={rootRef} className="relative mt-1">
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 z-10 flex items-center text-ink-faint">
          <MapPin className="size-4" aria-hidden />
        </span>
        <input
          id={id}
          name="locationLabel"
          type="text"
          className="input-field pl-9"
          value={value.label}
          autoComplete="off"
          spellCheck={false}
          maxLength={300}
          placeholder={placeholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          onChange={(event) => {
            const next = event.target.value;
            setGooglePrompt(null);
            onChange({ mode: "address", label: next });
            scheduleSearch(next);
          }}
          onFocus={() => {
            if (appResults.length > 0 || googleResults.length > 0) setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        />
      </div>

      {open ? (
        <div
          id={listId}
          role="listbox"
          className="absolute z-overlay mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-lg"
        >
          {appResults.length > 0 ? (
            <div className="mb-1">
              <p className="px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                Lugares en la app
              </p>
              {appResults.map((venue) => {
                const sub = venueSubtitle(venue);
                return (
                  <button
                    key={venue.id}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink hover:bg-accent-soft"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setOpen(false);
                      setGooglePrompt(null);
                      onChange({ mode: "venue", venue });
                    }}
                  >
                    <VenueAvatar name={venue.name} avatarUrl={venue.avatarUrl} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{venue.name}</p>
                      {sub ? <p className="truncate text-xs text-ink-muted">{sub}</p> : null}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}

          {googleResults.length > 0 ? (
            <div className="mb-1">
              <p className="px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                Direcciones
              </p>
              {googleResults.map((suggestion) => (
                <button
                  key={suggestion.placeId}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-ink hover:bg-accent-soft"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void pickGoogleSuggestion(suggestion)}
                >
                  <MapPin className="size-3.5 shrink-0 text-ink-faint" aria-hidden />
                  <span className="truncate">{suggestion.label}</span>
                </button>
              ))}
            </div>
          ) : null}

          {trimmed.length >= 2 ? (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-lg border-t border-border/60 px-2.5 py-2 text-left text-sm font-medium text-accent hover:bg-accent-soft"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                startCreatePlace({
                  name: venueDisplayName(trimmed),
                  address: trimmed,
                  googlePlaceId: null,
                })
              }
            >
              <Plus className="size-4 shrink-0" aria-hidden />
              <span className="truncate">Crear «{venueDisplayName(trimmed)}» como lugar</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {googlePrompt ? (
        <div className="mt-2 rounded-xl border border-border bg-surface px-3 py-2.5 text-xs">
          {googlePrompt.duplicate ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <VenueAvatar
                  name={googlePrompt.duplicate.name}
                  avatarUrl={googlePrompt.duplicate.avatarUrl}
                />
                <div className="min-w-0">
                  <p className="text-ink">
                    Ya existe <strong className="font-medium">{googlePrompt.duplicate.name}</strong> en la app.
                  </p>
                  {venueSubtitle(googlePrompt.duplicate) ? (
                    <p className="truncate text-ink-muted">{venueSubtitle(googlePrompt.duplicate)}</p>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-xs"
                  onClick={() => {
                    const dup = googlePrompt.duplicate!;
                    setGooglePrompt(null);
                    onChange({ mode: "venue", venue: dup });
                  }}
                >
                  Usar este lugar
                </button>
                <button
                  type="button"
                  className="text-xs text-ink-muted hover:text-ink"
                  onClick={() => setGooglePrompt(null)}
                >
                  Solo dirección
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-ink-muted">¿Es un lugar donde suele haber eventos?</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary px-2.5 py-1 text-xs"
                  onClick={() =>
                    startCreatePlace({
                      name: venueDisplayName(googlePrompt.suggestion.label),
                      address: googlePrompt.suggestion.label,
                      googlePlaceId: googlePrompt.suggestion.placeId,
                    })
                  }
                >
                  Crear como lugar
                </button>
                <button
                  type="button"
                  className="text-xs text-ink-muted hover:text-ink"
                  onClick={() => setGooglePrompt(null)}
                >
                  Solo usar dirección
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-1 text-xs text-ink-faint">
          Elegí un lugar existente, una dirección o creá un lugar nuevo.
        </p>
      )}
    </div>
  );
}
