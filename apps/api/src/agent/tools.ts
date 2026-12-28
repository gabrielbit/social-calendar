import type Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_TIMEZONE } from "@agenda/domain";
import { z } from "zod";
import { createServiceClient } from "../lib/supabase.js";
import { asDescriptionHtml, toOffsetDateTime } from "../mcp/dates.js";
import { executeMcpTool } from "../mcp/tools.js";
import { publisherConfirmation } from "../services/event-editor.js";
import { updateEvent, type UpdateEventInput } from "../services/events.js";
import { checkRateLimit } from "../services/moderation.js";
import { getOwnerProfile } from "../services/profiles.js";
import { searchEvents } from "../services/search.js";
import { loadOwnOccurrence, proposeDelete } from "./deletion.js";
import { ownMediaPath } from "./images.js";

export type EventCard = {
  kind: "event";
  action: "found" | "created" | "updated";
  eventId: string;
  occurrenceId: string;
  title: string;
  startsAt: string;
  allDay: boolean;
  timezone: string;
  place: string | null;
  path: string;
};

export type DeleteCard = {
  kind: "delete";
  actionId: string;
  title: string;
  startsAt: string;
  allDay: boolean;
  timezone: string;
  scope: "this" | "following" | "all";
  repeats: boolean;
  outcome: "deleted" | "cancelled";
  status: "pending" | "running" | "done" | "dismissed" | "expired";
};

export type AgentCard = EventCard | DeleteCard;

export type ToolContext = {
  userId: string;
  jwt: string;
  threadId: string;
  timezone: string;
};

export type ToolOutcome = {
  result: unknown;
  /** Se muestran siempre: algo cambió o espera confirmación. */
  cards?: AgentCard[];
  /** Se muestran solo si la respuesta los menciona. */
  found?: EventCard[];
  changed?: boolean;
};

const Id = z.string().uuid("Id inválido: usá el que devolvió una búsqueda");
const When = z.string().min(8).max(40);
const Scope = z.enum(["this", "following", "all"]);
const Link = z.string().url().max(2000);

const EventFields = {
  endsAt: When.optional(),
  allDay: z.boolean().optional(),
  timezone: z.string().max(80).optional(),
  locationLabel: z.string().max(300).optional(),
  locationMode: z.enum(["physical", "online", "hybrid"]).optional(),
  onlineUrl: Link.optional(),
  description: z.string().max(20_000).optional(),
  visibility: z.enum(["private", "shared", "public"]).optional(),
  isFree: z.boolean().optional(),
  priceLabel: z.string().max(120).optional(),
  siteUrl: Link.optional(),
  ticketsUrl: Link.optional(),
};

const Inputs = {
  search_events: z.object({
    query: z.string().max(200).optional(),
    from: When.optional(),
    to: When.optional(),
    zone: z.string().max(120).optional(),
    limit: z.number().int().min(1).max(20).optional(),
  }),
  list_my_events: z.object({
    query: z.string().max(200).optional(),
    from: When.optional(),
    to: When.optional(),
    limit: z.number().int().min(1).max(30).optional(),
  }),
  get_event: z.object({ occurrenceId: Id }),
  create_event: z.object({
    title: z.string().trim().min(1).max(200),
    startsAt: When,
    ...EventFields,
    rrule: z.string().max(500).optional(),
    coverImageUrl: Link.optional(),
    independent: z.boolean().optional(),
  }),
  update_event: z.object({
    occurrenceId: Id,
    scope: Scope.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    startsAt: When.optional(),
    ...EventFields,
    rrule: z.string().max(500).nullable().optional(),
    coverImageUrl: Link.nullable().optional(),
  }),
  delete_event: z.object({ occurrenceId: Id, scope: Scope.optional() }),
};

export type AgentToolName = keyof typeof Inputs;

