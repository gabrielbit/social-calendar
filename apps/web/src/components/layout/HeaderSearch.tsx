"use client";

import { Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { track } from "@/lib/analytics";

export function HeaderSearch() {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const timezoneRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timezoneRef.current && zone) timezoneRef.current.value = zone;
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  return (
    <div className="relative flex items-center sm:min-w-[12rem] sm:max-w-xs sm:flex-1">
      <form
        action="/explorar"
        role="search"
        className="hidden w-full items-center sm:flex"
        onSubmit={(event) => {
          const value = String(new FormData(event.currentTarget).get("q") ?? "").trim();
          track("nav", "buscar", "planes", { valor: value ? "conTexto" : "sinTexto", largo: value.length });
        }}
      >
        <label className="sr-only" htmlFor={`${inputId}-desktop`}>
          Buscar personas, lugares y planes
        </label>
        <input
          id={`${inputId}-desktop`}
          className="input-field h-9 py-1.5"
          name="q"
          type="search"
          maxLength={120}
          placeholder="Buscar planes, personas…"
          autoComplete="off"
        />
        <input ref={timezoneRef} type="hidden" name="timezone" defaultValue="" />
      </form>

      <button
        type="button"
        className="plan-button sm:hidden"
        aria-label={open ? "Cerrar búsqueda" : "Buscar"}
        aria-expanded={open}
        aria-controls={`${inputId}-mobile`}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={18} /> : <Search size={18} />}
      </button>

      {open ? (
        <form
          id={`${inputId}-mobile`}
          action="/explorar"
          role="search"
          className="fixed inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] z-20 flex gap-2 rounded-2xl border border-border bg-canvas p-3 shadow-lg sm:hidden"
          onSubmit={(event) => {
            const value = String(new FormData(event.currentTarget).get("q") ?? "").trim();
            track("nav", "buscar", "planes", { valor: value ? "conTexto" : "sinTexto", largo: value.length });
          }}
        >
          <label className="sr-only" htmlFor={`${inputId}-mobile-input`}>
            Buscar personas, lugares y planes
          </label>
          <input
            ref={inputRef}
            id={`${inputId}-mobile-input`}
            className="input-field min-w-0 flex-1"
            name="q"
            type="search"
            maxLength={120}
            placeholder="Buscar planes, personas…"
            autoComplete="off"
          />
          <input type="hidden" name="timezone" defaultValue="" ref={(node) => {
            if (node) node.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
          }} />
          <button className="btn-accent shrink-0" type="submit">
            Buscar
          </button>
        </form>
      ) : null}
    </div>
  );
}
