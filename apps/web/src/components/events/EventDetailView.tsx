"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type MouseEvent } from "react";
import { ExternalLink, Pencil, Ticket } from "lucide-react";
import { buildGoogleMapsUrl, resolveContactDisplay } from "@agenda/domain";
import { ContactLinks } from "@/components/contact/ContactLinks";
import { EventActions } from "@/components/events/EventActions";
import { RecurrenceScopeDialog, type RecurrenceScope } from "@/components/events/RecurrenceScopeDialog";
import { clientApiPost } from "@/lib/api-client";
import { PlanActions } from "@/components/social/PlanActions";
import { profileMediaUrl } from "@/lib/profile-media";
import { useEventDetailNavigateAway } from "@/components/events/EventDetailDialog";
import { EventFlyer } from "@/components/events/EventFlyer";
import { InstagramSource } from "@/components/events/InstagramSource";
import { eventDayKey, formatEventClock, formatEventDate } from "@/lib/dates";
import { rememberedSection, returnToLabel, safeReturnPath } from "@/lib/return-to";
import type { OccurrenceDetail } from "@/lib/types";
import { track } from "@/lib/analytics";
import { PersonChip } from "@/components/agenda/PersonChip";
import { personAgendaHref } from "@/lib/person-agenda";

type EventDetailViewProps = {
  occurrence: OccurrenceDetail;
  agendaSlug?: string;
  curatedFrom?: { slug: string; display_name: string } | null;
  showCanonicalLink?: boolean;
  canEdit?: boolean;
  returnTo?: string | null;
};

