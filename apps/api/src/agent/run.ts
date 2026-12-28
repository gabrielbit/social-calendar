import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { httpError, requireAgentBudget } from "./access.js";
import { AGENT_MODEL, agentConfigured, getAnthropic } from "./client.js";
import { ownMediaPath, readOwnImage } from "./images.js";
import { AGENT_PROMPT, turnContext } from "./prompt.js";
import { ensureThread, recentMessages, removeMessage, saveMessage, type AgentMessage } from "./thread.js";
import {
  AGENT_TOOLS,
  runAgentTool,
  toolLabel,
  validTimezone,
  type AgentCard,
  type EventCard,
} from "./tools.js";
import { recordUsage } from "./usage.js";

const MAX_ROUNDS = 8;
const MAX_TOKENS = 8000;
const MAX_LOG = 6000;

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

const TurnSchema = z.object({
  text: z.string().trim().max(8000, "El mensaje es muy largo").default(""),
  imageUrls: z.array(z.string().url()).max(4, "Hasta 4 imágenes por mensaje").default([]),
  threadId: z.string().uuid().optional(),
  timezone: z.string().max(80).optional(),
  viewing: z.string().uuid().optional(),
});

export type AgentEvent =
  | { type: "start"; threadId: string }
  | { type: "text"; text: string }
  | { type: "tool"; label: string }
  | { type: "changed" }
  | { type: "done"; message: AgentMessage }
  | { type: "error"; error: string };

export type PreparedTurn = {
  userId: string;
  jwt: string;
  threadId: string;
  userMessageId: string;
  timezone: string;
  budget: number;
  messages: MessageParam[];
};

const busy = new Set<string>();

/** Todo lo que puede fallar con un código HTTP pasa acá, antes de abrir el stream. */
export async function prepareTurn(userId: string, jwt: string, body: unknown): Promise<PreparedTurn> {
  const input = TurnSchema.parse(body);
  if (!input.text && !input.imageUrls.length) throw httpError(400, "Escribí un mensaje o pegá una imagen");
  if (input.imageUrls.some((url) => !ownMediaPath(url, userId))) throw httpError(400, "La imagen no es tuya");
  if (!agentConfigured()) throw httpError(503, "El asistente todavía no está configurado");
  const budget = await requireAgentBudget(userId);
  // Un turno por persona: dos a la vez pasarían el tope y pisarían cambios.
  if (busy.has(userId)) throw httpError(409, "Esperá a que termine la respuesta anterior");
  busy.add(userId);
  try {
    const timezone = validTimezone(input.timezone);
    const images = await Promise.all(input.imageUrls.map((url) => readOwnImage(url, userId)));
    const threadId = await ensureThread(userId, input.threadId);
    const history = await recentMessages(threadId);
    const last = history.at(-1);
    const context = turnContext({
      now: new Date(),
      timezone,
      viewing: input.viewing,
      previous: last?.role === "assistant" && last.tool_log ? String(last.tool_log) : undefined,
    });
    const saved = await saveMessage({
      threadId,
      userId,
      role: "user",
      content: input.text,
      imageUrls: input.imageUrls,
    });
    return {
      userId,
      jwt,
      threadId,
      userMessageId: saved.id,
      timezone,
      budget,
      messages: [
        ...historyMessages(history),
        {
          role: "user",
          content: [
            ...images,
            { type: "text", text: `${context}\n\n${withImages(input.text, input.imageUrls)}` },
          ],
        },
      ],
    };
  } catch (error) {
    busy.delete(userId);
    throw error;
  }
}

function withImages(text: string, urls: string[]): string {
  return [text, ...urls.map((url) => `[Imagen adjunta: ${url}]`)].filter(Boolean).join("\n");
}

/** Solo texto: los bloques de razonamiento no se pueden reusar fuera de su turno. */
export function historyMessages(rows: Array<Record<string, unknown>>): MessageParam[] {
  const messages = rows
    .map((row) => ({
      role: row.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: withImages(String(row.content ?? ""), Array.isArray(row.image_urls) ? (row.image_urls as string[]) : []),
    }))
    .filter((message) => message.content);
  const start = messages.findIndex((message) => message.role === "user");
  return start < 0 ? [] : messages.slice(start);
}

/** De lo encontrado se muestran como tarjeta solo los eventos que nombró la respuesta. */
export function mentionedCards(text: string, found: EventCard[], fixed: AgentCard[]): AgentCard[] {
  const shown = new Set(fixed.flatMap((card) => (card.kind === "event" ? [card.occurrenceId] : [])));
  const byId = new Map(found.map((card) => [card.occurrenceId, card]));
  const cards = [...fixed];
  for (const match of text.matchAll(/\/e\/([0-9a-f-]{36})/gi)) {
    const id = (match[1] ?? "").toLowerCase();
    const card = byId.get(id);
    if (!card || shown.has(id)) continue;
    shown.add(id);
    cards.push(card);
  }
  return cards;
}