const text = (description?: string) => ({ type: "string" as const, ...(description ? { description } : {}) });
const SCOPE_SCHEMA = {
  type: "string" as const,
  enum: ["this", "following", "all"],
  description: "Obligatorio si el evento se repite: solo esa fecha, esa y las siguientes, o todas.",
};
const FIELD_SCHEMA = {
  endsAt: text("Fin, hora local. Si falta al crear, dura 2 horas."),
  allDay: { type: "boolean" as const },
  timezone: text("Zona IANA. Solo si el evento es en otra zona que la de la persona."),
  locationLabel: text("Lugar o dirección, como lo dijo la persona o el flyer."),
  locationMode: { type: "string" as const, enum: ["physical", "online", "hybrid"] },
  onlineUrl: text(),
  description: text("Texto de la descripción."),
  visibility: {
    type: "string" as const,
    enum: ["private", "shared", "public"],
    description: "private: solo la persona. shared: su red. public: todos.",
  },
  isFree: { type: "boolean" as const },
  priceLabel: text("Precio como texto, por ejemplo $8.000."),
  siteUrl: text(),
  ticketsUrl: text(),
};

export const AGENT_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "search_events",
    description:
      "Busca eventos que la persona puede ver, de su red y públicos, por relevancia. Sirve para encontrar planes a los que ir. query busca por tema, artista, estilo o lugar: no pongas fechas ahí, usá from y to. Sin query devuelve lo que hay en ese rango.",
    input_schema: {
      type: "object",
      properties: {
        query: text(),
        from: text("Inicio del rango, hora local. Por defecto, ahora."),
        to: text("Fin del rango, hora local. Con solo fecha incluye todo ese día."),
        zone: text("Barrio o zona"),
        limit: { type: "integer", description: "De 1 a 20. Por defecto 10." },
      },
    },
  },
  {
    name: "list_my_events",
    description:
      "Lista los eventos creados por la persona, incluidos borradores y privados. Usala para ubicar el evento a editar o borrar. query filtra por título. Para eventos pasados mandá from.",
    input_schema: {
      type: "object",
      properties: {
        query: text(),
        from: text("Por defecto, ahora."),
        to: text(),
        limit: { type: "integer", description: "De 1 a 30. Por defecto 15." },
      },
    },
  },
  {
    name: "get_event",
    description: "Lee el detalle de un evento: descripción, lugar, precio, links, repetición y próximas fechas.",
    input_schema: { type: "object", properties: { occurrenceId: text() }, required: ["occurrenceId"] },
  },
  {
    name: "create_event",
    description:
      "Crea y publica un evento de la persona. Necesita título, inicio y lugar, o locationMode=online. Si ya existe uno parecido no crea nada y devuelve las coincidencias.",
    input_schema: {
      type: "object",
      properties: {
        title: text(),
        startsAt: text("Inicio, hora local. Ejemplo: 2026-12-20T21:00"),
        ...FIELD_SCHEMA,
        rrule: text("Repetición iCal. Ejemplos: FREQ=WEEKLY;BYDAY=TH o FREQ=WEEKLY;COUNT=8"),
        coverImageUrl: text("Solo una de las imágenes que adjuntó la persona."),
        independent: {
          type: "boolean",
          description: "true solo si la persona confirmó que es otro evento y no una de las coincidencias.",
        },
      },
      required: ["title", "startsAt"],
    },
  },
  {
    name: "update_event",
    description:
      "Edita un evento propio. Mandá solo los campos que cambian. Si cambiás el inicio sin mandar fin, conserva la duración.",
    input_schema: {
      type: "object",
      properties: {
        occurrenceId: text("La fecha del evento que se edita."),
        scope: SCOPE_SCHEMA,
        title: text(),
        startsAt: text("Nuevo inicio de esa fecha, hora local."),
        ...FIELD_SCHEMA,
        rrule: { type: ["string", "null"], description: "Nueva repetición iCal, o null para que deje de repetirse." },
        coverImageUrl: { type: ["string", "null"], description: "Una imagen que adjuntó la persona, o null para quitarla." },
      },
      required: ["occurrenceId"],
    },
  },
  {
    name: "delete_event",
    description:
      "Pide borrar un evento propio. No lo borra: le muestra a la persona un botón para confirmar. Si otras personas ya se sumaron, al confirmar se cancela en vez de borrarse.",
    input_schema: {
      type: "object",
      properties: { occurrenceId: text(), scope: SCOPE_SCHEMA },
      required: ["occurrenceId"],
    },
  },
];

