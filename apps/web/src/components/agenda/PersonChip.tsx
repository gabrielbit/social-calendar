"use client";

import type { MouseEvent } from "react";
import { TrackLink } from "@/components/analytics/TrackLink";
import { useEventDetailNavigateAway } from "@/components/events/EventDetailDialog";
import { nameInitials } from "@/lib/dates";
import { personAgendaHref, type AgendaVista } from "@/lib/person-agenda";
import type { AnalyticsOrigin } from "@/lib/analytics";
import { cn } from "@/lib/utils";

type PersonChipProps = {
  slug: string;
  name: string;
  origen: AnalyticsOrigin;
  fecha?: string;
  vista?: AgendaVista;
  prefix?: string;
  className?: string;
};

export function PersonChip({
  slug,
  name,
  origen,
  fecha,
  vista,
  prefix,
  className,
}: PersonChipProps) {
  const navigateAway = useEventDetailNavigateAway();
  const href = personAgendaHref(slug, { fecha, vista });
  function openAgenda(event: MouseEvent<HTMLAnchorElement>) {
    if (!navigateAway || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigateAway(href);
  }
  return (
    <TrackLink
      href={href}
      origen={origen}
      accion="abrir"
      objeto="agenda"
      onClick={openAgenda}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-surface/60 py-0.5 pl-0.5 pr-2 text-xs text-ink hover:border-accent/40 hover:text-accent",
        className,
      )}
    >
      <span
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-medium text-accent"
        aria-hidden
      >
        {nameInitials(name)}
      </span>
      <span className="truncate">
        {prefix ? `${prefix} ${name}` : name}
      </span>
    </TrackLink>
  );
}
