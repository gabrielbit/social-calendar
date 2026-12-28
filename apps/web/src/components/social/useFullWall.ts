import { useEffect, useState } from "react";
import type { SocialDate } from "@/lib/social";

/** Pide la lista completa cuando hace falta y la renueva si el servidor manda datos nuevos. */
export function useFullWall(received: SocialDate[], needed: boolean) {
  const [events, setEvents] = useState<SocialDate[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!needed) {
      setEvents(null);
      setState("idle");
      return;
    }
    const abort = new AbortController();
    setState("loading");
    fetch("/api/muro", { signal: abort.signal })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<{ events: SocialDate[] }>;
      })
      .then((body) => {
        setEvents(body.events);
        setState("idle");
      })
      .catch(() => {
        if (!abort.signal.aborted) setState("failed");
      });
    return () => abort.abort();
  }, [needed, received, attempt]);

  return {
    events,
    loading: state === "loading",
    failed: state === "failed",
    retry: () => setAttempt((value) => value + 1),
  };
}
