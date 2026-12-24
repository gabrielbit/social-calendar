"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Pencil } from "lucide-react";
import { VENUE_TYPES } from "@agenda/domain";
import { Modal } from "@/components/layout/Modal";
import { LocationAutocomplete } from "@/components/settings/LocationAutocomplete";
import { track } from "@/lib/analytics";
import { clientApiPatch } from "@/lib/api-client";
import { uploadVenueImage } from "@/lib/media";
import { profileMediaUrl } from "@/lib/profile-media";
import { cn } from "@/lib/utils";
import { slugDraft, venueForm, venuePatch, type VenueForm } from "@/lib/venue-form";
import type { VenueProfileRecord } from "@/lib/venue-queries";

export function VenueEditDialog({ venue }: { venue: VenueProfileRecord }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        <Pencil className="size-3.5" aria-hidden />
        Editar lugar
      </button>
      {open ? <VenueEditForm venue={venue} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function VenueEditForm({ venue, onClose }: { venue: VenueProfileRecord; onClose: () => void }) {
  const router = useRouter();
  const id = useId();
  const [initial] = useState(() => venueForm(venue));
  const [form, setForm] = useState(initial);
  const [uploads, setUploads] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set(values: Partial<VenueForm>) {
    setError(null);
    setForm((current) => ({ ...current, ...values }));
  }

  async function upload(file: File, field: "avatarUrl" | "coverUrl") {
    setError(null);
    setUploads((count) => count + 1);
    try {
      set({ [field]: await uploadVenueImage(file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo subir la imagen");
    } finally {
      setUploads((count) => count - 1);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const patch = venuePatch(initial, form);
      if (Object.keys(patch).length === 0) {
        onClose();
        return;
      }
      setSaving(true);
      const { venue: saved } = await clientApiPatch<{ venue: { slug: string } }>(`/venues/${venue.slug}`, patch);
      track("lugar", "guardar", "perfil");
      onClose();
      if (saved.slug !== venue.slug) router.replace(`/l/${saved.slug}`);
      else router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el lugar");
    } finally {
      setSaving(false);
    }
  }

  const text = (key: keyof VenueForm) => ({
    value: form[key] ?? "",
    onChange: (event: { target: { value: string } }) => set({ [key]: event.target.value }),
    className: "input-field mt-1",
  });

  return (
    <Modal title="Editar lugar" onClose={onClose} className="max-w-xl">
      <form onSubmit={(event) => void onSubmit(event)} className="flex min-h-0 flex-1 flex-col" noValidate>
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 pb-6">
          <Section title="Imágenes">
            <ImageField
              label="Portada"
              url={form.coverUrl}
              previewClass="aspect-[3/1] w-full rounded-xl"
              onFile={(file) => void upload(file, "coverUrl")}
              onRemove={() => set({ coverUrl: null })}
            />
            <ImageField
              label="Foto o logo"
              url={form.avatarUrl}
              previewClass="size-16 rounded-2xl"
              onFile={(file) => void upload(file, "avatarUrl")}
              onRemove={() => set({ avatarUrl: null })}
              row
            />
          </Section>

          <Section title="Sobre el lugar">
            <Field label="Nombre">
              <input type="text" maxLength={120} {...text("name")} />
            </Field>
            {venue.profile_ready ? (
              <Field label="Tipo de lugar">
                <select {...text("venueType")}>
                  <option value="">Sin definir</option>
                  {Object.entries(VENUE_TYPES).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </Field>
            ) : null}
            <Field label="Descripción">
              <textarea rows={4} maxLength={2000} placeholder="Qué se puede ver y hacer acá." {...text("bio")} />
            </Field>
          </Section>

          <Section title="Ubicación">
            <div className="text-sm text-ink-muted">
              <label htmlFor={`${id}-address`}>Dirección</label>
              <LocationAutocomplete
                id={`${id}-address`}
                value={form.address}
                placeholder="Calle y altura"
                onChange={(address) => set({ address, googlePlaceId: null })}
                onPick={({ placeId }) => set({ googlePlaceId: placeId })}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Barrio">
                <input type="text" maxLength={120} {...text("zone")} />
              </Field>
              <Field label="Ciudad">
                <input type="text" maxLength={120} {...text("city")} />
              </Field>
            </div>
          </Section>

          <Section title="Redes y contacto">
            <Field label="Sitio web">
              <input type="url" inputMode="url" maxLength={500} placeholder="teatro.com.ar" {...text("websiteUrl")} />
            </Field>
            {venue.profile_ready ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Instagram">
                    <input type="text" maxLength={200} autoCapitalize="none" placeholder="@usuario" {...text("instagram")} />
                  </Field>
                  <Field label="WhatsApp">
                    <input type="tel" maxLength={32} placeholder="11 5555 5555" {...text("whatsapp")} />
                  </Field>
                </div>
                <Field label="Email">
                  <input type="email" maxLength={200} placeholder="hola@teatro.com.ar" {...text("email")} />
                </Field>
                <p className="text-xs text-ink-faint">Lo que cargues acá lo ve cualquiera que entre al perfil.</p>
              </>
            ) : null}
          </Section>

          <Section title="Enlace">
            <Field label="Enlace propio">
              <span className="mt-1 flex items-center rounded-xl border border-border focus-within:border-accent/40 focus-within:ring-2 focus-within:ring-accent/20">
                <span className="pl-3 text-sm text-ink-faint">/l/</span>
                <input
                  type="text"
                  maxLength={64}
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full bg-transparent py-2.5 pr-3 text-sm text-ink focus:outline-none"
                  value={form.slug}
                  onChange={(event) => set({ slug: slugDraft(event.target.value) })}
                />
              </span>
            </Field>
            {form.slug !== initial.slug ? (
              <p className="text-pretty text-xs text-accent-300">
                Al guardar, el enlace anterior (/l/{initial.slug}) deja de funcionar. Actualizalo donde lo hayas compartido.
              </p>
            ) : null}
          </Section>
        </div>

        <div className="border-t border-border px-5 py-3">
          {error ? <p role="alert" className="mb-3 text-sm text-red-400">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={saving || uploads > 0}>
              {uploads > 0 ? "Subiendo imagen…" : saving ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-medium text-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm text-ink-muted">
      {label}
      {children}
    </label>
  );
}

type ImageFieldProps = {
  label: string;
  url: string | null;
  previewClass: string;
  onFile: (file: File) => void;
  onRemove: () => void;
  row?: boolean;
};

function ImageField({ label, url, previewClass, onFile, onRemove, row = false }: ImageFieldProps) {
  const fileId = useId();
  const preview = profileMediaUrl(url);
  return (
    <div className={cn("gap-3", row ? "flex items-center gap-4" : "space-y-3")}>
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="" className={cn("shrink-0 object-cover", previewClass)} />
      ) : (
        <div className={cn("flex shrink-0 items-center justify-center bg-accent-soft text-accent", previewClass)}>
          <ImagePlus className="size-5" aria-hidden />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-ink-muted">{label}</span>
        <label
          htmlFor={fileId}
          className="btn-secondary cursor-pointer px-3 py-1.5 text-xs focus-within:outline focus-within:outline-2 focus-within:outline-accent"
        >
          {url ? "Cambiar" : "Subir"}
          <input
            id={fileId}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={`${url ? "Cambiar" : "Subir"} ${label.toLowerCase()}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onFile(file);
            }}
          />
        </label>
        {url ? (
          <button type="button" className="text-xs text-ink-muted hover:text-ink" onClick={onRemove}>
            Quitar
          </button>
        ) : null}
      </div>
    </div>
  );
}
