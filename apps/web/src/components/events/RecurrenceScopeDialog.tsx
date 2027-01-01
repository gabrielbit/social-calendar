"use client";

import { useEffect, useRef } from "react";

export type RecurrenceScope = "this" | "following" | "all";

type RecurrenceScopeDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  omitThis?: boolean;
  onChoose: (scope: RecurrenceScope) => void;
  onClose: () => void;
};

const OPTIONS: { scope: RecurrenceScope; label: string; hint: string }[] = [
  { scope: "this", label: "Solo esta fecha", hint: "El resto de la serie queda igual." },
  { scope: "following", label: "Esta fecha y las siguientes", hint: "Las fechas anteriores no cambian." },
  { scope: "all", label: "Todas las fechas", hint: "Incluye las que ya pasaron y las que vienen." },
];

export function RecurrenceScopeDialog({
  open,
  title,
  description,
  omitThis = false,
  onChoose,
  onClose,
}: RecurrenceScopeDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const chosen = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      chosen.current = false;
      el.showModal();
    }
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="recurrence-scope-dialog"
      aria-labelledby="recurrence-scope-title"
      onClose={() => {
        if (!chosen.current) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="space-y-4">
        <div>
          <h2 id="recurrence-scope-title" className="text-base font-medium text-ink">
            {title}
          </h2>
          <p className="mt-1 text-sm text-ink-muted">{description}</p>
        </div>
        <div className="flex flex-col gap-2">
          {OPTIONS.filter((option) => !(omitThis && option.scope === "this")).map((option) => (
            <button
              key={option.scope}
              type="button"
              className="rounded-xl border border-border px-3 py-2.5 text-left hover:border-accent/40 hover:bg-white/[0.03]"
              onClick={() => {
                chosen.current = true;
                onChoose(option.scope);
              }}
            >
              <span className="block text-sm text-ink">{option.label}</span>
              <span className="mt-0.5 block text-xs text-ink-muted">{option.hint}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn-secondary w-full" onClick={onClose}>
          Volver
        </button>
      </div>
    </dialog>
  );
}