function dedupeLocationParts(parts: string[]): string[] {
  const clean = [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
  return clean.filter(
    (part, index) =>
      !clean.some(
        (other, otherIndex) =>
          otherIndex !== index &&
          other.length >= part.length &&
          other.toLowerCase().includes(part.toLowerCase()),
      ),
  );
}

function isInstagramUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    return new URL(url).hostname.replace(/^www\./, "").endsWith("instagram.com");
  } catch {
    return false;
  }
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function EventDetailView({
  occurrence,
  agendaSlug,
  curatedFrom = null,
  showCanonicalLink = false,
  canEdit = false,
  returnTo = null,
}: EventDetailViewProps) {
  const { event } = occurrence;
  const author = event.author;
  const pathname = usePathname();
  const router = useRouter();
  const navigateAway = useEventDetailNavigateAway();
  function openAgenda(href: string) {
    return (event: MouseEvent<HTMLAnchorElement>) => {
      track("ficha", "abrir", "agenda");
      if (!navigateAway || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      navigateAway(href);
    };
  }
  const leaveTo = safeReturnPath(returnTo);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [suspendError, setSuspendError] = useState<string | null>(null);
  const recurring = Boolean(event.rrule);

  function editorHref() {
    const origin =
      pathname.startsWith("/e/") || pathname.startsWith("/events/")
        ? rememberedSection()
        : pathname || "/";
    const params = new URLSearchParams({ from: origin, ocurrencia: occurrence.id });
    return `/events/${event.id}/edit?${params.toString()}`;
  }

  function openEditor() {
    track("ficha", "editar", "evento", { ocurrencia: occurrence.id });
    const href = editorHref();
    if (navigateAway) navigateAway(href);
    else router.push(href);
  }

  async function suspendDates(scope: RecurrenceScope) {
    setSuspendError(null);
    try {
      await clientApiPost(`/events/occurrences/${occurrence.id}/cancel`, {
        scope: recurring ? scope : "this",
      });
      track("ficha", "suspender", "fecha", { ocurrencia: occurrence.id, valor: recurring ? scope : "this" });
      setSuspendOpen(false);
      router.refresh();
    } catch (error) {
      setSuspendError(error instanceof Error ? error.message : "No se pudo suspender esta fecha");
    }
  }

  const dateLabel = capitalize(
    formatEventDate(occurrence.starts_at, occurrence.timezone, occurrence.all_day),
  );
  const startClock = formatEventClock(
    occurrence.starts_at,
    occurrence.timezone,
    occurrence.all_day,
  );
  const whenLabel = occurrence.all_day ? dateLabel : `${dateLabel} · ${startClock}`;

  const placeLine = [event.venue?.name, event.venue?.zone].filter(Boolean).join(" · ");
  const mapsQuery = dedupeLocationParts(
    [event.venue?.name, event.venue?.address, event.venue?.zone, event.venue?.city].filter(
      Boolean,
    ) as string[],
  ).join(", ");
  const mapsUrl = mapsQuery ? buildGoogleMapsUrl(mapsQuery) : null;
  const locationForCalendar = mapsQuery || placeLine || undefined;

  const priceLabel = event.is_free ? "gratis" : event.price_label;
  const plan=occurrence.social.events[0];
  const follows = occurrence.social.audience.follows;
  const featured = plan?.reposts.find((post) => follows.includes(post.id)) ?? plan?.reposts[0] ??
    (author ? { id: author.id ?? event.author_id, name: author.display_name, slug: author.slug } : null);
  const agendaDay = eventDayKey(occurrence.starts_at, occurrence.timezone);
  const metaParts = [placeLine || null, priceLabel].filter(Boolean);

  const cover = event.cover_image_url ?? event.venue?.avatar_url ?? null;
  const images = [cover, ...(event.gallery_urls ?? [])].filter(
    (src): src is string => Boolean(src),
  ).map(src=>profileMediaUrl(src));
  const instagramUrl = isInstagramUrl(event.site_url) ? event.site_url : null;

  const contact = resolveContactDisplay(
    {
      allowContact: event.allow_contact,
      instagram: event.contact_instagram,
      whatsapp: event.contact_whatsapp,
      email: event.contact_email,
    },
    author
      ? {
          allowContact: author.allow_contact ?? false,
          instagram: author.instagram_handle ?? null,
          whatsapp: author.whatsapp_phone ?? null,
          email: author.contact_email ?? null,
        }
      : null,
  );

  return (
    <EventFlyer images={images} title={event.title}>
      <div className="flex items-center gap-2">
        <p className="text-[12.5px] text-accent-300">{whenLabel}</p>
        {curatedFrom ? (
          <PersonChip slug={curatedFrom.slug} name={curatedFrom.display_name} origen="ficha" fecha={agendaDay} prefix="Compartió" />
        ) : null}
      </div>

      <div className="flex items-start justify-between gap-3">
        <h1 id="event-detail-title" className="text-balance text-[20px] font-medium leading-tight text-ink">
          {event.title}
        </h1>
        {canEdit ? (
          <button type="button" className="btn-secondary shrink-0 text-[13px]" onClick={openEditor}>
            <Pencil className="size-3.5" aria-hidden />
            Editar evento
          </button>
        ) : null}
      </div>

      {canEdit && recurring && !occurrence.cancelled && event.editorial_status !== "cancelled" ? (
        <button
          type="button"
          className="self-start text-[12.5px] text-ink-muted underline decoration-divider underline-offset-4 hover:text-accent-300"
          onClick={() => setSuspendOpen(true)}
        >
          Suspender esta fecha
        </button>
      ) : null}

      {metaParts.length > 0 ? (
        <p className="text-pretty text-sm text-neutral-300">
          {placeLine && event.venue?.slug ? (
            <>
              <Link
                href={`/l/${event.venue.slug}`}
                className="underline decoration-divider underline-offset-4 hover:text-accent-300 hover:decoration-accent-300"
                onClick={() => track("ficha", "abrir", "lugar", { ocurrencia: occurrence.id })}
              >
                {placeLine}
              </Link>
              {mapsUrl ? (
                <>
                  {" "}
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-ink-muted underline decoration-divider underline-offset-4 hover:text-accent-300"
                    onClick={() => track("ficha", "abrir", "mapa", { ocurrencia: occurrence.id })}
                  >
                    (Mapa)
                  </a>
                </>
              ) : null}
            </>
          ) : placeLine && mapsUrl ? (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-divider underline-offset-4 hover:text-accent-300 hover:decoration-accent-300"
              onClick={() => track("ficha", "abrir", "mapa", { ocurrencia: occurrence.id })}
            >
              {placeLine}
            </a>
          ) : (
            placeLine
          )}
          {placeLine && priceLabel ? " · " : null}
          {priceLabel}
        </p>
      ) : null}

      {occurrence.cancelled || event.editorial_status==="cancelled" || Date.parse(occurrence.ends_at)<=Date.now() ? (
        <p role="status" className="text-sm text-accent">
          {occurrence.cancelled || event.editorial_status==="cancelled"?"Se canceló esta fecha.":"Esta fecha ya pasó."}
          {featured ? (
            <Link
              className="ml-1 underline"
              href={personAgendaHref(featured.slug, { fecha: agendaDay })}
              onClick={openAgenda(personAgendaHref(featured.slug, { fecha: agendaDay }))}
            >
              Ver agenda de {featured.name}
            </Link>
          ) : null}
        </p>
      ) : plan ? (
        <div className="space-y-2">
          {plan.reposts.map(post=><p key={post.id} className="break-words text-sm text-ink-muted">
            <PersonChip slug={post.slug} name={post.name} origen="ficha" fecha={agendaDay} prefix="Compartió" />
            {post.note? <span className="ml-1">«{post.note}»</span> : null}
          </p>)}
          {featured ? (
            <Link
              href={personAgendaHref(featured.slug, { fecha: agendaDay })}
              className="inline-flex text-sm text-accent"
              onClick={openAgenda(personAgendaHref(featured.slug, { fecha: agendaDay }))}
            >
              Ver agenda de {featured.name}
            </Link>
          ) : null}
          <PlanActions key={`${plan.occurrence_id}-${plan.saved}-${plan.going}`} plan={plan} audience={occurrence.social.audience} showGoing goingCard origen="ficha"/>
        </div>
      ):null}
      {event.site_url&&!instagramUrl&&<a className="text-sm text-accent underline" href={event.site_url} rel="noopener noreferrer" target="_blank" onClick={() => track("ficha", "abrir", "enlace", { ocurrencia: occurrence.id })}>Más información</a>}
      {event.tickets_url || event.online_url ? (
        <div className="flex flex-wrap gap-2">
          {event.tickets_url ? (
            <a
              href={event.tickets_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary shrink-0 text-[13px]"
              onClick={() => track("ficha", "abrir", "entradas", { ocurrencia: occurrence.id })}
            >
              <Ticket className="size-3.5" aria-hidden />
              Comprar entradas
            </a>
          ) : null}
          {event.online_url ? (
            <a
              href={event.online_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary shrink-0 text-[13px]"
              onClick={() => track("ficha", "abrir", "online", { ocurrencia: occurrence.id })}
            >
              <ExternalLink className="size-3.5" aria-hidden />
              Enlace online
            </a>
          ) : null}
        </div>
      ) : null}

      {event.tags && event.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {event.tags.map((tag) => (
            <Link
              key={tag.slug}
              href={`/explorar?tag=${tag.slug}`}
              className="rounded-md bg-neutral-800 px-2.5 py-0.5 text-[11px] text-neutral-100 hover:bg-accent-800"
            >
              {tag.name}
            </Link>
          ))}
        </div>
      ) : null}

      {event.description_html ? (
        <div
          className="prose prose-invert prose-sm max-w-none text-pretty leading-relaxed text-neutral-300 prose-headings:text-ink prose-a:text-accent-300 prose-strong:text-ink"
          dangerouslySetInnerHTML={{ __html: event.description_html }}
        />
      ) : null}

      {instagramUrl ? <InstagramSource url={instagramUrl} /> : null}

      {contact ? (
        <section>
          <p className="mb-2 text-[12.5px] text-ink">
            {contact.source === "event" ? "Contacto del evento" : "Contacto de quien publicó"}
          </p>
          <ContactLinks
            contact={contact.channels}
            message={`Hola! Vi “${event.title}” en Agenda Comunidad`}
            emailSubject={event.title}
          />
        </section>
      ) : null}

      <div className="border-t border-divider pt-2.5 text-xs text-neutral-600">
        {author ? (
          <>
            Publicado por{" "}
            <PersonChip slug={author.slug} name={author.display_name} origen="ficha" fecha={agendaDay} />
          </>
        ) : (
          null
        )}
      </div>

      <EventActions
        occurrenceId={occurrence.id}
        title={event.title}
        startsAt={occurrence.starts_at}
        endsAt={occurrence.ends_at}
        allDay={occurrence.all_day}
        timezone={occurrence.timezone}
        description={event.description_html?.replace(/<[^>]+>/g, " ")}
        location={locationForCalendar}
        canonicalPath={showCanonicalLink ? `/e/${occurrence.id}` : undefined}
        leaveHref={leaveTo}
        leaveLabel={leaveTo ? returnToLabel(leaveTo) : undefined}
      />

      {agendaSlug ? (
        <p className="text-sm text-neutral-500">
          <Link
            href={personAgendaHref(agendaSlug, { fecha: agendaDay })}
            className="hover:text-accent-300"
            onClick={openAgenda(personAgendaHref(agendaSlug, { fecha: agendaDay }))}
          >
            ← Volver a la agenda
          </Link>
        </p>
      ) : null}

      {suspendError ? (
        <p className="text-sm text-red-400" role="alert">
          {suspendError}
        </p>
      ) : null}

      <RecurrenceScopeDialog
        open={suspendOpen}
        title="¿Qué fechas suspendemos?"
        description="Podés dar de baja solo esta fecha, esta y las que siguen, o toda la serie."
        onChoose={suspendDates}
        onClose={() => setSuspendOpen(false)}
      />
    </EventFlyer>
  );
}
