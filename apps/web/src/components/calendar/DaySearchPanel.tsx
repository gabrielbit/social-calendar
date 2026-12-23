import Link from "next/link";
import { Plus, Search } from "lucide-react";

type DaySearchPanelProps = {
  dayKey: string;
  label: string;
  fill?: boolean;
  allowCreate?: boolean;
};

export function DaySearchPanel({ dayKey, label, fill = false, allowCreate = true }: DaySearchPanelProps) {
  return (
    <div
      className={[
        "flex min-h-0 flex-col gap-2 rounded-lg border border-dashed border-border p-3",
        fill ? "flex-1" : "flex-none",
      ].join(" ")}
    >
      <p className="text-center text-[12px] text-ink-faint">Nada agendado el {label}</p>
      <Link
        href={`/?fecha=${dayKey}`}
        className="flex items-center justify-center gap-2 rounded-md border border-accent/40 bg-accent-soft px-2.5 py-2 text-[13px] text-accent hover:border-accent"
      >
        <Search className="size-3.5 shrink-0" aria-hidden />
        Buscar planes del {label}
      </Link>
      {allowCreate ? (
        <Link
          href={`/events/new?date=${dayKey}`}
          className="flex items-center justify-center gap-2 rounded-md border border-border px-2.5 py-2 text-[13px] text-ink-muted hover:border-accent hover:text-accent"
        >
          <Plus className="size-3.5 shrink-0" aria-hidden />
          Crear un plan el {label}
        </Link>
      ) : null}
    </div>
  );
}
