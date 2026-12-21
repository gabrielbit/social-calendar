"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, CalendarPlus, Download, ExternalLink, MessageCircle } from "lucide-react";
import {
  buildGoogleCalendarUrl,
  buildIcs,
  buildWhatsAppShareUrl,
  type CalendarEventPayload,
} from "@agenda/domain";
import { appUrl, eventDayKey, formatEventDate, formatEventTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useEventDetailClose, useEventDetailNavigateAway } from "./EventDetailDialog";
import { track } from "@/lib/analytics";

type EventActionsProps = {
  occurrenceId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  description?: string | null;
  location?: string | null;
  canonicalPath?: string;
  leaveHref?: string | null;
  leaveLabel?: string;
  className?: string;
};

export function EventActions({
  occurrenceId,
  title,
  startsAt,
  endsAt,
  allDay,
  timezone,
  description,
  location,
  canonicalPath,
  leaveHref,
  leaveLabel = "Volver",
  className,
}: EventActionsProps) {
  const close = useEventDetailClose();
  const navigateAway = useEventDetailNavigateAway();
  const router = useRouter();

  const eventUrl = appUrl(canonicalPath ?? `/e/${occurrenceId}`);
  const calendarHref = `/mi-agenda?fecha=${eventDayKey(startsAt, timezone)}`;
  const calendarPayload: CalendarEventPayload = {
    title,
    description: description ?? undefined,
    location: location ?? undefined,
    startsAt: new Date(startsAt),
    endsAt: new Date(endsAt),
    allDay,
    timezone,
    url: eventUrl,
  };
  const googleUrl = buildGoogleCalendarUrl(calendarPayload);
  const whatsappUrl = buildWhatsAppShareUrl({
    name: title,
    dateLabel: formatEventDate(startsAt, timezone, allDay),
    timeLabel: formatEventTime(startsAt, endsAt, timezone, allDay),
    url: eventUrl,
  });

  function downloadIcs() {
    track("ficha", "descargar", "ics", { ocurrencia: occurrenceId });
    const ics = buildIcs(calendarPayload, `${occurrenceId}@agenda-comunidad`);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/\s+/g, "-").slice(0, 40)}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {leaveHref ? (
        <button
          type="button"
          onClick={() => {
            if (navigateAway) navigateAway(leaveHref);
            else router.replace(leaveHref);
          }}
          className="btn-secondary text-sm"
        >
          {leaveLabel}
        </button>
      ) : null}
      {close ? (
        <button type="button" onClick={close} className="btn-secondary text-sm">
          Cerrar
        </button>
      ) : null}
      <Link
        href={calendarHref}
        className="btn-secondary text-sm"
        onClick={(event) => {
          track("ficha", "ver", "calendario", { ocurrencia: occurrenceId });
          if (!navigateAway) return;
          event.preventDefault();
          navigateAway(calendarHref);
        }}
      >
        <CalendarDays className="size-4" aria-hidden />
        Ver en calendario
      </Link>
      <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm" onClick={() => track("ficha", "compartir", "whatsapp", { ocurrencia: occurrenceId })}>
        <MessageCircle className="size-4" aria-hidden />
        WhatsApp
      </a>
      <a href={googleUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm" onClick={() => track("ficha", "agregar", "google", { ocurrencia: occurrenceId })}>
        <CalendarPlus className="size-4" aria-hidden />
        Google
      </a>
      <button type="button" onClick={downloadIcs} className="btn-secondary text-sm">
        <Download className="size-4" aria-hidden />
        ICS
      </button>
      {canonicalPath ? (
        <Link href={canonicalPath} className="btn-secondary text-sm">
          <ExternalLink className="size-4" aria-hidden />
          Enlace canónico
        </Link>
      ) : null}
    </div>
  );
}
