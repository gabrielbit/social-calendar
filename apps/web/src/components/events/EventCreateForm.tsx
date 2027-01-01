"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import {
  buildRrule,
  CreateEventSchema,
  DEFAULT_TIMEZONE,
  PLATFORM_PUBLISHER_SLUG,
  parseRruleParts,
  sameRecurrence,
  slugify,
  toIcsUntil,
  untilDateValue,
  type RecurrenceFreq,
} from "@agenda/domain";
import { clientApiPatch, clientApiPost } from "@/lib/api-client";
import { EventDateTimePicker } from "@/components/events/EventDateTimePicker";
import { EventMediaField } from "@/components/events/EventMediaField";
import { RecurrenceScopeDialog, type RecurrenceScope } from "@/components/events/RecurrenceScopeDialog";
import { RichTextEditor } from "@/components/events/RichTextEditor";
import { VenuePickerField, type VenuePickerValue } from "@/components/events/VenuePickerField";
import { ensureEndsAfterStart, localDateAt, nextHourStart } from "@/lib/dates";
import { recurrenceUntilMinDay } from "@/lib/event-recurrence";
import { rememberedSection, safeReturnPath } from "@/lib/return-to";
import { createAppVenue, type VenueSummary } from "@/lib/venues";
import { socialLoginUrl } from "@/lib/social-login";
import { clearGuestPlan, planTimes, readGuestPlan, saveGuestPlan } from "./quick-plan";
import { apiErrorMatches, RepostMatches, type RepostMatch, type RepostMatchQuery } from "./RepostMatches";
import { track } from "@/lib/analytics";

export type EventFormInitial = {
  id: string;
  title: string;
  description: string;
  visibility: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  rrule: string;
  occurrenceId?: string;
  seriesStartsAt?: string;
  timezone: string;
  editorialStatus: "draft" | "published" | "cancelled";
  locationMode: "physical" | "online" | "hybrid";
  onlineUrl: string;
  locationLabel: string;
  venue?: VenueSummary | null;
  siteUrl: string;
  ticketsUrl: string;
  isFree: boolean;
  priceLabel: string;
  linkedBirthday: boolean;
  tags: string;
  images: string[];
  allowContact: boolean;
  instagram: string;
  whatsapp: string;
  email: string;
};

type EventCreateFormProps = {
  defaultDate?: string;
  publisher: { id: string; name: string; slug: string; isPrivate: boolean } | null;
  defaultContact?: { allowContact: boolean; instagram: string; whatsapp: string; email: string };
  initial?: EventFormInitial;
  returnTo?: string | null;
};

const REPEAT_OPTIONS = [
  { value: "none", label: "No se repite" },
  { value: "daily", label: "Diario" },
  { value: "weekly", label: "Semanal" },
  { value: "monthly", label: "Mensual" },
] as const;

type RepeatFreq = (typeof REPEAT_OPTIONS)[number]["value"];
type RepeatEnd = "never" | "count" | "until";

function freqFromForm(freq: RepeatFreq): RecurrenceFreq | null {
  if (freq === "daily") return "DAILY";
  if (freq === "weekly") return "WEEKLY";
  if (freq === "monthly") return "MONTHLY";
  return null;
}

function freqToForm(freq: RecurrenceFreq | null): RepeatFreq {
  if (freq === "DAILY") return "daily";
  if (freq === "WEEKLY") return "weekly";
  if (freq === "MONTHLY") return "monthly";
  return "none";
}

function intervalUnit(freq: RepeatFreq, interval: number): string {
  if (freq === "daily") return interval === 1 ? "día" : "días";
  if (freq === "weekly") return interval === 1 ? "semana" : "semanas";
  return interval === 1 ? "mes" : "meses";
}

function initialRange(defaultDate?: string, initial?: EventFormInitial): { start: Date; end: Date } {
  if (initial) {
    return {
      start: toZonedTime(initial.startsAt, initial.timezone),
      end: toZonedTime(initial.endsAt, initial.timezone),
    };
  }
  const fromDay = defaultDate ? localDateAt(defaultDate, 19) : null;
  const start = fromDay ?? nextHourStart(toZonedTime(new Date(), DEFAULT_TIMEZONE));
  return { start, end: new Date(start.getTime() + 3600000) };
}

