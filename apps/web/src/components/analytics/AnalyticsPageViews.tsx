"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { origenDesdeUbicacion, track, trackPagina } from "@/lib/analytics";
import { createClient } from "@/lib/supabase/client";

export function AnalyticsPageViews() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const seen = useRef("");
  const first = useRef(true);

  useEffect(() => {
    const search = searchParams.toString();
    const key = `${pathname}?${search}`;
    let active = true;

    void createClient()
      .auth.getSession()
      .then(({ data }) => {
        if (!active || seen.current === key) return;
        seen.current = key;
        const origen = origenDesdeUbicacion(pathname, search, Boolean(data.session));
        trackPagina(origen, { logueado: Boolean(data.session) });
        if (first.current) {
          first.current = false;
          return;
        }
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({
          event: "page_view",
          page_path: pathname.startsWith("/invitacion/")
            ? "/invitacion"
            : pathname.replace(/\/e\/[^/]+/, "/e").replace(/\/a\/[^/]+/, "/a").replace(/\/l\/[^/]+/, "/l"),
        });
      })
      .catch(() => {
        if (!active || seen.current === key) return;
        seen.current = key;
        track(origenDesdeUbicacion(pathname, search, false), "ver", "pagina");
      });

    return () => {
      active = false;
    };
  }, [pathname, searchParams]);

  return null;
}
