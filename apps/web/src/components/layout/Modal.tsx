"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

type ModalProps = {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** En el celular sale desde abajo, como un menú del sistema. */
  sheet?: boolean;
};

export function Modal({ title, description, onClose, children, className, sheet = false }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (element && !element.open) element.showModal();
  }, []);

  // Fuera del árbol: el disparador puede vivir dentro de un párrafo o de otra ventana.
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      className={cn("app-modal", sheet && "app-modal-sheet")}
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => {
        // El diálogo puede estar dentro de una tarjeta o de la ficha de un evento.
        event.stopPropagation();
        if (event.target === event.currentTarget) ref.current?.close();
      }}
    >
      <div
        className={cn(
          "app-modal-panel flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-surface text-left text-ink shadow-ds-lg",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <h2 className="text-base font-medium text-ink">{title}</h2>
            {description ? <p className="mt-0.5 text-pretty text-sm text-ink-muted">{description}</p> : null}
          </div>
          <button
            type="button"
            className="-mr-1.5 shrink-0 rounded-lg p-1.5 text-ink-muted hover:text-ink"
            onClick={() => ref.current?.close()}
            aria-label="Cerrar"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
