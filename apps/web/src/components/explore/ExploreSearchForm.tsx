"use client";

import { Search } from "lucide-react";
import { useEffect, useRef } from "react";
import { track } from "@/lib/analytics";

export function ExploreSearchForm({
  q,
  hidden,
}: {
  q: string;
  hidden: { name: string; value: string }[];
}) {
  const timezoneRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timezoneRef.current && zone) timezoneRef.current.value = zone;
  }, []);

  return (
    <form
      action="/explorar"
      role="search"
      className="relative min-w-0 flex-1"
      onSubmit={(event) => {
        const value = String(new FormData(event.currentTarget).get("q") ?? "").trim();
        track("explorar", "buscar", "planes", { valor: value ? "conTexto" : "sinTexto", largo: value.length });
      }}
    >
      <input
        key={q}
        className="input-field h-10 py-0 pl-10"
        name="q"
        type="search"
        defaultValue={q}
        maxLength={120}
        aria-label="Buscar personas y planes"
        placeholder="Persona, lugar, plan o recuerdo"
      />
      <input ref={timezoneRef} type="hidden" name="timezone" defaultValue="" />
      {hidden.map((field) => (
        <input key={field.name} type="hidden" name={field.name} value={field.value} />
      ))}
      <button
        className="absolute inset-y-0 left-0 inline-flex w-10 items-center justify-center rounded-xl text-ink-muted hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        type="submit"
        aria-label="Buscar"
      >
        <Search size={16} aria-hidden />
      </button>
    </form>
  );
}