export function EventCreateForm({ defaultDate, publisher, defaultContact, initial, returnTo }: EventCreateFormProps) {
  const router = useRouter();
  const timezone = initial?.timezone ?? DEFAULT_TIMEZONE;
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [visibility, setVisibility] = useState(initial?.visibility ?? "public");
  const [locationMode, setLocationMode] = useState(initial?.locationMode ?? "physical");
  const [siteUrl, setSiteUrl] = useState(initial?.siteUrl ?? "");
  const [onlineUrl, setOnlineUrl] = useState(initial?.onlineUrl ?? "");
  const online = locationMode === "online";
  const audience =
    visibility === "private" || initial?.editorialStatus === "draft"
      ? "solo yo"
      : publisher?.isPrivate
        ? "mis seguidores aceptados"
        : "cualquier persona, incluso sin cuenta";
  const explicitReturn = safeReturnPath(returnTo);
  const [leaveTo, setLeaveTo] = useState(explicitReturn ?? "/");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [{ start: startsAt, end: endsAt }, setRange] = useState(() => initialRange(defaultDate, initial));
  const [allDay, setAllDay] = useState(Boolean(initial?.allDay));
  const initialRepeat = parseRruleParts(initial?.rrule);
  const [repeatFreq, setRepeatFreq] = useState<RepeatFreq>(freqToForm(initialRepeat.freq));
  const [repeatInterval, setRepeatInterval] = useState(initialRepeat.interval);
  const [repeatEnd, setRepeatEnd] = useState<RepeatEnd>(
    initialRepeat.count ? "count" : initialRepeat.until ? "until" : "never",
  );
  const [repeatCount, setRepeatCount] = useState(initialRepeat.count ?? 8);
  const [repeatUntil, setRepeatUntil] = useState(
    untilDateValue(initialRepeat.until, initial?.timezone ?? DEFAULT_TIMEZONE),
  );
  const [venueValue, setVenueValue] = useState<VenuePickerValue>(() =>
    initial?.venue && initial.venue.kind === "place"
      ? { mode: "venue", venue: initial.venue }
      : { mode: "address", label: initial?.locationLabel ?? "" },
  );
  const [allowContact, setAllowContact] = useState(
    initial?.allowContact ?? defaultContact?.allowContact ?? false,
  );
  const [contactInstagram, setContactInstagram] = useState(initial?.instagram ?? defaultContact?.instagram ?? "");
  const [contactWhatsapp, setContactWhatsapp] = useState(initial?.whatsapp ?? defaultContact?.whatsapp ?? "");
  const [contactEmail, setContactEmail] = useState(initial?.email ?? defaultContact?.email ?? "");
  const [isFree, setIsFree] = useState(Boolean(initial?.isFree));
  const [descriptionHtml, setDescriptionHtml] = useState(initial?.description ?? "");
  const isEdit = Boolean(initial);
  const needsScope = Boolean(initial?.rrule && initial.occurrenceId);
  const submitting = useRef(false);
  const reviewingProfile = useRef(false);
  const pendingSave = useRef<null | ((scope?: RecurrenceScope) => Promise<void>)>(null);
  const independentCreate = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [seriesScopeOnly, setSeriesScopeOnly] = useState(false);
  const [pendingMatches, setPendingMatches] = useState<RepostMatch[] | null>(null);

  useEffect(() => {
    setLeaveTo(explicitReturn ?? rememberedSection());
  }, [explicitReturn]);

  useEffect(() => {
    function refreshPublisher() {
      if (!reviewingProfile.current) return;
      reviewingProfile.current = false;
      router.refresh();
    }
    window.addEventListener("focus", refreshPublisher);
    return () => window.removeEventListener("focus", refreshPublisher);
  }, [router]);

  useEffect(() => {
    const draft = !isEdit ? readGuestPlan() : null;
    if (draft) {
      setTitle(draft.title);
      setLocationMode(draft.locationMode);
      setVenueValue({ mode: "address", label: draft.locationLabel });
      if (draft.locationMode === "online") setOnlineUrl(draft.link);
      else setSiteUrl(draft.link);
      setRange({ start: toZonedTime(draft.startsAt, timezone), end: toZonedTime(draft.endsAt, timezone) });
      setAllDay(draft.allDay);
      setRestored(true);
    }
    setReady(true);
  }, [isEdit, defaultDate, timezone]);

  function destination(): string {
    const current = window.location.pathname;
    if (!leaveTo || leaveTo === current) return "/";
    return leaveTo;
  }

  function leaveForm() {
    window.location.assign(destination());
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setError(null);
    setLoading(true);
    const fd = new FormData(e.currentTarget);
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const leave = submitter instanceof HTMLButtonElement && submitter.value === "leave";

    const tagsRaw = String(fd.get("tags") ?? "");
    const nextEnd = ensureEndsAfterStart(startsAt, endsAt);
    try {
      if (!title.trim()) throw new Error("Escribí un título.");
      const addressLabel = venueValue.mode === "address" ? venueValue.label : "";
      const sameVenue =
        locationMode === initial?.locationMode &&
        ((venueValue.mode === "venue" && initial?.venue?.id === venueValue.venue.id) ||
          (venueValue.mode === "address" &&
            (!initial?.venue || initial.venue.kind !== "place") &&
            addressLabel === initial?.locationLabel));
      if (!online && !sameVenue) {
        if (venueValue.mode === "address") {
          if (!addressLabel.trim()) throw new Error("Indicá el lugar o elegí online.");
          if (addressLabel.length > 300) throw new Error("Usá hasta 300 caracteres para el lugar.");
        } else if (venueValue.mode === "create") {
          if (!venueValue.name.trim()) throw new Error("Escribí el nombre del lugar.");
          const web = venueValue.websiteUrl.trim();
          if (web && !/^https?:\/\//i.test(web)) {
            throw new Error("El enlace del lugar debe comenzar con https:// o http://.");
          }
        }
      }
      const link = (online ? onlineUrl : siteUrl).trim();
      if (link && !/^https?:\/\//i.test(link))
        throw new Error("El enlace debe comenzar con https:// o http://.");
      const times = planTimes(startsAt, nextEnd, allDay, timezone);
      if (!publisher) {
        saveGuestPlan({
          title,
          ...times,
          allDay,
          locationMode,
          locationLabel: online ? "" : addressLabel,
          link,
        });
        track("publicar", "pedir", "acceso");
        window.location.assign(socialLoginUrl("return", undefined, title));
        return;
      }
      const freq = freqFromForm(repeatFreq);
      if (freq && repeatEnd === "count" && (!Number.isInteger(repeatCount) || repeatCount < 1)) {
        throw new Error("Indicá cuántas fechas tiene la serie.");
      }
      const untilMinDay = recurrenceUntilMinDay({
        startsAt,
        seriesStartsAt: initial?.seriesStartsAt,
        timezone,
      });
      if (freq && repeatEnd === "until") {
        if (!repeatUntil) throw new Error("Elegí la fecha en la que deja de repetirse.");
        if (repeatUntil < untilMinDay) {
          throw new Error("La fecha de fin no puede ser anterior al inicio de la serie.");
        }
      }
      const nextRrule = freq
        ? buildRrule({
            freq,
            interval: repeatInterval,
            count: repeatEnd === "count" ? repeatCount : null,
            until:
              repeatEnd === "until"
                ? toIcsUntil(fromZonedTime(`${repeatUntil}T23:59:59`, timezone))
                : null,
            byday: freq === "WEEKLY" && freqToForm(initialRepeat.freq) === "weekly" ? initialRepeat.byday : null,
          })
        : null;
      let resolvedVenueId: string | null | undefined;
      let resolvedLocationLabel: string | null | undefined;
      if (online) {
        resolvedVenueId = null;
        resolvedLocationLabel = null;
      } else if (sameVenue) {
        resolvedVenueId = undefined;
        resolvedLocationLabel = undefined;
      } else if (venueValue.mode === "venue") {
        resolvedVenueId = venueValue.venue.id;
        resolvedLocationLabel = undefined;
      } else if (venueValue.mode === "create") {
        const { venue: createdVenue } = await createAppVenue({
          name: venueValue.name.trim(),
          address: venueValue.address.trim() || null,
          avatarUrl: venueValue.avatarUrl,
          websiteUrl: venueValue.websiteUrl.trim() || null,
          googlePlaceId: venueValue.googlePlaceId,
        });
        setVenueValue({ mode: "venue", venue: createdVenue });
        resolvedVenueId = createdVenue.id;
        resolvedLocationLabel = undefined;
      } else {
        resolvedVenueId = undefined;
        resolvedLocationLabel = addressLabel.trim() || null;
      }
      const parsed = CreateEventSchema.parse({
        title: title.trim(),
        descriptionHtml: descriptionHtml.trim(),
        visibility,
        editorialStatus: initial?.editorialStatus ?? "published",
        ...times,
        allDay,
        timezone,
        rrule: nextRrule,
        locationMode,
        venueId: resolvedVenueId,
        locationLabel: resolvedLocationLabel,
        onlineUrl: locationMode === "physical" ? null : onlineUrl.trim() || null,
        siteUrl: siteUrl.trim() || null,
        ticketsUrl: String(fd.get("ticketsUrl") ?? "") || null,
        isFree,
        priceLabel: isFree ? null : String(fd.get("priceLabel") ?? "").trim() || null,
        coverImageUrl: images[0] ?? null,
        tagSlugs: tagsRaw
          .split(",")
          .map((t) => slugify(t.trim()))
          .filter(Boolean),
        linkedBirthday: fd.get("linkedBirthday") === "on",
        galleryUrls: images.slice(1),
        allowContact,
        contactInstagram: allowContact ? contactInstagram || null : null,
        contactWhatsapp: allowContact ? contactWhatsapp || null : null,
        contactEmail: allowContact ? contactEmail || null : null,
      });
      const payload = { ...parsed, publisher: { ...publisher, confirmed: true } };
      type SaveResult = { occurrences: { id: string; cancelled: boolean; endsAt: string }[] };

      async function persist(scope?: RecurrenceScope) {
        let result: SaveResult;
        if (!initial) {
          result = await clientApiPost<SaveResult>("/events", { ...payload, independent: independentCreate.current });
          if (restored) clearGuestPlan();
        } else {
          const unchangedDay =
            allDay && initial.allDay && startsAt.getTime() === toZonedTime(initial.startsAt, timezone).getTime();
          result = await clientApiPatch<SaveResult>(`/events/${initial.id}`, {
            ...payload,
            language: undefined,
            startsAt: unchangedDay ? undefined : times.startsAt,
            endsAt: unchangedDay ? undefined : times.endsAt,
            occurrenceId: initial.occurrenceId,
            scope,
          });
        }
        const preferred =
          (initial?.occurrenceId &&
            result.occurrences.find((o) => o.id === initial.occurrenceId && !o.cancelled)) ||
          result.occurrences.find((o) => !o.cancelled && Date.parse(o.endsAt) > Date.now()) ||
          result.occurrences.find((o) => !o.cancelled) ||
          result.occurrences[0];
        track("publicar", initial ? "editar" : "crear", "evento", {
          valor: leave ? "salir" : "abrir",
          ocurrencia: preferred?.id,
        });
        if (leave || !preferred) {
          leaveForm();
          return;
        }
        const next = new URLSearchParams({ volver: destination() });
        router.push(`/e/${preferred.id}?${next.toString()}`);
      }

      if (needsScope) {
        pendingSave.current = persist;
        submitting.current = false;
        setLoading(false);
        setSeriesScopeOnly(!sameRecurrence(nextRrule, initial?.rrule, timezone));
        setScopeOpen(true);
        return;
      }

      await persist();
    } catch (err) {
      submitting.current = false;
      setLoading(false);
      const matches = apiErrorMatches(err);
      if (matches) {
        setPendingMatches(matches);
        setError(null);
        return;
      }
      const message = err instanceof Error ? err.message : "";
      setError(message || (isEdit ? "No se pudo guardar el evento" : "No se pudo crear el evento"));
    }
  }

  function publishIndependently() {
    independentCreate.current = true;
    setPendingMatches(null);
    setError(null);
  }

  async function confirmScope(scope: RecurrenceScope) {
    const persist = pendingSave.current;
    if (!persist) return;
    if (scope === "this" && seriesScopeOnly) {
      setError("El cambio de repetición no vale solo para esta fecha. Elegí esta y las siguientes, o todas.");
      return;
    }
    setScopeOpen(false);
    setError(null);
    setLoading(true);
    submitting.current = true;
    try {
      await persist(scope);
    } catch (err) {
      submitting.current = false;
      setLoading(false);
      const message = err instanceof Error ? err.message : "";
      setError(message || "No se pudo guardar el evento");
    }
  }

  function closeScope() {
    pendingSave.current = null;
    setScopeOpen(false);
    submitting.current = false;
    setLoading(false);
  }

  function handleStartChange(next: Date) {
    independentCreate.current = false;
    setPendingMatches(null);
    setRange((current) => ({
      start: next,
      end: new Date(next.getTime() + Math.max(60_000, current.end.getTime() - current.start.getTime())),
    }));
  }

  function handleEndChange(next: Date) {
    independentCreate.current = false;
    setPendingMatches(null);
    setRange((current) => ({
      start: current.start,
      end: ensureEndsAfterStart(current.start, next),
    }));
  }

  function toggleOnline(checked: boolean) {
    if (!initial) {
      setSiteUrl(checked ? "" : onlineUrl);
      setOnlineUrl(checked ? siteUrl : "");
    }
    setLocationMode(checked ? "online" : initial?.locationMode === "hybrid" ? "hybrid" : "physical");
  }

  if (!ready) return <p className="text-sm text-ink-muted">Preparando el formulario…</p>;

  return (
    <form ref={formRef} onSubmit={onSubmit} className="mx-auto max-w-xl space-y-5">
      {restored && (
        <p role="status" className="flex justify-between gap-3 text-sm text-ink-muted">
          Recuperamos tu borrador. Todavía no se publicó.
          <button
            type="button"
            className="underline"
            onClick={() => {
              clearGuestPlan();
              window.location.reload();
            }}
          >
            Descartar
          </button>
        </p>
      )}
      <div>
        <label htmlFor="title" className="mb-1.5 block text-sm text-ink-muted">
          Título
        </label>
        <input
          id="title"
          name="title"
          required
          maxLength={200}
          className="input-field"
          placeholder="Clase abierta de danza"
          value={title}
          onChange={(e) => {
            independentCreate.current = false;
            setPendingMatches(null);
            setTitle(e.target.value);
          }}
        />
      </div>

      {publisher && (
        <EventMediaField images={images} onChange={setImages} onError={setError} onBusyChange={setUploading} />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <EventDateTimePicker
          id="startsAt"
          label={allDay ? "Fecha" : "Inicio"}
          value={startsAt}
          allDay={allDay}
          onChange={handleStartChange}
        />
        {!allDay && <EventDateTimePicker id="endsAt" label="Fin" value={endsAt} onChange={handleEndChange} />}
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="rounded border-border"
          checked={allDay}
          onChange={(event) => {
            setAllDay(event.target.checked);
            if (!event.target.checked)
              setRange({ start: startsAt, end: new Date(startsAt.getTime() + 3_600_000) });
          }}
        />
        Todo el día
      </label>

      {!isEdit && publisher && !pendingMatches ? (
        <RepostMatches
          audience={audience}
          query={
            {
              title,
              ...planTimes(startsAt, ensureEndsAfterStart(startsAt, endsAt), allDay, timezone),
              allDay,
              timezone,
              venueId: venueValue.mode === "venue" ? venueValue.venue.id : null,
              locationLabel:
                locationMode === "online"
                  ? null
                  : venueValue.mode === "address"
                    ? venueValue.label
                    : venueValue.mode === "venue"
                      ? venueValue.venue.name
                      : venueValue.mode === "create"
                        ? venueValue.name
                        : null,
              locationMode,
              descriptionHtml,
              siteUrl: /^https?:\/\//i.test(siteUrl.trim()) ? siteUrl.trim() : null,
              onlineUrl: /^https?:\/\//i.test(onlineUrl.trim()) ? onlineUrl.trim() : null,
            } satisfies RepostMatchQuery
          }
        />
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        {!online && (
          <div className="min-w-48 flex-1">
            <label htmlFor="locationLabel" className="mb-1.5 block text-sm text-ink-muted">
              Lugar
            </label>
            {publisher ? (
              <VenuePickerField
                id="locationLabel"
                value={venueValue}
                onChange={(next) => {
                  independentCreate.current = false;
                  setPendingMatches(null);
                  setVenueValue(next);
                }}
                placeholder="Bebop Club, Konex o una dirección"
              />
            ) : (
              <input
                id="locationLabel"
                className="input-field"
                required
                maxLength={300}
                value={venueValue.mode === "address" ? venueValue.label : ""}
                onChange={(e) => {
                  independentCreate.current = false;
                  setPendingMatches(null);
                  setVenueValue({ mode: "address", label: e.target.value });
                }}
                placeholder="Bar, plaza o dirección"
              />
            )}
          </div>
        )}
        <label className="flex items-center gap-2 py-2 text-sm">
          <input type="checkbox" checked={online} onChange={(e) => toggleOnline(e.target.checked)} />
          Online
        </label>
      </div>

      {!publisher && (
        <label className="block text-sm text-ink-muted">
          {online ? "Enlace de acceso (opcional)" : "Enlace (opcional)"}
          <input
            type="url"
            maxLength={2048}
            className="input-field mt-1.5"
            value={online ? onlineUrl : siteUrl}
            onChange={(e) => (online ? setOnlineUrl(e.target.value) : setSiteUrl(e.target.value))}
            placeholder="https://…"
          />
        </label>
      )}

      {publisher && (
        <>
          <div>
            <label htmlFor="visibility" className="mb-1.5 block text-sm text-ink-muted">
              Visibilidad
            </label>
            <select
              id="visibility"
              className="input-field"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
            >
              <option value="public">
                {publisher.isPrivate
                  ? "Seguidores aceptados"
                  : "Público — otros pueden repostearlo y sumarlo a su agenda"}
              </option>
              {initial?.visibility === "shared" && (
                <option value="shared">Compartido — visible, sin repost</option>
              )}
              <option value="private">Privado — solo vos</option>
            </select>
          </div>

          <div>
            <label htmlFor="description" className="mb-1.5 block text-sm text-ink-muted">
              Descripción
            </label>
            <RichTextEditor
              id="description"
              value={descriptionHtml}
              onChange={setDescriptionHtml}
              placeholder="Contá de qué se trata… Podés pegar texto con formato."
            />
          </div>

          <div>
            <label htmlFor="tags" className="mb-1.5 block text-sm text-ink-muted">
              Tags (separados por coma)
            </label>
            <input id="tags" name="tags" className="input-field" placeholder="yoga, pilates" defaultValue={initial?.tags} />
          </div>

          <div className={repeatFreq === "none" ? "" : "grid gap-4 sm:grid-cols-2"}>
            <div>
              <label htmlFor="repeatFreq" className="mb-1.5 block text-sm text-ink-muted">
                Se repite
              </label>
              <select
                id="repeatFreq"
                className="input-field"
                value={repeatFreq}
                onChange={(event) => setRepeatFreq(event.target.value as RepeatFreq)}
              >
                {REPEAT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            {repeatFreq !== "none" ? (
              <div>
                <label htmlFor="repeatInterval" className="mb-1.5 block text-sm text-ink-muted">
                  Cada
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="repeatInterval"
                    className="input-field"
                    value={repeatInterval}
                    onChange={(event) => setRepeatInterval(Number(event.target.value))}
                  >
                    {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                  <span className="shrink-0 text-sm text-ink-muted">
                    {intervalUnit(repeatFreq, repeatInterval)}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {repeatFreq !== "none" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="repeatEnd" className="mb-1.5 block text-sm text-ink-muted">
                  Termina
                </label>
                <select
                  id="repeatEnd"
                  className="input-field"
                  value={repeatEnd}
                  onChange={(event) => setRepeatEnd(event.target.value as RepeatEnd)}
                >
                  <option value="never">Nunca</option>
                  <option value="count">Después de varias fechas</option>
                  <option value="until">En una fecha</option>
                </select>
              </div>
              {repeatEnd === "count" ? (
                <div>
                  <label htmlFor="repeatCount" className="mb-1.5 block text-sm text-ink-muted">
                    Cantidad de fechas
                  </label>
                  <input
                    id="repeatCount"
                    type="number"
                    min={1}
                    max={366}
                    className="input-field"
                    value={repeatCount}
                    onChange={(event) => setRepeatCount(Number(event.target.value))}
                  />
                  <p className="mt-1 text-xs text-ink-faint">Cuenta desde la primera fecha, incluidas las que ya pasaron.</p>
                </div>
              ) : null}
              {repeatEnd === "until" ? (
                <div>
                  <label htmlFor="repeatUntil" className="mb-1.5 block text-sm text-ink-muted">
                    Última fecha
                  </label>
                  <input
                    id="repeatUntil"
                    type="date"
                    className="input-field"
                    min={recurrenceUntilMinDay({
                      startsAt,
                      seriesStartsAt: initial?.seriesStartsAt,
                      timezone,
                    })}
                    value={repeatUntil}
                    onChange={(event) => setRepeatUntil(event.target.value)}
                  />
                  {repeatUntil ? (
                    <p className="mt-1 text-xs text-ink-muted">
                      La serie termina el{" "}
                      {new Intl.DateTimeFormat("es", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      }).format(new Date(`${repeatUntil}T12:00:00`))}
                      .
                    </p>
                  ) : null}
                </div>
              ) : null}
              <p className="text-xs text-ink-muted sm:col-span-2">
                Para dar de baja la serie sin borrarla, poné una fecha de fin. Las fechas posteriores dejan de mostrarse.
              </p>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-ink-muted">
              {online ? "Enlace de acceso" : "Sitio web"}
              <input
                type="url"
                maxLength={2048}
                className="input-field mt-1.5"
                placeholder="https://..."
                value={online ? onlineUrl : siteUrl}
                onChange={(e) => (online ? setOnlineUrl(e.target.value) : setSiteUrl(e.target.value))}
              />
            </label>
            <div>
              <label htmlFor="ticketsUrl" className="mb-1.5 block text-sm text-ink-muted">
                Link para comprar entradas
              </label>
              <input
                id="ticketsUrl"
                name="ticketsUrl"
                type="url"
                className="input-field"
                placeholder="https://passline.com/..."
                defaultValue={initial?.ticketsUrl}
              />
              <p className="mt-1 text-pretty text-xs text-ink-faint">
                URL de Passline, Eventbrite u otro vendedor. Dejalo vacío si no hay venta.
              </p>
            </div>
            {(online || locationMode === "hybrid") && (
              <label className="block text-sm text-ink-muted">
                {online ? "Sitio web" : "Enlace de acceso"}
                <input
                  type="url"
                  className="input-field mt-1.5"
                  placeholder="https://..."
                  value={online ? siteUrl : onlineUrl}
                  onChange={(e) => (online ? setSiteUrl(e.target.value) : setOnlineUrl(e.target.value))}
                />
              </label>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="priceLabel" className="mb-1.5 block text-sm text-ink-muted">
                Precio
              </label>
              <input
                id="priceLabel"
                name="priceLabel"
                className="input-field"
                placeholder="$7.000 la clase"
                defaultValue={initial?.priceLabel}
                disabled={isFree}
                autoComplete="off"
              />
            </div>
            <label className="flex items-center gap-2 text-sm sm:mt-8">
              <input
                type="checkbox"
                className="rounded border-border"
                checked={isFree}
                onChange={(event) => setIsFree(event.target.checked)}
              />
              Gratis
            </label>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="linkedBirthday"
              className="rounded border-border"
              defaultChecked={initial?.linkedBirthday}
            />
            Fiesta de cumpleaños (este año)
          </label>

          <fieldset className="space-y-3 rounded-2xl border border-border p-4">
            <legend className="px-1 text-sm text-ink-muted">Contacto de este evento</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowContact} onChange={(e) => setAllowContact(e.target.checked)} />
              Que puedan contactar por este evento
            </label>
            <p className="text-pretty text-xs text-ink-faint">
              Por defecto van tus datos de perfil. Si el evento no es tuyo, cambiá el Instagram, el WhatsApp o el
              email, o desmarcá el contacto.
            </p>
            {allowContact ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm sm:col-span-2">
                  <span className="text-ink-muted">Instagram</span>
                  <input
                    className="input-field mt-1"
                    value={contactInstagram}
                    onChange={(e) => setContactInstagram(e.target.value)}
                    placeholder="@usuario"
                    autoComplete="off"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-ink-muted">WhatsApp</span>
                  <input
                    className="input-field mt-1"
                    value={contactWhatsapp}
                    onChange={(e) => setContactWhatsapp(e.target.value)}
                    placeholder="+54 9 11 1234-5678"
                    inputMode="tel"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-ink-muted">Email</span>
                  <input
                    type="email"
                    className="input-field mt-1"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="hola@ejemplo.com"
                  />
                </label>
              </div>
            ) : null}
          </fieldset>

          <p className="text-xs text-ink-muted">
            Publicás como <strong>{publisher.name}</strong> · /a/{publisher.slug} · Lo ve: {audience}.{" "}
            {publisher.slug === PLATFORM_PUBLISHER_SLUG ? null : (
              <a
                href="/settings"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
                onClick={() => {
                  reviewingProfile.current = true;
                }}
              >
                Revisar perfil
              </a>
            )}
          </p>
        </>
      )}

      {!publisher && (
        <p className="text-sm text-ink-muted">
          Guardaremos el borrador en este navegador durante 24 horas. Al entrar vas a poder sumar fotos,
          descripción y precio antes de publicar.
        </p>
      )}

      {pendingMatches ? (
        <RepostMatches
          decision
          audience={audience}
          matches={pendingMatches}
          onIndependent={publishIndependently}
        />
      ) : null}

      {error ? (
        <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row">
        {isEdit ? (
          <button type="button" className="btn-secondary sm:w-auto" onClick={leaveForm} disabled={loading || uploading}>
            Cancelar
          </button>
        ) : null}
        <button type="submit" name="intent" value="stay" className="btn-primary flex-1" disabled={loading || uploading}>
          {loading || uploading
            ? uploading
              ? "Subiendo imagen…"
              : isEdit
                ? "Guardando…"
                : publisher
                  ? "Publicando…"
                  : "Guardando borrador…"
            : isEdit
              ? "Guardar cambios"
              : publisher
                ? "Publicar"
                : "Entrar para publicar"}
        </button>
        {publisher && (
          <button
            type="submit"
            name="intent"
            value="leave"
            className="btn-secondary flex-1"
            disabled={loading || uploading}
          >
            {isEdit ? "Guardar y salir" : "Publicar y salir"}
          </button>
        )}
      </div>
      <RecurrenceScopeDialog
        open={scopeOpen}
        title="¿Cómo aplicamos estos cambios?"
        description={
          seriesScopeOnly
            ? "Cambiaste la repetición. Ese cambio vale para esta fecha y las que siguen, o para toda la serie."
            : "Este plan se repite. Elegí si el cambio vale solo para esta fecha, para esta y las que siguen, o para toda la serie."
        }
        omitThis={seriesScopeOnly}
        onChoose={confirmScope}
        onClose={closeScope}
      />
    </form>
  );
}
