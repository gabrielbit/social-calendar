"use client";

import { useState } from "react";
import { Download, Share2 } from "lucide-react";
import { buildIcs, type CalendarEventPayload } from "@agenda/domain";
import { appUrl } from "@/lib/dates";
import { track, type AnalyticsOrigin } from "@/lib/analytics";

type ShareEvent = {
  occurrenceId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
};

type ShareBarProps = {
  title: string;
  path: string;
  events?: ShareEvent[];
  label?: string;
  primary?: boolean;
  origen?: AnalyticsOrigin;
};

export function profileShareUrl(path: string) {
  if (typeof window !== "undefined") {
    return `${window.location.origin}${path.startsWith("/") ? path : `/${path}`}`;
  }
  return appUrl(path);
}

export async function shareProfileLink(title: string, path: string) {
  const url = profileShareUrl(path);
  try {
    if (navigator.share) {
      await navigator.share({ title, url });
      return "shared" as const;
    }
    await navigator.clipboard.writeText(url);
    return "copied" as const;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelled" as const;
    await navigator.clipboard.writeText(url);
    return "copied" as const;
  }
}

export function ShareBar({ title, path, events = [], label = "Compartir", primary = false, origen = "perfil" }: ShareBarProps) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const result = await shareProfileLink(title, path);
    if (result === "cancelled") return;
    track(origen, "compartir", "perfil", { valor: result });
    if (result !== "copied") return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function downloadIcs() {
    if (events.length === 0) return;
    track(origen, "descargar", "ics");
    const vevents = events.map((event) => {
      const payload: CalendarEventPayload = {
        title: event.title,
        startsAt: new Date(event.startsAt),
        endsAt: new Date(event.endsAt),
        allDay: event.allDay,
        timezone: event.timezone,
        url: appUrl(`/e/${event.occurrenceId}`),
      };
      const ics = buildIcs(payload, `${event.occurrenceId}@agenda-comunidad`);
      return ics.match(/BEGIN:VEVENT[\s\S]*END:VEVENT/)?.[0] ?? "";
    });
    const body = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Agenda Comunidad//ES",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      ...vevents.filter(Boolean),
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([body], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/\s+/g, "-").slice(0, 40)}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void share()} className={primary ? "btn-primary" : "btn-secondary"}>
        <Share2 className="size-4" aria-hidden />
        {copied ? "Enlace copiado" : label}
      </button>
      {events.length > 0 ? (
        <button type="button" onClick={downloadIcs} className="btn-secondary">
          <Download className="size-4" aria-hidden />
          ICS
        </button>
      ) : null}
      <span className="sr-only" aria-live="polite">
        {copied ? "Enlace copiado" : ""}
      </span>
    </div>
  );
}
