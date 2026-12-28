"use client";

import { useEffect, useState } from "react";
import { clientApiDelete, clientApiGet, clientApiPatch, clientApiPost } from "@/lib/api-client";

type AgentUser = {
  userId: string;
  slug: string | null;
  displayName: string | null;
  monthlyLimitUsd: number;
  usedUsd: number;
};

const usd = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Va aparte del resto del admin: si la API publicada es anterior, falla solo esta sección. */
export function AgentUsers() {
  const [users, setUsers] = useState<AgentUser[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    clientApiGet<{ configured: boolean; users: AgentUser[] }>("/admin/agent-users")
      .then((data) => {
        if (!active) return;
        setConfigured(data.configured);
        setUsers(data.users);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "No se pudo cargar el asistente.");
      });
    return () => {
      active = false;
    };
  }, []);

  async function run(work: () => Promise<{ users: AgentUser[] }>) {
    setBusy(true);
    setError(null);
    try {
      setUsers((await work()).users);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-ink">Asistente</h2>
        <p className="page-lede">
          Solo estas personas ven el chat. Cada una tiene un tope de gasto por mes, en dólares.
        </p>
      </div>
      {!configured ? (
        <p className="text-sm text-amber-200">
          Falta cargar ANTHROPIC_API_KEY en la API. Hasta entonces el chat aparece, pero no responde.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      ) : null}
      {users && users.length > 0 ? (
        <ul className="card space-y-3">
          {users.map((user) => (
            <li key={user.userId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
              <span className="min-w-0">
                {user.displayName ?? "Sin nombre"} · @{user.slug}
                <span className="block text-xs text-ink-muted">
                  Usó US$ {usd.format(user.usedUsd)} este mes
                </span>
              </span>
              <span className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-ink-muted">
                  Tope US$
                  <input
                    key={user.monthlyLimitUsd}
                    type="number"
                    min={0}
                    max={1000}
                    step="0.5"
                    className="input-field w-20 py-1.5"
                    defaultValue={user.monthlyLimitUsd}
                    disabled={busy}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                    onBlur={(event) => {
                      const input = event.currentTarget;
                      const next = input.valueAsNumber;
                      if (next === user.monthlyLimitUsd) return;
                      if (!Number.isFinite(next)) {
                        input.value = String(user.monthlyLimitUsd);
                        return;
                      }
                      void run(() =>
                        clientApiPatch(`/admin/agent-users/${user.userId}`, { monthlyLimitUsd: next }),
                      ).then((saved) => {
                        if (!saved) input.value = String(user.monthlyLimitUsd);
                      });
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="text-xs text-ink-faint hover:text-ink"
                  disabled={busy}
                  onClick={() => void run(() => clientApiDelete(`/admin/agent-users/${user.userId}`))}
                >
                  Quitar
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {users && users.length === 0 ? (
        <p className="text-sm text-ink-muted">Todavía no hay nadie habilitado.</p>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => clientApiPost("/admin/agent-users", { slug })).then((saved) => {
            if (saved) setSlug("");
          });
        }}
      >
        <input
          className="input-field"
          placeholder="usuario"
          aria-label="Usuario a habilitar"
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          required
        />
        <button type="submit" className="btn-secondary shrink-0" disabled={busy}>
          Habilitar
        </button>
      </form>
    </section>
  );
}