const LABELS: Record<AgentToolName, string> = {
  search_events: "Buscando eventos",
  list_my_events: "Mirando tus eventos",
  get_event: "Leyendo el evento",
  create_event: "Creando el evento",
  update_event: "Guardando los cambios",
  delete_event: "Preparando el borrado",
};

export function toolLabel(name: string): string {
  return LABELS[name as AgentToolName] ?? "Trabajando";
}

function first<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

function likeText(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function requireOwnImage(url: string | null | undefined, userId: string) {
  if (url && !ownMediaPath(url, userId)) {
    throw new Error("coverImageUrl tiene que ser una imagen que adjuntó la persona");
  }
}

async function search(input: z.infer<(typeof Inputs)["search_events"]>, ctx: ToolContext): Promise<ToolOutcome> {
  const found = await searchEvents({
    query: input.query,
    from: input.from ? toOffsetDateTime(input.from, ctx.timezone) : undefined,
    to: input.to ? toOffsetDateTime(input.to, ctx.timezone, true) : undefined,
    zone: input.zone,
    timezone: ctx.timezone,
    limit: input.limit ?? 10,
    jwt: ctx.jwt,
  });
  return {
    result: {
      events: found.results.map((hit) => ({
        occurrenceId: hit.occurrenceId,
        title: hit.title,
        startsAt: localTime(hit.startsAt, hit.timezone),
        allDay: hit.allDay,
        place: hit.venueName,
        zone: hit.zone,
        tags: hit.tagSlugs,
        author: hit.authorName,
        personal: hit.memoryLabel,
        path: `/e/${hit.occurrenceId}`,
      })),
    },
    found: found.results.map((hit) => ({
      kind: "event",
      action: "found",
      eventId: hit.eventId,
      occurrenceId: hit.occurrenceId,
      title: hit.title,
      startsAt: hit.startsAt,
      allDay: hit.allDay,
      timezone: hit.timezone,
      place: hit.venueName,
      path: `/e/${hit.occurrenceId}`,
    })),
  };
}

/** El modelo lee horas locales: con UTC se equivoca de día. */
function localTime(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso)).replace(" ", "T");
}

async function listMine(input: z.infer<(typeof Inputs)["list_my_events"]>, ctx: ToolContext): Promise<ToolOutcome> {
  let request = createServiceClient()
    .from("event_occurrences")
    .select(
      "id, starts_at, all_day, timezone, events!inner(id, title, rrule, visibility, editorial_status, location_mode, author_id, deleted_at, venues(name))",
    )
    .eq("events.author_id", ctx.userId)
    .is("events.deleted_at", null)
    .neq("events.editorial_status", "cancelled")
    .eq("cancelled", false)
    .gt("ends_at", input.from ? toOffsetDateTime(input.from, ctx.timezone) : new Date().toISOString())
    .order("starts_at")
    .limit(input.limit ?? 15);
  if (input.to) request = request.lte("starts_at", toOffsetDateTime(input.to, ctx.timezone, true));
  if (input.query?.trim()) {
    request = request.ilike("events.title", `%${likeText(input.query.trim())}%`);
  }
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((row) => {
    const event = first(row.events as unknown as Record<string, unknown> | Record<string, unknown>[]) ?? {};
    const venue = first(event.venues as { name?: string } | { name?: string }[] | null);
    const timezone = String(row.timezone);
    const card: EventCard = {
      kind: "event",
      action: "found",
      eventId: String(event.id),
      occurrenceId: String(row.id),
      title: String(event.title),
      startsAt: String(row.starts_at),
      allDay: Boolean(row.all_day),
      timezone,
      place: event.location_mode === "online" ? "Online" : (venue?.name ?? null),
      path: `/e/${row.id}`,
    };
    return { card, repeats: Boolean(event.rrule), visibility: event.visibility, status: event.editorial_status };
  });
  return {
    result: {
      events: rows.map(({ card, repeats, visibility, status }) => ({
        occurrenceId: card.occurrenceId,
        title: card.title,
        startsAt: localTime(card.startsAt, card.timezone),
        allDay: card.allDay,
        place: card.place,
        repeats,
        visibility,
        status,
        path: card.path,
      })),
    },
    found: rows.map(({ card }) => card),
  };
}

