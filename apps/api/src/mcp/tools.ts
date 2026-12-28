import { DEFAULT_TIMEZONE } from "@agenda/domain";
import { z } from "zod";
import { createServiceClient } from "../lib/supabase.js";
import { changeFollow } from "../services/community.js";
import { createEvent, updateEvent } from "../services/events.js";
import { RepostMatchRequiredError } from "../services/event-repost-matches.js";
import { getOwnerProfile } from "../services/profiles.js";
import { asDescriptionHtml, defaultEndsAt, toOffsetDateTime } from "./dates.js";
import { getEventImageUpload, prepareEventImageUpload } from "./image-uploads.js";
import { resolveCoverImage } from "./media.js";
import type { McpScope } from "../oauth/scopes.js";

const OPENAI_FILE_SCHEMA = {
  type: "object",
  properties: {
    download_url: { type: "string" },
    file_id: { type: "string" },
    mime_type: { type: "string" },
    file_name: { type: "string" },
  },
  required: ["download_url", "file_id"],
  additionalProperties: false,
} as const;

const IMAGE_FILE_META = { "openai/fileParams": ["image"] };

export type McpToolDefinition = {
  name: string;
  description: string;
  scope: McpScope;
  inputSchema: Record<string, unknown>;
  meta?: Record<string, unknown>;
};

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "get_my_profile",
    description: "Devuelve el perfil de la persona autenticada: nombre, usuario, privacidad y zona.",
    scope: "people:read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_events",
    description:
      "Lista planes visibles. Por defecto muestra los próximos de tu red y los tuyos. Usá mine=true para ver solo los propios, incluidos borradores y privados.",
    scope: "events:read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texto a buscar en el título" },
        from: { type: "string", description: "Inicio del rango ISO 8601" },
        to: { type: "string", description: "Fin del rango ISO 8601" },
        mine: { type: "boolean", description: "Si es true, solo planes propios" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_event",
    description: "Lee un plan por eventId o por occurrenceId, con fechas, lugar, visibilidad e imagen.",
    scope: "events:read",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string" },
        occurrenceId: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "prepare_event_image_upload",
    description:
      "Crea un enlace de un solo uso para que la persona suba la imagen del plan desde el navegador. Usalo cuando no haya una URL https pública ni un archivo de ChatGPT. No pidas ni pegues la imagen en base64: el modelo la corta y queda rota o a medias. Devolvé uploadUrl a la persona y después consultá get_event_image_upload.",
    scope: "events:write",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_event_image_upload",
    description:
      "Consulta si la persona ya subió la imagen del enlace. Cuando status=uploaded, usá coverImageUrl o uploadId al crear o editar el plan.",
    scope: "events:write",
    inputSchema: {
      type: "object",
      properties: {
        uploadId: { type: "string", description: "ID devuelto por prepare_event_image_upload" },
      },
      required: ["uploadId"],
      additionalProperties: false,
    },
  },
  {
    name: "upload_event_image",
    description:
      "Guarda una imagen de plan y devuelve coverImageUrl. En ChatGPT pasá el archivo adjunto en image. Si hay una URL https pública, usá imageUrl. Si la persona adjuntó la foto en el chat y no hay URL, llamá antes a prepare_event_image_upload y después pasá uploadId. No uses imageBase64 para fotos: llega incompleta.",
    scope: "events:write",
    meta: IMAGE_FILE_META,
    inputSchema: {
      type: "object",
      properties: {
        image: OPENAI_FILE_SCHEMA,
        imageUrl: { type: "string", description: "URL https pública de la imagen" },
        uploadId: { type: "string", description: "Subida ya completada con prepare_event_image_upload" },
        imageBase64: {
          type: "string",
          description: "Solo para una imagen mínima generada en el acto. No uses esto con fotos adjuntas.",
        },
        imageMimeType: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "create_event",
    description:
      "Crea un plan publicado. Pedí título, inicio y lugar (o locationMode=online). Para la portada usá image (archivo de ChatGPT), imageUrl https, uploadId de una subida ya hecha o coverImageUrl. No pegues fotos en imageBase64. Si no mandás fin, dura 2 horas. Si hay un original vigente parecido, no crea ni repostea: devuelve coincidencias para que la persona elija difundir o publicar como otro evento. Mandá independent=true solo si confirma que es otro evento.",
    scope: "events:write",
    meta: IMAGE_FILE_META,
    inputSchema: {
      type: "object",
      properties: {
        image: OPENAI_FILE_SCHEMA,
        uploadId: { type: "string" },
        title: { type: "string" },
        startsAt: { type: "string", description: "Inicio ISO 8601 o fecha local" },
        endsAt: { type: "string" },
        allDay: { type: "boolean" },
        timezone: { type: "string" },
        locationLabel: { type: "string" },
        locationMode: { type: "string", enum: ["physical", "online", "hybrid"] },
        onlineUrl: { type: "string" },
        description: { type: "string" },
        visibility: { type: "string", enum: ["private", "shared", "public"] },
        rrule: { type: "string", description: "Recurrencia iCal. Ejemplos: FREQ=WEEKLY;BYDAY=TH, FREQ=WEEKLY;COUNT=8, FREQ=WEEKLY;UNTIL=20261226T235959Z" },
        coverImageUrl: { type: "string" },
        imageUrl: { type: "string" },
        imageBase64: {
          type: "string",
          description: "No uses esto con fotos adjuntas. Preferí image, imageUrl o uploadId.",
        },
        imageMimeType: { type: "string" },
        isFree: { type: "boolean" },
        priceLabel: { type: "string" },
        siteUrl: { type: "string" },
        ticketsUrl: { type: "string" },
        independent: {
          type: "boolean",
          description: "true solo si la persona confirmó que es otro evento y no un original para difundir.",
        },
      },
      required: ["title", "startsAt"],
      additionalProperties: false,
    },
  },
  {
    name: "update_event",
    description:
      "Edita un plan propio. Mandá eventId y solo los campos que cambian. Para reemplazar la imagen usá image (archivo de ChatGPT), imageUrl https, uploadId o coverImageUrl. No pegues fotos en imageBase64.",
    scope: "events:write",
    meta: IMAGE_FILE_META,
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string" },
        image: OPENAI_FILE_SCHEMA,
        uploadId: { type: "string" },
        title: { type: "string" },
        startsAt: { type: "string" },
        endsAt: { type: "string" },
        allDay: { type: "boolean" },
        timezone: { type: "string" },
        locationLabel: { type: "string" },
        locationMode: { type: "string", enum: ["physical", "online", "hybrid"] },
        onlineUrl: { type: "string" },
        description: { type: "string" },
        visibility: { type: "string", enum: ["private", "shared", "public"] },
        rrule: { type: ["string", "null"], description: "Nueva recurrencia iCal, o null para dejar de repetir. Para cortar una serie sin borrarla usá UNTIL o COUNT." },
        coverImageUrl: { type: ["string", "null"] },
        imageUrl: { type: "string" },
        imageBase64: {
          type: "string",
          description: "No uses esto con fotos adjuntas. Preferí image, imageUrl o uploadId.",
        },
        imageMimeType: { type: "string" },
        isFree: { type: "boolean" },
        priceLabel: { type: "string" },
        siteUrl: { type: "string" },
        ticketsUrl: { type: "string" },
        editorialStatus: { type: "string", enum: ["draft", "published", "cancelled"] },
      },
      required: ["eventId"],
      additionalProperties: false,
    },
  },
  {
    name: "search_people",
    description: "Busca perfiles por nombre o usuario para seguirlos.",
    scope: "people:read",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_following",
    description: "Lista los perfiles que la persona autenticada ya sigue.",
    scope: "people:read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "follow_person",
    description: "Sigue a un perfil por profileId o slug. Si el perfil es privado, queda una solicitud pendiente.",
    scope: "people:write",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        slug: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "unfollow_person",
    description: "Deja de seguir a un perfil por profileId o slug.",
    scope: "people:write",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        slug: { type: "string" },
      },
      additionalProperties: false,
    },
  },
];

