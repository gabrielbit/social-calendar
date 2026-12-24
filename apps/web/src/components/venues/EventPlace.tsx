import { DirectionsLink } from "@/components/venues/DirectionsLink";
import { VenueLink } from "@/components/venues/VenueLink";
import type { AnalyticsOrigin, AnalyticsParams } from "@/lib/analytics";
import type { EventPlaceFields } from "@/lib/types";

const LINK = "underline decoration-divider underline-offset-4 hover:text-accent-300 hover:decoration-accent-300";

/** Lugar de un evento en las listas: al perfil si lo tiene, al mapa si es una dirección. */
export function EventPlace({
  event,
  origen,
  params,
}: {
  event: EventPlaceFields;
  origen: AnalyticsOrigin;
  params?: AnalyticsParams;
}) {
  const name = event.venue_name;
  const area = event.zone ?? event.city ?? null;
  if (!name) return area;
  if (name === "Online") return name;
  return (
    <>
      {event.venue_slug ? (
        <VenueLink slug={event.venue_slug} origen={origen} params={params} className={LINK}>{name}</VenueLink>
      ) : (
        <DirectionsLink
          place={{
            name,
            address: event.venue_address,
            zone: event.zone,
            city: event.city,
            googlePlaceId: event.venue_google_place_id,
          }}
          origen={origen}
          params={params}
          className={LINK}
        >
          {name}
        </DirectionsLink>
      )}
      {area && area !== name ? ` · ${area}` : null}
    </>
  );
}