function savedCard(
  action: "created" | "updated",
  event: { id: string; title: string },
  occurrence: { id: string; startsAt: string; allDay: boolean; timezone: string },
  place: string | null,
): EventCard {
  return {
    kind: "event",
    action,
    eventId: event.id,
    occurrenceId: occurrence.id,
    title: event.title,
    startsAt: occurrence.startsAt,
    allDay: occurrence.allDay,
    timezone: occurrence.timezone,
    place,
    path: `/e/${occurrence.id}`,
  };
}

/** El control de repetidos de la app mira eventos ajenos. Acá se evita crear dos veces el propio. */
async function ownDuplicate(title: string, startsAt: string, userId: string) {
  const { data, error } = await createServiceClient()
    .from("event_occurrences")
    .select("id, events!inner(title, author_id, deleted_at, editorial_status)")
    .eq("events.author_id", userId)
    .is("events.deleted_at", null)
    .neq("events.editorial_status", "cancelled")
    .ilike("events.title", likeText(title))
    .eq("cancelled", false)
    .eq("starts_at", startsAt)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? String(data.id) : null;
}

async function create(input: z.infer<(typeof Inputs)["create_event"]>, ctx: ToolContext): Promise<ToolOutcome> {
  requireOwnImage(input.coverImageUrl, ctx.userId);
  if (!input.independent) {
    const startsAt = toOffsetDateTime(input.startsAt, input.timezone ?? ctx.timezone);
    const mine = await ownDuplicate(input.title, startsAt, ctx.userId);
    if (mine) {
      return {
        result: {
          created: false,
          needsConfirmation: true,
          reason: "La persona ya tiene un evento propio con ese título y horario",
          matches: [{ occurrenceId: mine, title: input.title, path: `/e/${mine}` }],
        },
      };
    }
  }
  await checkRateLimit(ctx.userId, "create_event");
  const profile = await getOwnerProfile(ctx.userId);
  // Misma alta que el MCP: fechas, duplicados, publicador y validaciones.
  const saved = (await executeMcpTool(
    "create_event",
    {
      ...input,
      timezone: input.timezone ?? ctx.timezone,
      visibility: input.visibility ?? profile?.defaultEventVisibility ?? "shared",
    },
    ctx.userId,
  )) as Record<string, unknown>;
  if (saved.created === false) return { result: saved };
  const occurrenceId = saved.occurrenceId ? String(saved.occurrenceId) : null;
  if (!occurrenceId) return { result: { created: true, title: saved.title }, changed: true };
  const card = savedCard(
    "created",
    { id: String(saved.id), title: String(saved.title) },
    {
      id: occurrenceId,
      startsAt: String(saved.startsAt),
      allDay: Boolean(saved.allDay),
      timezone: String(saved.timezone),
    },
    input.locationMode === "online" ? "Online" : (input.locationLabel ?? null),
  );
  return {
    result: {
      created: true,
      occurrenceId,
      title: card.title,
      startsAt: localTime(card.startsAt, card.timezone),
      visibility: saved.visibility,
      path: card.path,
    },
    cards: [card],
    changed: true,
  };
}

