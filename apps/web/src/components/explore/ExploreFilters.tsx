"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";

type ExploreFiltersProps = {
  tags: { slug: string; name: string }[];
  when: "upcoming" | "past";
};

const FILTER_KEYS = ["when", "tag", "from", "to", "zone"];

/** Controles de la barra de Explorar. El panel se ancla al contenedor `relative` de la barra. */
export function ExploreFilters({ tags, when }: ExploreFiltersProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const tag = searchParams.get("tag") ?? "";
  const zone = searchParams.get("zone") ?? "";
  const whenParam = searchParams.get("when");
  const selectedWhen = whenParam === "past" || whenParam === "upcoming" ? whenParam : when;

  const panelCount = (from || to ? 1 : 0) + (zone ? 1 : 0);
  // En mobile el panel también contiene cuándo y tema.
  const mobileCount = panelCount + (tag ? 1 : 0) + (selectedWhen === "past" ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || toggleRef.current?.contains(target)) return;
      // Dispara el blur de Zona antes de desmontar el panel, para no perder lo escrito.
      if (panelRef.current?.contains(document.activeElement)) {
        (document.activeElement as HTMLElement).blur();
      }
      setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      toggleRef.current?.focus();
      setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const navigate = useCallback(
    (params: URLSearchParams) => {
      startTransition(() => {
        router.push(`/explorar?${params.toString()}`);
      });
    },
    [router],
  );

  const update = useCallback(
    (key: string, value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) params.set(key, value);
      else params.delete(key);
      const label = key === "tag" ? "tema" : key === "when" ? "cuando" : key === "zone" ? "zona" : "fecha";
      track("explorar", "filtro", label, { valor: value ? "aplicar" : "quitar" });
      navigate(params);
    },
    [navigate, searchParams],
  );

  function commitZone(value: string) {
    const next = value.trim();
    if (next !== zone) update("zone", next);
  }

  function clearAll() {
    const params = new URLSearchParams(searchParams.toString());
    FILTER_KEYS.forEach((key) => params.delete(key));
    navigate(params);
    setOpen(false);
  }

  const whenControl = (
    <div
      className="flex h-10 shrink-0 items-center rounded-xl border border-border p-1"
      role="group"
      aria-label="Cuándo"
    >
      {(["upcoming", "past"] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={selectedWhen === option}
          onClick={() => update("when", option)}
          className={cn(
            "h-full flex-1 rounded-lg px-3 text-sm text-ink-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
            selectedWhen === option && "bg-ink text-canvas hover:text-canvas",
          )}
        >
          {option === "upcoming" ? "Próximos" : "Pasados"}
        </button>
      ))}
    </div>
  );

  const tagControl = tags.length > 0 ? (
    <select
      aria-label="Tema"
      className={cn("input-field h-10 py-0", tag ? "border-accent" : "text-ink-muted")}
      value={tag}
      onChange={(event) => update("tag", event.target.value)}
    >
      <option value="">Todos los temas</option>
      {tag && !tags.some((item) => item.slug === tag) ? <option value={tag}>{tag}</option> : null}
      {tags.map((item) => (
        <option key={item.slug} value={item.slug}>
          {item.name}
        </option>
      ))}
    </select>
  ) : null;

  return (
    <div
      className={cn("flex shrink-0 items-center gap-2 transition-opacity", pending && "opacity-60")}
      role="group"
      aria-label="Filtros"
      aria-busy={pending}
    >
      <div className="hidden sm:block">{whenControl}</div>
      {tagControl ? <div className="hidden w-40 sm:block">{tagControl}</div> : null}

      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Filtros"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-xl border border-border px-3 text-sm text-ink-muted transition-colors hover:border-accent/40 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
          open && "border-accent/40 text-ink",
        )}
      >
        <SlidersHorizontal size={16} aria-hidden />
        <span className="hidden md:inline">Filtros</span>
        {mobileCount > 0 ? <CountBadge count={mobileCount} className="sm:hidden" /> : null}
        {panelCount > 0 ? <CountBadge count={panelCount} className="hidden sm:inline-flex" /> : null}
      </button>

      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className="absolute inset-x-0 top-full z-20 mt-2 flex flex-col gap-4 rounded-2xl border border-border bg-canvas p-4 shadow-lg sm:left-auto sm:w-96"
        >
          <div className="space-y-3 sm:hidden">
            {whenControl}
            {tagControl}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1.5 text-sm">
              <span className="text-ink-muted">Desde</span>
              <input
                type="date"
                className="input-field"
                value={from.slice(0, 10)}
                onChange={(event) =>
                  update("from", event.target.value ? `${event.target.value}T00:00:00-03:00` : "")
                }
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm">
              <span className="text-ink-muted">Hasta</span>
              <input
                type="date"
                className="input-field"
                value={to.slice(0, 10)}
                onChange={(event) =>
                  update("to", event.target.value ? `${event.target.value}T23:59:59-03:00` : "")
                }
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="text-ink-muted">Zona</span>
            <input
              key={zone}
              type="search"
              className="input-field"
              placeholder="Palermo, Centro…"
              defaultValue={zone}
              onBlur={(event) => commitZone(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitZone(event.currentTarget.value);
              }}
            />
          </label>
          {mobileCount > 0 ? (
            <button type="button" className="self-start text-sm text-accent hover:text-accent-hover" onClick={clearAll}>
              Limpiar filtros
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function CountBadge({ count, className }: { count: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-5 items-center justify-center rounded-full bg-accent text-xs font-medium text-canvas",
        className,
      )}
    >
      {count}
    </span>
  );
}
