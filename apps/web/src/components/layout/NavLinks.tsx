"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { track } from "@/lib/analytics";

export function NavLinks({ profile, signedIn }: { profile: string; signedIn: boolean }) {
  const path = usePathname();
  const items = [
    { label: "Lo último", href: "/", active: path === "/", objeto: "muro" },
    { label: "Calendario", href: "/mi-agenda", active: path === "/mi-agenda", objeto: "calendario" },
    { label: "Explorar", href: "/explorar", active: path === "/explorar", objeto: "explorar" },
    ...(signedIn ? [{ label: "Perfil", href: profile, active: path === profile, objeto: "perfil" }] : []),
  ];

  return (
    <nav className="flex items-center gap-0.5 sm:gap-3" aria-label="Principal">
      {items.map(({ label, href, active, objeto }) => (
        <Link
          key={label}
          href={href}
          aria-current={active ? "page" : undefined}
          onClick={() => track("nav", "abrir", objeto)}
          className={`rounded-full px-1.5 py-2 text-xs sm:px-3 sm:text-sm ${active ? "bg-accent-soft text-accent" : "text-ink-muted hover:text-ink"}`}
        >
          {label}
        </Link>
      ))}
      <Link
        className="btn-primary ml-1 size-8 p-0 sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
        href="/events/new"
        aria-label="Publicar un plan"
        onClick={() => track("nav", "crear", "evento")}
      >
        <Plus size={16} />
        <span className="hidden sm:inline">Publicar</span>
      </Link>
    </nav>
  );
}