export function requiredScopeForTool(name: string): McpScope {
  const tool = MCP_TOOLS.find((item) => item.name === name);
  if (!tool) throw new Error(`Tool desconocida: ${name}`);
  return tool.scope;
}

async function canReadProfile(viewerId: string, profileId: string) {
  const db = createServiceClient();
  const { data: profile } = await db
    .from("profiles")
    .select("id, is_private, deleted_at")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile || profile.deleted_at) return false;
  if (!profile.is_private || profile.id === viewerId) return true;
  const { data: follow } = await db
    .from("follows")
    .select("follower_id")
    .eq("follower_id", viewerId)
    .eq("following_id", profileId)
    .maybeSingle();
  return Boolean(follow);
}

async function publisherFor(userId: string) {
  const profile = await getOwnerProfile(userId);
  if (!profile) throw new Error("Completá tu perfil antes de publicar");
  return {
    id: profile.id,
    name: profile.displayName,
    slug: profile.slug,
    isPrivate: Boolean(profile.isPrivate),
    confirmed: true as const,
  };
}

async function resolveProfileId(input: { profileId?: string; slug?: string }) {
  if (input.profileId) return z.string().uuid().parse(input.profileId);
  if (!input.slug?.trim()) throw new Error("Indicá profileId o slug");
  const db = createServiceClient();
  const slug = input.slug.trim().toLowerCase().replace(/^@/, "");
  const { data } = await db.from("profiles_public").select("id").eq("slug", slug).maybeSingle();
  if (data) return String(data.id);
  const { data: matches } = await db.rpc("search_people", { p_query: slug });
  if (matches?.length === 1) return String(matches[0].id);
  if ((matches?.length ?? 0) > 1) {
    throw new Error(
      `Hay varios perfiles para "${input.slug}": ${matches
        .map((row: { slug: string; display_name: string }) => `${row.display_name} (@${row.slug})`)
        .join(", ")}`,
    );
  }
  throw new Error("No encontré ese perfil");
}

