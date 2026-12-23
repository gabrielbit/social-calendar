"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { TrackLink } from "@/components/analytics/TrackLink";
import { loginDestination } from "@/lib/auth-return";

export function SignInLink() {
  const pathname = usePathname();
  const params = useSearchParams();
  const search = params.toString();
  const next = loginDestination(pathname + (search ? `?${search}` : ""));
  const href = next === "/" ? "/auth/login" : `/auth/login?next=${encodeURIComponent(next)}`;

  return (
    <TrackLink
      href={href}
      origen="nav"
      accion="abrir"
      objeto="acceso"
      className="px-2 py-1.5 text-xs text-ink-muted transition-colors hover:text-ink sm:text-sm"
    >
      Entrar
    </TrackLink>
  );
}
