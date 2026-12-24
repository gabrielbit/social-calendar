import { ImageResponse } from "next/og";
import React from "react";
import { venueTypeLabel } from "@agenda/domain";
import { nameInitials } from "@/lib/dates";
import {
  APP_NAME,
  APP_TAGLINE,
  clip,
  eventPlaceLabel,
  eventWhenLabel,
  type EventShareSource,
  type ProfileShareSource,
  type VenueShareSource,
  venueAddress,
} from "@/lib/share-preview";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

const canvas = "#0C0A16";
const ink = "#F4F2FF";
const muted = "#C9C4E0";
const accent = "#9B87F5";

export function appOgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          padding: 72,
          background: "linear-gradient(160deg, #1A1433 0%, #0C0A16 55%, #16132A 100%)",
          color: ink,
        }}
      >
        <div style={{ display: "flex", color: accent, fontSize: 28, letterSpacing: 4 }}>
          PLANES EN COMUNIDAD
        </div>
        <div style={{ display: "flex", marginTop: 18, fontSize: 84, fontWeight: 700, lineHeight: 1 }}>
          {APP_NAME}
        </div>
        <div style={{ display: "flex", marginTop: 24, maxWidth: 900, fontSize: 32, color: muted, lineHeight: 1.3 }}>
          {APP_TAGLINE}
        </div>
      </div>
    ),
    OG_SIZE,
  );
}

export function profileOgImage(profile: ProfileShareSource, image: string | null) {
  const subtitle = profile.is_private
    ? "Perfil privado"
    : [profile.public_location, `@${profile.slug}`].filter(Boolean).join(" · ");
  const bio = profile.is_private
    ? "Solicitá seguirlo para ver sus planes."
    : clip(profile.bio, 120) ?? `Planes que comparte ${profile.display_name}`;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: canvas, color: ink }}>
        <div
          style={{
            width: 630,
            height: 630,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#1A1433",
            overflow: "hidden",
            ...(image
              ? {
                  backgroundImage: `url(${image})`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }
              : {}),
          }}
        >
          {image ? (
            <div style={{ display: "flex", width: 630, height: 630 }} />
          ) : (
            <div style={{ display: "flex", fontSize: 160, color: accent, fontWeight: 700 }}>
              {nameInitials(profile.display_name)}
            </div>
          )}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: 56,
            width: 570,
            height: 630,
          }}
        >
          <div style={{ display: "flex", color: accent, fontSize: 24 }}>{APP_NAME}</div>
          <div style={{ display: "flex", marginTop: 18, fontSize: 56, fontWeight: 700, lineHeight: 1.05 }}>
            {clip(profile.display_name, 42)}
          </div>
          <div style={{ display: "flex", marginTop: 18, fontSize: 26, color: muted }}>{subtitle}</div>
          <div style={{ display: "flex", marginTop: 28, fontSize: 28, color: ink, lineHeight: 1.35 }}>{bio}</div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}

export function eventOgImage(occurrence: EventShareSource, image: string | null) {
  const when = eventWhenLabel(occurrence);
  const place = eventPlaceLabel(occurrence);
  const price = occurrence.event.is_free ? "Gratis" : occurrence.event.price_label;
  const author = occurrence.event.author?.display_name;
  return coverOgImage({
    image,
    kicker: occurrence.cancelled ? "Cancelado · Agenda Social" : APP_NAME,
    title: clip(occurrence.event.title, 70),
    meta: [when, place, price].filter(Boolean).join("  ·  "),
    footer: author ? `de ${author}` : null,
  });
}

export function venueOgImage(venue: VenueShareSource, image: string | null) {
  return coverOgImage({
    image,
    kicker: [APP_NAME, venueTypeLabel(venue.venue_type)].filter(Boolean).join(" · "),
    title: clip(venue.name, 70),
    meta: clip(venueAddress(venue), 90) ?? "",
    footer: clip(venue.bio, 90),
  });
}

type CoverCard = {
  image: string | null;
  kicker: string;
  title: string | null;
  meta: string;
  footer: string | null;
};

function coverOgImage({ image, kicker, title, meta, footer }: CoverCard) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          background: canvas,
          color: ink,
        }}
      >
        {image ? (
          <img
            src={image}
            width={1200}
            height={630}
            style={{ position: "absolute", top: 0, left: 0, objectFit: "cover" }}
          />
        ) : (
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: 1200,
              height: 630,
              display: "flex",
              background: "linear-gradient(160deg, #1A1433 0%, #0C0A16 60%, #16132A 100%)",
            }}
          />
        )}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: 1200,
            height: 630,
            display: "flex",
            background: image
              ? "linear-gradient(to top, rgba(12,10,22,0.94) 0%, rgba(12,10,22,0.55) 48%, rgba(12,10,22,0.2) 100%)"
              : "transparent",
          }}
        />
        <div
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            padding: 56,
            width: "100%",
            height: "100%",
          }}
        >
          <div style={{ display: "flex", color: accent, fontSize: 24 }}>
            {kicker}
          </div>
          <div style={{ display: "flex", marginTop: 14, fontSize: 60, fontWeight: 700, lineHeight: 1.05 }}>
            {title}
          </div>
          <div style={{ display: "flex", marginTop: 18, fontSize: 30, color: muted }}>{meta}</div>
          {footer ? (
            <div style={{ display: "flex", marginTop: 14, fontSize: 24, color: ink }}>{footer}</div>
          ) : null}
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
