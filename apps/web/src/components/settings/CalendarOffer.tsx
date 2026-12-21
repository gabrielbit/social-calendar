"use client";

import { useEffect, useState } from "react";
import { clientApiGet, clientApiPost } from "@/lib/api-client";
import { track } from "@/lib/analytics";

const names = { google: "Google Calendar", microsoft: "Microsoft Outlook" };
type Provider = keyof typeof names;
type Connection = {
  provider: Provider;
  email: string;
  status: "active" | "disconnecting" | "disconnected" | "reconnect";
  pending: boolean;
  manualCleanup: boolean;
  cleanupRequested: boolean;
};
type Status = {
  available: Provider[];
  connections: Connection[];
  count: number;
  eligible: boolean;
  dismissed: boolean;
};
const messages: Record<string, string> = {
  cancelled: "No se dio permiso. Tus «Voy» no cambiaron.",
  account: "La cuenta no coincide o no comparte su correo. Revisá el destino.",
  busy: "Usá la misma cuenta de calendario y volvé a intentar en unos minutos.",
  error: "No se pudo conectar el calendario. Tus «Voy» no cambiaron.",
};

function label(c: Connection) {
  if (c.status === "disconnected") return "Desconectado";
  if (c.status === "disconnecting") return c.cleanupRequested ? "Retiro de copias pendiente" : "Desconexión pendiente";
  if (c.status === "reconnect") return "Requiere reconexión";
  return c.pending ? "Pendiente" : "Sincronizado";
}

export function CalendarOffer({ occurrenceId }: { occurrenceId: string }) {
  return <CalendarPanel key={occurrenceId} occurrenceId={occurrenceId} />;
}

export function CalendarSettings() {
  return <CalendarPanel />;
}

