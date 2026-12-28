import { formatEventClock, formatEventDate } from "@/lib/dates";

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

export type AgentMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  imageUrls: string[];
  cards: AgentCard[];
  createdAt: string;
};

export type AgentEvent =
  | { type: "start"; threadId: string }
  | { type: "text"; text: string }
  | { type: "tool"; label: string }
  | { type: "changed" }
  | { type: "done"; message: AgentMessage }
  | { type: "error"; error: string };

export function cardWhen(card: Pick<AgentCard, "startsAt" | "timezone" | "allDay">): string {
  return `${formatEventDate(card.startsAt, card.timezone, card.allDay)} · ${formatEventClock(card.startsAt, card.timezone, card.allDay)}`;
}

export function deleteSummary(card: DeleteCard): string {
  const which = !card.repeats
    ? ""
    : card.scope === "this"
      ? "Solo esta fecha. "
      : card.scope === "following"
        ? "Esta fecha y las siguientes. "
        : "Todas las fechas. ";
  return which + (card.outcome === "deleted"
    ? "Se borra y no se puede deshacer."
    : "Se cancela: quien lo tenga en su agenda lo ve cancelado.");
}

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "link"; text: string; href: string };
export type Block = { kind: "p" | "ul" | "ol"; items: Inline[][] };

/** Solo rutas de la app o https: el texto puede repetir contenido escrito por otras personas. */
export function safeHref(href: string): string | null {
  if (/^\/(?![/\\])/.test(href)) return href;
  return /^https:\/\//i.test(href) ? href : null;
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    if (match.index > at) out.push({ kind: "text", text: text.slice(at, match.index) });
    at = match.index + match[0].length;
    if (match[1] !== undefined) {
      const inner = parseInline(match[1]);
      out.push(...(inner.some((item) => item.kind === "link") ? inner : [{ kind: "bold" as const, text: match[1] }]));
      continue;
    }
    const label = match[2] ?? "";
    const href = safeHref(match[3] ?? "");
    out.push(href ? { kind: "link", text: label, href } : { kind: "text", text: label });
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

/** Lo que el asistente usa: párrafos, listas, negrita y links. */
export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  let open = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) {
      open = false;
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    const kind = bullet ? "ul" : numbered ? "ol" : "p";
    const items = parseInline((bullet ?? numbered)?.[1] ?? line.replace(/^#{1,6}\s+/, ""));
    const last = blocks.at(-1);
    if (last?.kind === kind && (open || kind !== "p")) last.items.push(items);
    else blocks.push({ kind, items: [items] });
    open = true;
  }
  return blocks;
}
