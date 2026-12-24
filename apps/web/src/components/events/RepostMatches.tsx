"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { clientApiPost } from "@/lib/api-client";
import { formatEventClock, formatEventDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";

export type RepostMatch = {
  occurrenceId: string;
  eventId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  place: string | null;
  authorName: string;
  authorSlug: string | null;
  reasons: string[];
};

export type RepostMatchQuery = {
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  venueId?: string | null;
  locationLabel?: string | null;
  locationMode?: "physical" | "online" | "hybrid";
  descriptionHtml?: string;
  siteUrl?: string | null;
  ticketsUrl?: string | null;
  onlineUrl?: string | null;
};

export function apiErrorMatches(error: unknown): RepostMatch[] | null {
  if (!error || typeof error !== "object" || !("payload" in error)) return null;
  const payload = (error as { payload?: { code?: string; matches?: RepostMatch[] } }).payload;
  if (payload?.code !== "repost_matches" || !Array.isArray(payload.matches) || payload.matches.length === 0) {
    return null;
  }
  return payload.matches;
}

export function RepostMatches({
  query,
  audience,
  matches: givenMatches,
  decision = false,
  onIndependent,
  onJoined,
}: {
  query?: RepostMatchQuery;
  audience: string;
  matches?: RepostMatch[];
  decision?: boolean;
  onIndependent?: () => void;
  onJoined?: (occurrenceId: string) => void;
}) {
  const router = useRouter();
  const [fetched, setFetched] = useState<RepostMatch[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const matches = givenMatches ?? fetched;
  const queryKey = useMemo(() => (query ? JSON.stringify(query) : ""), [query]);

  useEffect(() => {
    if (givenMatches || !query) return;
    setFetched([]);
    setSelected(null);
    setConfirming(false);
    setMessage(null);
    if (query.title.trim().length < 3) return;
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await clientApiPost<{ matches: RepostMatch[] }>("/events/repost-matches", query);
        if (!abort.signal.aborted) setFetched(result.matches ?? []);
      } catch {
        if (!abort.signal.aborted) setFetched([]);
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [givenMatches, query, queryKey]);

  async function join(occurrenceId: string) {
    setBusy(true);
    setMessage(null);
    try {
      const { error } = await createClient().rpc("set_plan_state", {
        p_id: occurrenceId,
        p_action: "repost",
        p_note: note.trim(),
      });
      if (error) {
        setMessage(error.message);
        return;
      }
      onJoined?.(occurrenceId);
      router.push(`/e/${occurrenceId}`);
      router.refresh();
    } catch {
      setMessage("No se pudo sumar a la difusión. Volvé a intentar.");
    } finally {
      setBusy(false);
    }
  }

  if (!matches.length) return null;

  return (
    <aside className="space-y-3 rounded-xl border border-border p-3 text-sm" aria-live="polite">
      <p>
        {decision
          ? "Hay un plan vigente parecido. Podés sumarte a la difusión o publicar el tuyo como otro evento."
          : "¿Es el mismo plan? Podés sumarte a la difusión del original."}
      </p>
      {matches.map((match) => {
        const choosing = selected === match.occurrenceId;
        return (
          <div key={match.occurrenceId} className="space-y-2 rounded-lg border border-border/70 p-3">
            <a
              href={`/e/${match.occurrenceId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="block font-medium text-accent-300 hover:underline"
            >
              {match.title}
            </a>
            <p className="text-ink-muted">
              {formatEventDate(match.startsAt, match.timezone, match.allDay)}
              {!match.allDay ? ` · ${formatEventClock(match.startsAt, match.timezone, match.allDay)}` : " · Todo el día"}
              {match.place ? ` · ${match.place}` : ""}
              {` · ${match.authorName}`}
            </p>
            {decision || choosing ? (
              choosing ? (
                <div className="space-y-2">
                  <p className="text-xs text-ink-muted">Lo ve: {audience}.</p>
                  <label className="block text-xs text-ink-muted">
                    Nota opcional
                    <textarea
                      className="input-field mt-1"
                      rows={2}
                      maxLength={240}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="¿Por qué lo recomendás?"
                    />
                  </label>
                  <label className="flex items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      className="mt-0.5 rounded border-border"
                      checked={confirming}
                      onChange={(event) => setConfirming(event.target.checked)}
                    />
                    Confirmo que es el mismo plan y quiero difundir el original, sin crear otra ficha.
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={busy || !confirming}
                      onClick={() => void join(match.occurrenceId)}
                    >
                      {busy ? "Sumando…" : "Confirmar difusión"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() => {
                        setSelected(null);
                        setConfirming(false);
                        setNote("");
                      }}
                    >
                      Volver
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setSelected(match.occurrenceId);
                    setConfirming(false);
                    setNote("");
                  }}
                >
                  Sumarme a la difusión
                </button>
              )
            ) : (
              <button
                type="button"
                className="text-accent-300 hover:underline"
                onClick={() => setSelected(match.occurrenceId)}
              >
                Sumarme a la difusión
              </button>
            )}
          </div>
        );
      })}
      {decision ? (
        <div className="space-y-2">
          <button type="button" className="btn-secondary w-full" onClick={onIndependent}>
            Es otro evento
          </button>
          <p className="text-xs text-ink-muted">El borrador se conserva. Después podés publicarlo como una ficha nueva.</p>
        </div>
      ) : null}
      {message ? (
        <p className="text-sm text-red-400" role="alert">
          {message}
        </p>
      ) : null}
    </aside>
  );
}
