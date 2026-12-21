"use client";

import { track } from "@/lib/analytics";

export function ExploreSearchForm({
  q,
  hidden,
}: {
  q: string;
  hidden: { name: string; value: string }[];
}) {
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
        placeholder="Nombre, @usuario o título del plan"
      />
      {hidden.map((field) => (
        <input key={field.name} type="hidden" name={field.name} value={field.value} />
      ))}
      <button className="btn-accent" type="submit">
        Buscar
      </button>
    </form>
  );
}
