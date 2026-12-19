"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";

export function NavLinks({profile,wallOnHome}:{profile:string;wallOnHome:boolean}) {
  const path=usePathname();
  const params=useSearchParams();
  const wallHref=wallOnHome?"/":"/?muro=1";
  const onWall=path==="/"&&(wallOnHome||params.get("muro")==="1"||params.has("fecha"));
  return <nav className="flex items-center gap-0.5 sm:gap-3" aria-label="Principal">
    {[
      {label:"Lo último",href:wallHref,active:onWall||path==="/explorar"},
      {label:"Calendario",href:"/mi-agenda",active:path==="/mi-agenda"},
      {label:"Perfil",href:profile,active:path===profile},
    ].map(({label,href,active})=>
      <Link key={label} href={href} aria-current={active?"page":undefined}
        className={`rounded-full px-1.5 py-2 text-xs sm:px-3 sm:text-sm ${active?"bg-accent-soft text-accent":"text-ink-muted hover:text-ink"}`}>
        {label}
      </Link>)}
    <Link className="btn-primary ml-1 size-8 p-0 sm:h-auto sm:w-auto sm:px-3 sm:py-1.5" href="/events/new" aria-label="Publicar un plan">
      <Plus size={16}/><span className="hidden sm:inline">Publicar</span>
    </Link>
  </nav>;
}
