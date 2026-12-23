import Link from "next/link";
import { personAgendaHref, type AgendaVista } from "@/lib/person-agenda";

const VISTAS: { id: AgendaVista; label: string }[] = [
  { id: "lista", label: "Lista" },
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mes" },
];

export function AgendaVistaSwitch({
  slug,
  current,
  fecha,
  basePath,
}: {
  slug?: string;
  current: AgendaVista;
  fecha?: string;
  basePath?: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label="Vista de calendario">
      {VISTAS.map((vista) => {
        const href = slug
          ? personAgendaHref(slug, { vista: vista.id, fecha })
          : `${basePath ?? "/mi-agenda"}?vista=${vista.id}${fecha ? `&fecha=${fecha}` : ""}`;
        return (
          <Link
            key={vista.id}
            href={href}
            scroll={false}
            role="radio"
            aria-checked={current === vista.id}
            className={`seg-opt ${current === vista.id ? "seg-opt-on" : ""}`}
          >
            {vista.label}
          </Link>
        );
      })}
    </div>
  );
}