function eventUrl(occurrenceId: string) {
  return `/e/${occurrenceId}`;
}

function coverImageInput(args: Record<string, unknown>) {
  return {
    coverImageUrl: typeof args.coverImageUrl === "string" ? args.coverImageUrl : undefined,
    imageUrl: typeof args.imageUrl === "string" ? args.imageUrl : undefined,
    imageBase64: typeof args.imageBase64 === "string" ? args.imageBase64 : undefined,
    imageMimeType: typeof args.imageMimeType === "string" ? args.imageMimeType : undefined,
    uploadId: typeof args.uploadId === "string" ? args.uploadId : undefined,
    image: args.image,
  };
}

function first<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

async function loadVisibleEvent(userId: string, eventId: string) {
  const db = createServiceClient();
  const { data: event, error } = await db
    .from("events")
    .select("*, profiles!events_author_id_fkey(id, slug, display_name, is_private, deleted_at), venues(name, address, zone)")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!event) throw new Error("Plan no encontrado");
  const authorId = String(event.author_id);
  if (authorId !== userId) {
    if (event.editorial_status !== "published" || event.visibility === "private") {
      throw new Error("Plan no encontrado");
    }
    if (!(await canReadProfile(userId, authorId))) throw new Error("Plan no encontrado");
  }
  return event;
}

function mapEventForAgent(event: Record<string, unknown>, occurrences: Array<Record<string, unknown>>) {
  const profile = first(event.profiles as { slug?: string; display_name?: string } | { slug?: string; display_name?: string }[] | null);
  const venue = first(event.venues as { name?: string; address?: string; zone?: string } | { name?: string; address?: string; zone?: string }[] | null);
  return {
    eventId: event.id,
    title: event.title,
    descriptionHtml: event.description_html,
    visibility: event.visibility,
    editorialStatus: event.editorial_status,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    allDay: event.all_day,
    timezone: event.timezone,
    rrule: event.rrule,
    locationMode: event.location_mode,
    locationLabel: venue?.address || venue?.name || null,
    onlineUrl: event.online_url,
    coverImageUrl: event.cover_image_url,
    isFree: event.is_free,
    priceLabel: event.price_label,
    author: profile ? { slug: profile.slug, name: profile.display_name } : null,
    occurrences: occurrences.map((row) => ({
      occurrenceId: row.id,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      cancelled: row.cancelled,
      path: eventUrl(String(row.id)),
    })),
  };
}

