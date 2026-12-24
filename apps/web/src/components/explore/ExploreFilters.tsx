"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition } from "react";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";

type ExploreFiltersProps = {
  tags: { slug: string; name: string }[];
  when: "upcoming" | "past";
};

export function ExploreFilters({ tags, when }: ExploreFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const tag = searchParams.get("tag") ?? "";
  const zone = searchParams.get("zone") ?? "";
  const selectedWhen = searchParams.get("when") === "past" || searchParams.get("when") === "upcoming"
    ? (searchParams.get("when") as "upcoming" | "past")
    : when;

  const update = useCallback(
    (key: string, value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) params.set(key, value);
      else params.delete(key);
      if (key !== "zone") {
        track("explorar", "filtro", key === "tag" ? "tema" : key === "when" ? "cuando" : "fecha", {
          valor: value ? "aplicar" : "quitar",
        });
      }
      startTransition(() => {
        router.push(`/explorar?${params.toString()}`);
      });
    },
    [router, searchParams],
  );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => e.preventDefault()}
      aria-busy={pending}
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="Cuándo">
        <button
          type="button"
          onClick={() => update("when", "upcoming")}
          className={cn("pill", selectedWhen === "upcoming" && "pill-active bg-ink text-canvas")}
        >
          Próximos
        </button>
        <button
          type="button"
          onClick={() => update("when", "past")}
          className={cn("pill", selectedWhen === "past" && "pill-active bg-ink text-canvas")}
        >
          Pasados
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-ink-muted">Desde</span>
          <input
            type="date"
            className="input-field"
            value={from ? from.slice(0, 10) : ""}
            onChange={(e) =>
              update("from", e.target.value ? `${e.target.value}T00:00:00-03:00` : "")
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-ink-muted">Hasta</span>
          <input
            type="date"
            className="input-field"
            value={to ? to.slice(0, 10) : ""}
            onChange={(e) =>
              update("to", e.target.value ? `${e.target.value}T23:59:59-03:00` : "")
            }
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-ink-muted">Zona</span>
          <input
            type="search"
            className="input-field"
            placeholder="Palermo, Centro…"
            value={zone}
            onChange={(e) => update("zone", e.target.value)}
            onBlur={(e) => track("explorar", "filtro", "zona", { valor: e.target.value.trim() ? "aplicar" : "quitar" })}
          />
        </label>
      </div>

      {tags.length > 0 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tags">
          <button
            type="button"
            onClick={() => update("tag", "")}
            className={cn("pill", tag === "" && "pill-active bg-ink text-canvas")}
          >
            Todos
          </button>
          {tags.slice(0, 16).map((t) => (
            <button
              type="button"
              key={t.slug}
              onClick={() => update("tag", tag === t.slug ? "" : t.slug)}
              className={cn(
                "pill",
                tag === t.slug && "pill-active bg-ink text-canvas",
              )}
            >
              {t.name}
            </button>
          ))}
        </div>
      ) : null}
    </form>
  );
}
