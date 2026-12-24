"use client";

import { useEffect, useState } from "react";
import { AdminPanel, type AdminOverview } from "@/components/admin/AdminPanel";
import { adminAccessMessage } from "@/lib/admin-access";
import { clientApiGet } from "@/lib/api-client";

export function AdminLoader() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    clientApiGet<AdminOverview>("/admin/overview")
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : "No se pudo abrir el admin.";
        setError(adminAccessMessage(message));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <div className="card space-y-3">
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
        <p className="text-sm text-ink-muted">
          Cuando la base tenga las tablas del admin, recargá esta página.
        </p>
      </div>
    );
  }

  if (!overview) {
    return <p className="text-sm text-ink-muted">Cargando el admin…</p>;
  }

  return <AdminPanel initial={overview} />;
}