async function update(input: z.infer<(typeof Inputs)["update_event"]>, ctx: ToolContext): Promise<ToolOutcome> {
  requireOwnImage(input.coverImageUrl, ctx.userId);
  const current = await loadOwnOccurrence(ctx.userId, input.occurrenceId);
  if (current.cancelled) throw new Error("Ese evento está cancelado");
  if (current.rrule && !input.scope) {
    throw new Error("El evento se repite. Preguntá si es solo esta fecha (this), esta y las siguientes (following) o todas (all).");
  }
  const timezone = input.timezone ?? current.timezone;
  const allDay = input.allDay ?? current.allDay;
  const patch: UpdateEventInput = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.startsAt !== undefined) {
    patch.startsAt = toOffsetDateTime(input.startsAt, timezone);
    const duration = Date.parse(current.endsAt) - Date.parse(current.startsAt);
    patch.endsAt = new Date(Date.parse(patch.startsAt) + duration).toISOString();
  }
  if (input.endsAt !== undefined) patch.endsAt = toOffsetDateTime(input.endsAt, timezone, allDay);
  if (patch.endsAt && Date.parse(patch.endsAt) <= Date.parse(patch.startsAt ?? current.startsAt)) {
    throw new Error("El fin tiene que ser posterior al inicio");
  }
  if (input.allDay !== undefined) patch.allDay = input.allDay;
  if (input.timezone !== undefined) patch.timezone = input.timezone;
  if (input.locationLabel !== undefined) patch.locationLabel = input.locationLabel;
  if (input.locationMode !== undefined) patch.locationMode = input.locationMode;
  if (input.onlineUrl !== undefined) patch.onlineUrl = input.onlineUrl;
  if (input.description !== undefined) patch.descriptionHtml = asDescriptionHtml(input.description) ?? "";
  if (input.isFree !== undefined) patch.isFree = input.isFree;
  if (input.priceLabel !== undefined) patch.priceLabel = input.priceLabel;
  if (input.siteUrl !== undefined) patch.siteUrl = input.siteUrl;
  if (input.ticketsUrl !== undefined) patch.ticketsUrl = input.ticketsUrl;
  if (input.rrule !== undefined) patch.rrule = input.rrule;
  if (input.coverImageUrl !== undefined) patch.coverImageUrl = input.coverImageUrl;
  if (input.visibility !== undefined) {
    patch.visibility = input.visibility;
    patch.publisher = await publisherConfirmation(ctx.userId);
  }
  if (!Object.keys(patch).length) throw new Error("No hay ningún cambio para guardar");
  if (current.rrule) {
    patch.occurrenceId = current.occurrenceId;
    patch.scope = input.scope;
  }

  const saved = await updateEvent(ctx.userId, current.eventId, patch);
  const occurrence = saved.occurrences.find((row) => row.id === current.occurrenceId) ?? saved.occurrences[0];
  if (!occurrence) return { result: { updated: true, title: saved.event.title }, changed: true };
  const card = savedCard("updated", saved.event, occurrence, input.locationLabel ?? null);
  return {
    result: {
      updated: true,
      occurrenceId: card.occurrenceId,
      title: card.title,
      startsAt: localTime(card.startsAt, card.timezone),
      visibility: saved.event.visibility,
      path: card.path,
    },
    cards: [card],
    changed: true,
  };
}

async function remove(input: z.infer<(typeof Inputs)["delete_event"]>, ctx: ToolContext): Promise<ToolOutcome> {
  const { actionId, occurrence, scope, outcome } = await proposeDelete({
    userId: ctx.userId,
    threadId: ctx.threadId,
    occurrenceId: input.occurrenceId,
    scope: input.scope,
  });
  return {
    result: {
      deleted: false,
      waitingForConfirmation: true,
      title: occurrence.title,
      onConfirm: outcome === "deleted" ? "se borra" : "se cancela y quienes se sumaron lo ven cancelado",
    },
    cards: [
      {
        kind: "delete",
        actionId,
        title: occurrence.title,
        startsAt: occurrence.startsAt,
        allDay: occurrence.allDay,
        timezone: occurrence.timezone,
        scope,
        repeats: Boolean(occurrence.rrule),
        outcome,
        status: "pending",
      },
    ],
  };
}

export async function runAgentTool(name: string, raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  if (!Object.hasOwn(Inputs, name)) throw new Error("Esa herramienta no existe");
  switch (name as AgentToolName) {
    case "search_events":
      return search(Inputs.search_events.parse(raw), ctx);
    case "list_my_events":
      return listMine(Inputs.list_my_events.parse(raw), ctx);
    case "get_event":
      return { result: await executeMcpTool("get_event", Inputs.get_event.parse(raw), ctx.userId) };
    case "create_event":
      return create(Inputs.create_event.parse(raw), ctx);
    case "update_event":
      return update(Inputs.update_event.parse(raw), ctx);
    case "delete_event":
      return remove(Inputs.delete_event.parse(raw), ctx);
  }
}

export function validTimezone(value: string | undefined): string {
  if (!value) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("es-AR", { timeZone: value });
    return value;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}