export async function executeMcpTool(name: string, args: Record<string, unknown>, userId: string) {
  const db = createServiceClient();

  if (name === "get_my_profile") {
    const profile = await getOwnerProfile(userId);
    if (!profile) throw new Error("Todavía no hay un perfil");
    return {
      id: profile.id,
      name: profile.displayName,
      slug: profile.slug,
      bio: profile.bio,
      isPrivate: profile.isPrivate,
      location: profile.publicLocation,
      path: `/a/${profile.slug}`,
    };
  }

  if (name === "list_events") {
    const timezone = DEFAULT_TIMEZONE;
    const from = args.from ? toOffsetDateTime(String(args.from), timezone) : new Date().toISOString();
    const to = args.to
      ? toOffsetDateTime(String(args.to), timezone, true)
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
    const limit = Math.min(50, Math.max(1, Number(args.limit ?? 20)));
    const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
    const mine = Boolean(args.mine);

    let request = db
      .from("event_occurrences")
      .select(
        "id, starts_at, ends_at, all_day, timezone, cancelled, events!inner(id, title, author_id, visibility, editorial_status, deleted_at, cover_image_url, location_mode, rrule, venues(name, zone), profiles!events_author_id_fkey(slug, display_name, is_private))",
      )
      .eq("cancelled", false)
      .gt("ends_at", from)
      .lte("starts_at", to)
      .is("events.deleted_at", null)
      .order("starts_at")
      .limit(limit * 3);

    if (mine) request = request.eq("events.author_id", userId);
    const { data, error } = await request;
    if (error) throw new Error(error.message);

    const visible = [];
    for (const row of data ?? []) {
      const event = first(row.events as Record<string, unknown> | Record<string, unknown>[]);
      if (!event) continue;
      const authorId = String(event.author_id);
      if (query && !String(event.title).toLowerCase().includes(query)) continue;
      if (mine) {
        visible.push(row);
      } else if (authorId === userId) {
        visible.push(row);
      } else if (
        event.editorial_status === "published" &&
        event.visibility !== "private" &&
        (await canReadProfile(userId, authorId))
      ) {
        visible.push(row);
      }
      if (visible.length >= limit) break;
    }

    return {
      events: visible.map((row) => {
        const event = first(row.events as Record<string, unknown> | Record<string, unknown>[]) ?? {};
        const profile = first(event.profiles as { slug?: string; display_name?: string } | { slug?: string; display_name?: string }[] | null);
        const venue = first(event.venues as { name?: string; zone?: string } | { name?: string; zone?: string }[] | null);
        return {
          occurrenceId: row.id,
          eventId: event.id,
          title: event.title,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          allDay: row.all_day,
          location: venue?.name ?? (event.location_mode === "online" ? "Online" : null),
          coverImageUrl: event.cover_image_url,
          rrule: event.rrule,
          author: profile ? { slug: profile.slug, name: profile.display_name } : null,
          mine: event.author_id === userId,
          path: eventUrl(String(row.id)),
        };
      }),
    };
  }

  if (name === "get_event") {
    let eventId = typeof args.eventId === "string" ? args.eventId : "";
    if (!eventId && typeof args.occurrenceId === "string") {
      const { data } = await db
        .from("event_occurrences")
        .select("event_id")
        .eq("id", args.occurrenceId)
        .maybeSingle();
      eventId = data?.event_id ? String(data.event_id) : "";
    }
    if (!eventId) throw new Error("Indicá eventId u occurrenceId");
    const event = await loadVisibleEvent(userId, eventId);
    const { data: occurrences } = await db
      .from("event_occurrences")
      .select("id, starts_at, ends_at, cancelled")
      .eq("event_id", eventId)
      .order("starts_at")
      .limit(20);
    return mapEventForAgent(event as Record<string, unknown>, (occurrences ?? []) as Array<Record<string, unknown>>);
  }

  if (name === "prepare_event_image_upload") {
    return prepareEventImageUpload(userId);
  }

  if (name === "get_event_image_upload") {
    if (typeof args.uploadId !== "string" || !args.uploadId) throw new Error("Indicá uploadId");
    return getEventImageUpload(userId, args.uploadId);
  }

  if (name === "upload_event_image") {
    const coverImageUrl = await resolveCoverImage(userId, coverImageInput(args));
    if (!coverImageUrl) {
      throw new Error(
        "Pasá image (archivo de ChatGPT), imageUrl, uploadId o imageBase64. Si la foto está adjunta en el chat, usá prepare_event_image_upload.",
      );
    }
    return { coverImageUrl };
  }

  if (name === "create_event") {
    const publisher = await publisherFor(userId);
    const timezone = typeof args.timezone === "string" && args.timezone ? args.timezone : DEFAULT_TIMEZONE;
    const allDay = Boolean(args.allDay);
    const startsAt = toOffsetDateTime(String(args.startsAt ?? ""), timezone, false);
    const endsAt = args.endsAt
      ? toOffsetDateTime(String(args.endsAt), timezone, allDay)
      : defaultEndsAt(startsAt, allDay);
    const locationMode =
      args.locationMode === "online" || args.locationMode === "hybrid" || args.locationMode === "physical"
        ? args.locationMode
        : args.onlineUrl
          ? "online"
          : "physical";
    const coverImageUrl = await resolveCoverImage(userId, coverImageInput(args));
    let result;
    try {
      result = await createEvent(
        userId,
        {
          title: String(args.title ?? ""),
          startsAt,
          endsAt,
          allDay,
          timezone,
          locationMode,
          locationLabel: typeof args.locationLabel === "string" ? args.locationLabel : undefined,
          onlineUrl: typeof args.onlineUrl === "string" ? args.onlineUrl : undefined,
          descriptionHtml: asDescriptionHtml(typeof args.description === "string" ? args.description : undefined),
          visibility:
            args.visibility === "private" || args.visibility === "shared" || args.visibility === "public"
              ? args.visibility
              : publisher.isPrivate
                ? "shared"
                : "public",
          rrule: typeof args.rrule === "string" ? args.rrule : undefined,
          coverImageUrl,
          isFree: Boolean(args.isFree),
          priceLabel: typeof args.priceLabel === "string" ? args.priceLabel : undefined,
          siteUrl: typeof args.siteUrl === "string" ? args.siteUrl : undefined,
          ticketsUrl: typeof args.ticketsUrl === "string" ? args.ticketsUrl : undefined,
          editorialStatus: "published",
          language: "es",
          galleryUrls: [],
          tagSlugs: [],
          linkedBirthday: false,
        },
        publisher,
        { independent: args.independent === true },
      );
    } catch (error) {
      if (error instanceof RepostMatchRequiredError) {
        return {
          created: false,
          reposted: false,
          needsConfirmation: true,
          message:
            "Hay planes vigentes que se pueden difundir. No se creó ni se reposteó nada. Preguntale a la persona si quiere sumarse a la difusión del original o publicar como otro evento.",
          matches: error.matches,
        };
      }
      throw error;
    }
    const occurrence = result.occurrences[0];
    return {
      ...result.event,
      occurrenceId: occurrence?.id ?? null,
      path: occurrence ? eventUrl(occurrence.id) : null,
    };
  }

  if (name === "update_event") {
    const eventId = z.string().uuid().parse(args.eventId);
    const publisher = await publisherFor(userId);
    const timezone = typeof args.timezone === "string" && args.timezone ? args.timezone : DEFAULT_TIMEZONE;
    const patch: Record<string, unknown> = {};
    if (typeof args.title === "string") patch.title = args.title;
    if (typeof args.startsAt === "string") patch.startsAt = toOffsetDateTime(args.startsAt, timezone);
    if (typeof args.endsAt === "string") patch.endsAt = toOffsetDateTime(args.endsAt, timezone, Boolean(args.allDay));
    if (typeof args.allDay === "boolean") patch.allDay = args.allDay;
    if (typeof args.timezone === "string") patch.timezone = args.timezone;
    if (typeof args.locationLabel === "string") patch.locationLabel = args.locationLabel;
    if (args.locationMode === "online" || args.locationMode === "hybrid" || args.locationMode === "physical") {
      patch.locationMode = args.locationMode;
    }
    if (typeof args.onlineUrl === "string") patch.onlineUrl = args.onlineUrl;
    if (typeof args.description === "string") patch.descriptionHtml = asDescriptionHtml(args.description);
    if (args.visibility === "private" || args.visibility === "shared" || args.visibility === "public") {
      patch.visibility = args.visibility;
      patch.publisher = publisher;
    }
    if (args.rrule === null || typeof args.rrule === "string") patch.rrule = args.rrule;
    if (typeof args.isFree === "boolean") patch.isFree = args.isFree;
    if (typeof args.priceLabel === "string") patch.priceLabel = args.priceLabel;
    if (typeof args.siteUrl === "string") patch.siteUrl = args.siteUrl;
    if (typeof args.ticketsUrl === "string") patch.ticketsUrl = args.ticketsUrl;
    if (args.editorialStatus === "draft" || args.editorialStatus === "published" || args.editorialStatus === "cancelled") {
      patch.editorialStatus = args.editorialStatus;
      if (args.editorialStatus === "published") patch.publisher = publisher;
    }
    const coverImageUrl = await resolveCoverImage(userId, coverImageInput(args));
    if (coverImageUrl !== undefined) patch.coverImageUrl = coverImageUrl;
    if (args.coverImageUrl === null) patch.coverImageUrl = null;
    const result = await updateEvent(userId, eventId, patch);
    const occurrence = result.occurrences[0];
    return {
      ...result.event,
      occurrenceId: occurrence?.id ?? null,
      path: occurrence ? eventUrl(occurrence.id) : null,
    };
  }

  if (name === "search_people") {
    const query = String(args.query ?? "").trim();
    if (!query) throw new Error("Escribí un nombre o usuario");
    const { data, error } = await db.rpc("search_people", { p_query: query });
    if (error) throw new Error(error.message);
    const people = [];
    for (const row of data ?? []) {
      const { data: follow } = await db
        .from("follows")
        .select("follower_id")
        .eq("follower_id", userId)
        .eq("following_id", row.id)
        .maybeSingle();
      const { data: pending } = await db
        .from("follow_requests")
        .select("follower_id")
        .eq("follower_id", userId)
        .eq("following_id", row.id)
        .maybeSingle();
      people.push({
        id: row.id,
        slug: row.slug,
        name: row.display_name,
        isPrivate: row.is_private,
        following: Boolean(follow),
        pending: Boolean(pending),
        path: `/a/${row.slug}`,
      });
    }
    return { people };
  }

  if (name === "list_following") {
    const { data, error } = await db
      .from("follows")
      .select("following_id, profiles:profiles!following_id(id, slug, display_name, is_private)")
      .eq("follower_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return {
      people: (data ?? []).map((row) => {
        const profile = first(
          row.profiles as
            | { id?: string; slug?: string; display_name?: string; is_private?: boolean }
            | { id?: string; slug?: string; display_name?: string; is_private?: boolean }[]
            | null,
        );
        return {
          id: profile?.id ?? row.following_id,
          slug: profile?.slug,
          name: profile?.display_name,
          isPrivate: profile?.is_private ?? false,
          path: profile?.slug ? `/a/${profile.slug}` : null,
        };
      }),
    };
  }

  if (name === "follow_person" || name === "unfollow_person") {
    const profileId = await resolveProfileId({
      profileId: typeof args.profileId === "string" ? args.profileId : undefined,
      slug: typeof args.slug === "string" ? args.slug : undefined,
    });
    return changeFollow(userId, profileId, name === "follow_person" ? "follow" : "unfollow");
  }

  throw new Error(`Tool desconocida: ${name}`);
}
