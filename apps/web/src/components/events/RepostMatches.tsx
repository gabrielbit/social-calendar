"use client";

import { useEffect, useState } from "react";
import { formatEventClock } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";

type Match = { id: string; title: string; starts_at: string; all_day: boolean; author: string };

export function RepostMatches({ title, day }: { title: string; day: string }) {
  const [matches, setMatches] = useState<Match[]>([]);

  useEffect(() => {
    setMatches([]);
    if (title.trim().length < 3) return;
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      const { data, error } = await createClient()
        .rpc("repost_matches", { p_title: title.trim(), p_day: day })
        .abortSignal(abort.signal);
      if (!error && !abort.signal.aborted) setMatches(data ?? []);
    }, 350);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [title, day]);

  if (!matches.length) return null;
  return (
    <aside className="space-y-2 rounded-xl border border-border p-3 text-sm" aria-live="polite">
      <p>¿Es el mismo plan? Podés repostear la ficha original.</p>
      {matches.map((match) => (
        <a
          key={match.id}
          href={`/e/${match.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="block text-accent-300 hover:underline"
        >
          {match.title} · {formatEventClock(match.starts_at, undefined, match.all_day)} · {match.author} · Ver
          y repostear ↗
        </a>
      ))}
    </aside>
  );
}
