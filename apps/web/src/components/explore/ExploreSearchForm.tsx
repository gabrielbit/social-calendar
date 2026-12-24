"use client";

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
      className="mb-6 flex gap-2"
      onSubmit={(event) => {
        const value = String(new FormData(event.currentTarget).get("q") ?? "").trim();
        track("explorar", "buscar", "planes", { valor: value ? "conTexto" : "sinTexto", largo: value.length });
      }}
    >
      <input
        key={q}
        className="input-field min-w-0 flex-1"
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
      <button className="btn-accent" type="submit">
        Buscar
      </button>
    </form>
  );
}
