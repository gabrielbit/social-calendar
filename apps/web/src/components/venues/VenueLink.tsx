"use client";

import type { MouseEvent, ReactNode } from "react";
import { TrackLink } from "@/components/analytics/TrackLink";
import { useEventDetailNavigateAway } from "@/components/events/EventDetailDialog";
import type { AnalyticsOrigin, AnalyticsParams } from "@/lib/analytics";

type VenueLinkProps = {
  slug: string;
  origen: AnalyticsOrigin;
  params?: AnalyticsParams;
  className?: string;
  children: ReactNode;
};

export function VenueLink({ slug, origen, params, className, children }: VenueLinkProps) {
  const navigateAway = useEventDetailNavigateAway();
  const href = `/l/${slug}`;
  function open(event: MouseEvent<HTMLAnchorElement>) {
    event.stopPropagation();
    if (!navigateAway || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigateAway(href);
  }
  return (
    <TrackLink href={href} origen={origen} accion="abrir" objeto="lugar" params={params} onClick={open} className={className}>
      {children}
    </TrackLink>
  );
}