/** Los títulos ajenos no pueden cerrar el bloque de contexto donde viajan. */
export function logLine(name: string, result: unknown): string {
  return `${name}: ${JSON.stringify(result)}`.replaceAll("<", "\\u003c").slice(0, 3000);
}

function toolErrorMessage(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  }
  return error instanceof Error ? error.message : "La herramienta falló";
}

function failureMessage(error: unknown): string {
  if (error instanceof Anthropic.RateLimitError) return "Hay mucha demanda en este momento. Probá en un minuto.";
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return "El asistente no está bien configurado. Avisale a quien administra la app.";
  }
  return "Se cortó la respuesta. Probá de nuevo.";
}

export async function runTurn(
  turn: PreparedTurn,
  emit: (event: AgentEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const { userId, jwt, threadId, timezone, messages } = turn;
  let budget = turn.budget;
  let text = "";
  let changed = false;
  const cards: AgentCard[] = [];
  const found: EventCard[] = [];
  const log: string[] = [];

  const say = (piece: string) => {
    text += piece;
    emit({ type: "text", text: piece });
  };
  const finish = async (fallback: string) => {
    const content = text.trim() || fallback;
    const message = await saveMessage({
      threadId,
      userId,
      role: "assistant",
      content,
      cards: mentionedCards(content, found, cards),
      toolLog: log.length ? log.join("\n").slice(-MAX_LOG) : null,
    });
    emit({ type: "done", message });
  };

  try {
    emit({ type: "start", threadId });
    for (let round = 0; ; round += 1) {
      if (round > 0 && (budget <= 0 || round >= MAX_ROUNDS)) {
        say(`${text ? "\n\n" : ""}${budget <= 0 ? "Llegaste al tope de uso de este mes, así que corté acá." : "Me quedó a medias. Decime si querés que siga."}`);
        break;
      }
      const stream = getAnthropic().beta.messages.stream(
        {
          model: AGENT_MODEL,
          max_tokens: MAX_TOKENS,
          output_config: { effort: "medium" },
          system: [{ type: "text", text: AGENT_PROMPT, cache_control: { type: "ephemeral" } }],
          tools: AGENT_TOOLS,
          messages,
          cache_control: { type: "ephemeral" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { signal },
      );
      let fresh = true;
      let written = 0;
      let started: Anthropic.Beta.Messages.BetaUsage | null = null;
      stream.on("streamEvent", (event) => {
        if (event.type === "message_start") started = event.message.usage;
      });
      stream.on("text", (delta) => {
        written += delta.length;
        if (fresh && text) say("\n\n");
        fresh = false;
        say(delta);
      });
      const response = await stream.finalMessage().catch(async (error: unknown) => {
        // Una respuesta cortada se factura igual. La salida se estima: el total llega recién al final.
        if (started) {
          const usage = { ...started, output_tokens: Math.max(started.output_tokens, Math.ceil(written / 3)) };
          await recordUsage({ userId, threadId, model: AGENT_MODEL, usage });
        }
        throw error;
      });
      budget -= await recordUsage({ userId, threadId, model: response.model, usage: response.usage });

      if (response.stop_reason === "refusal" || response.stop_reason === "schema_enforcement_failed") {
        text = "";
        say("No puedo ayudarte con ese pedido.");
        break;
      }
      if (response.stop_reason === "max_tokens") {
        say(`${text ? "\n\n" : ""}La respuesta quedó cortada. Pedime que siga.`);
        break;
      }
      if (response.stop_reason !== "tool_use") break;

      messages.push({ role: "assistant", content: response.content });
      const results: ToolResult[] = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        // Si la persona cerró el chat no se empieza otra acción; la que está en curso termina.
        if (signal.aborted) throw new Anthropic.APIUserAbortError();
        emit({ type: "tool", label: toolLabel(block.name) });
        try {
          const outcome = await runAgentTool(block.name, block.input, { userId, jwt, threadId, timezone });
          cards.push(...(outcome.cards ?? []));
          found.push(...(outcome.found ?? []));
          if (outcome.changed) {
            changed = true;
            emit({ type: "changed" });
          }
          log.push(logLine(block.name, outcome.result));
          results.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(outcome.result) });
        } catch (error) {
          results.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: toolErrorMessage(error),
            is_error: true,
          });
        }
      }
      messages.push({ role: "user", content: results });
    }
    await finish("Listo.");
  } catch (error) {
    if (!signal.aborted) console.error("[agent] falló el turno:", error instanceof Error ? error.message : error);
    // Lo que ya se hizo queda contado en la conversación, aunque la respuesta se haya cortado.
    if (changed || cards.length || (signal.aborted && text.trim())) {
      await finish("Se cortó la respuesta, pero esto quedó hecho.").catch(() => {
        emit({ type: "error", error: failureMessage(error) });
      });
    } else {
      await removeMessage(turn.userMessageId);
      emit({ type: "error", error: failureMessage(error) });
    }
  } finally {
    busy.delete(userId);
  }
}