function CalendarPanel({ occurrenceId }: { occurrenceId?: string }) {
  const [status, setStatus] = useState<Status>();
  const [selected, select] = useState<Provider>();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, refresh] = useState(0);
  const enabled = process.env.NEXT_PUBLIC_CALENDAR_SYNC_ENABLED === "true";

  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    const result = url.searchParams.get("calendar");
    if (result) {
      setNotice(messages[result] ?? "");
      url.searchParams.delete("calendar");
      window.history.replaceState(window.history.state, "", url);
    }
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const query = occurrenceId ? `?occurrenceId=${encodeURIComponent(occurrenceId)}` : "";
        const next = await clientApiGet<Status>(`/calendar/status${query}`);
        if (disposed) return;
        setStatus(next);
        if (next.connections?.some((item) =>
          item.status === "disconnecting" || (item.status === "active" && item.pending))) {
          timer = setTimeout(load, 10_000);
        }
      } catch {
        if (!disposed) {
          setStatus(undefined);
          setError("No se pudo comprobar el estado del calendario.");
        }
      }
    };
    void load();
    const reload = () => refresh((value) => value + 1);
    window.addEventListener("calendar-change", reload);
    window.addEventListener("focus", reload);
    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener("calendar-change", reload);
      window.removeEventListener("focus", reload);
    };
  }, [enabled, occurrenceId, revision]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      select(undefined);
      window.dispatchEvent(new Event("calendar-change"));
    } catch {
      setError("No se pudo completar la acción. Tus «Voy» no cambiaron.");
    } finally {
      setBusy(false);
    }
  }

  if (!enabled || !status?.available.length) {
    return error && !occurrenceId ? <p role="alert">{error}</p> : null;
  }
  const linked = status.connections.filter((item) => item.status !== "disconnected");
  const offer = !occurrenceId || (!status.dismissed && !linked.length && status.eligible);
  const choices = offer ? status.available : linked.map((item) => item.provider);
  if (!choices.length && !notice) return null;

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-surface p-4 text-sm">
      {notice && <p role="status">{notice}</p>}
      {offer && (
        <p>Podemos mantener actualizados los planes a los que vas. No se copiarán tus otros guardados.</p>
      )}
      {choices.map((provider) => {
        const account = status.connections.find((item) => item.provider === provider);
        const stopping = account?.status === "disconnecting";
        const active = account?.status === "active";
        const reconnect = account?.status === "reconnect";
        const expanded = provider === selected;
        const manage = !occurrenceId || reconnect;
        const disconnect = (cleanup: boolean) => act(async () => {
          await clientApiPost(`/calendar/${provider}/disconnect`, { cleanup });
        });
        return (
          <div key={provider} className="space-y-2">
            {account && (
              <p role="status">
                {names[provider]} · {label(account)}
                {!occurrenceId && <span className="block break-all text-xs text-ink-muted">{account.email}</span>}
              </p>
            )}
            {account?.manualCleanup && (
              <p className="text-xs">
                No podemos garantizar el retiro de las copias. Revisá «Agenda Comunidad · Voy» en {names[provider]} y borrá las copias futuras manualmente.
              </p>
            )}
            {account?.status === "disconnected" && provider === "microsoft" && (
              <p className="text-xs">También podés quitar el permiso de Agenda Comunidad en Aplicaciones y servicios de tu cuenta Microsoft.</p>
            )}
            {!stopping && (manage || !account) && (
              <button type="button" className="btn-secondary" disabled={busy} aria-expanded={expanded}
                onClick={() => {
                  select(expanded ? undefined : provider);
                  setEmail(account?.email ?? "");
                }}>
                {expanded ? "Cerrar" : active ? "Desconectar" : `${reconnect ? "Reconectar" : "Conectar"} ${names[provider]}`}
              </button>
            )}
            {expanded && !stopping && (
              <div className="space-y-3 text-ink-muted">
                {!active && (
                  <>
                    <label className="block">
                      Cuenta de destino en {names[provider]}
                      <input className="input-field mt-1" inputMode="email" autoComplete="email"
                        value={email} onChange={(e) => setEmail(e.target.value)} />
                    </label>
                    {account?.cleanupRequested ? (
                      <p>Reconectá para terminar de retirar las copias y detener la sincronización.</p>
                    ) : (
                      <p>
                        Se enviarán {status.count} fechas futuras marcadas «Voy» y las próximas que confirmes
                        al calendario separado «Agenda Comunidad · Voy». Incluye título, horario, zona, lugar y enlace.
                        Quien tenga acceso a ese calendario podrá verlas.
                      </p>
                    )}
                    <p>
                      {provider === "microsoft" ? "Microsoft pide acceso de lectura y escritura a calendarios. " : ""}
                      Solo administramos nuestras copias. No importamos reuniones, comentarios ni datos de grupos.
                    </p>
                    <button type="button" className="btn-primary" disabled={busy || !email.trim().includes("@")}
                      onClick={() => act(async () => {
                        track(occurrenceId ? "ficha" : "ajustes", "conectar", "calendario", { valor: provider });
                        const res = await fetch(`/auth/${provider}-calendar`, {
                          method: "POST", headers: { "Content-Type": "application/json", "x-calendar": "connect" },
                          body: JSON.stringify({ email: email.trim(), occurrenceId }),
                        });
                        if (!res.ok) throw new Error();
                        window.location.assign((await res.json()).url);
                      })}>
                      Continuar a {names[provider]}
                    </button>
                  </>
                )}
                {(active || reconnect) && (
                  <div className="flex flex-wrap gap-2">
                    <p>
                      Al desconectar se detienen las actualizaciones. No cambian tus «Voy» ni las fechas pasadas.
                      {provider === "microsoft" && " Después, revocá el permiso en tu cuenta Microsoft."}
                    </p>
                    {active && <button type="button" className="btn-secondary" disabled={busy}
                      onClick={() => { track(occurrenceId ? "ficha" : "ajustes", "desconectar", "calendario", { valor: "retirar" }); disconnect(true); }}>Retirar copias futuras y desconectar</button>}
                    <button type="button" className="btn-secondary" disabled={busy}
                      onClick={() => { track(occurrenceId ? "ficha" : "ajustes", "desconectar", "calendario", { valor: "conservar" }); disconnect(false); }}>Desconectar sin retirar copias</button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {offer && occurrenceId && (
        <button className="btn-secondary" type="button" disabled={busy}
          onClick={() => act(async () => { await clientApiPost("/calendar/dismiss", {}); })}>
          Ahora no
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
