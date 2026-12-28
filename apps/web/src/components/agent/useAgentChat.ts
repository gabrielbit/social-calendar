import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import type { AgentCard, AgentEvent, AgentMessage, DeleteCard } from "@/lib/agent-chat";
import { clientApiGet, clientApiPost, clientApiStream } from "@/lib/api-client";

const VIEWING = /^\/e\/([0-9a-f-]{36})/i;

function readable(error: unknown): string {
  const status = (error as { status?: number }).status;
  if (status === 429) return "Mandaste muchos mensajes en poco tiempo. Probá más tarde.";
  if (status && error instanceof Error) return error.message;
  return "No pude conectarme con el asistente. Probá de nuevo.";
}

function localMessage(role: AgentMessage["role"], content: string, imageUrls: string[] = []): AgentMessage {
  return { id: `local-${crypto.randomUUID()}`, role, content, imageUrls, cards: [], createdAt: new Date().toISOString() };
}

export function useAgentChat() {
  const router = useRouter();
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [partial, setPartial] = useState("");
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = useRef<Promise<string | null> | null>(null);
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    loading.current ??= clientApiGet<{ thread: { id: string; messages: AgentMessage[] } | null }>("/agent/thread")
      .then(({ thread }) => {
        setThreadId(thread?.id ?? null);
        // Una API anterior a las tarjetas no manda cards.
        setMessages((thread?.messages ?? []).map((message) => ({ ...message, cards: message.cards ?? [] })));
        setReady(true);
        return thread?.id ?? null;
      })
      .catch((err: unknown) => {
        setError(readable(err));
        return null;
      })
      .finally(() => {
        loading.current = null;
      });
    return loading.current;
  }, []);

  /** Devuelve false si no llegó a guardarse nada, para que la persona no pierda lo que escribió. */
  async function send(text: string, imageUrls: string[]): Promise<boolean> {
    if (abort.current) return false;
    const controller = new AbortController();
    abort.current = controller;
    setSending(true);
    setError(null);
    // Si la conversación todavía se está abriendo, se espera para seguir la misma.
    const thread = ready ? threadId : await load();
    const mine = localMessage("user", text, imageUrls);
    setMessages((current) => [...current, mine]);
    let answer = "";
    let failure: string | null = null;
    let finished = false;
    try {
      await clientApiStream<AgentEvent>(
        "/agent/chat",
        {
          text,
          imageUrls,
          threadId: thread ?? undefined,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          viewing: VIEWING.exec(window.location.pathname)?.[1],
        },
        (event) => {
          if (event.type === "start") setThreadId(event.threadId);
          else if (event.type === "text") {
            answer += event.text;
            setActivity(null);
            setPartial(answer);
          } else if (event.type === "tool") setActivity(event.label);
          else if (event.type === "changed") router.refresh();
          else if (event.type === "done") {
            finished = true;
            setMessages((current) => [...current, event.message]);
          } else failure = event.error;
        },
        controller.signal,
      );
      if (!finished && !failure) failure = "Se cortó la respuesta. Probá de nuevo.";
    } catch (err) {
      if (!controller.signal.aborted) failure = readable(err);
    } finally {
      abort.current = null;
      setSending(false);
      setPartial("");
      setActivity(null);
      setReady(true);
    }
    if (controller.signal.aborted) {
      if (answer.trim()) setMessages((current) => [...current, localMessage("assistant", answer)]);
      // La acción que estaba en curso termina igual: se vuelve a leer lo que quedó guardado.
      setTimeout(() => {
        if (!abort.current) void load();
        router.refresh();
      }, 1500);
      return true;
    }
    if (failure) {
      setError(failure);
      setMessages((current) => current.filter((message) => message.id !== mine.id));
      return false;
    }
    return true;
  }

  function setDeleteCard(actionId: string, change: Partial<DeleteCard>) {
    setMessages((current) =>
      current.map((message) => ({
        ...message,
        cards: message.cards.map((card): AgentCard =>
          card.kind === "delete" && card.actionId === actionId ? { ...card, ...change } : card,
        ),
      })),
    );
  }

  async function resolveDelete(actionId: string, confirm: boolean) {
    setError(null);
    setDeleteCard(actionId, { status: "running" });
    try {
      if (confirm) {
        const done = await clientApiPost<{ outcome: DeleteCard["outcome"]; message: AgentMessage }>(
          `/agent/actions/${actionId}/confirm`,
          {},
        );
        setDeleteCard(actionId, { status: "done", outcome: done.outcome });
        setMessages((current) => [...current, done.message]);
        router.refresh();
      } else {
        await clientApiPost(`/agent/actions/${actionId}/dismiss`, {});
        setDeleteCard(actionId, { status: "dismissed" });
      }
    } catch (err) {
      setDeleteCard(actionId, { status: (err as { status?: number }).status === 409 ? "expired" : "pending" });
      setError(readable(err));
    }
  }

  function reset() {
    if (abort.current) return;
    setThreadId(null);
    setMessages([]);
    setError(null);
    setReady(true);
  }

  return {
    messages,
    ready,
    sending,
    partial,
    activity,
    error,
    setError,
    load,
    send,
    stop: () => abort.current?.abort(),
    resolveDelete,
    reset,
  };
}
