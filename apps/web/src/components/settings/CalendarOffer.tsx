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
  syncGoing: boolean;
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
  if (!c.syncGoing) return c.pending ? "Retiro de copias pendiente" : "Conectado · sin alta automática";
  return c.pending ? "Pendiente" : "Sincronizado";
}

export function CalendarOffer({ occurrenceId }: { occurrenceId: string }) {
  return <CalendarPanel key={occurrenceId} occurrenceId={occurrenceId} />;
}

export function CalendarSettings({ className = "" }: { className?: string }) {
  return <CalendarPanel className={className} />;
}

function CalendarPanel({ occurrenceId, className = "" }: { occurrenceId?: string; className?: string }) {
  const [status, setStatus] = useState<Status>();
  const [selected, select] = useState<Provider>();
  const [email, setEmail] = useState("");
  const [syncGoing, setSyncGoing] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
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
  }, [occurrenceId, revision]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      select(undefined);
      setSyncGoing(undefined);
      window.dispatchEvent(new Event("calendar-change"));
    } catch {
      setError("No se pudo completar la acción. Tus «Voy» no cambiaron.");
    } finally {
      setBusy(false);
    }
  }

  if (!status) {
    return error && !occurrenceId ? (
      <section id={occurrenceId ? undefined : "calendario"} className={`rounded-2xl border border-border bg-surface p-4 text-sm ${className}`.trim()}>
        <h2 className="text-sm font-medium text-ink">Calendario</h2>
        <p className="mt-2" role="alert">{error}</p>
      </section>
    ) : null;
  }
  if (!status.available.length) {
    return occurrenceId ? null : (
      <section id="calendario" className={`rounded-2xl border border-border bg-surface p-4 text-sm ${className}`.trim()}>
        <h2 className="text-sm font-medium text-ink">Calendario</h2>
        <p className="mt-1 text-xs text-ink-muted">La conexión con Google Calendar no está disponible en este momento.</p>
      </section>
    );
  }
  const linked = (status.connections ?? []).filter((item) => item.status !== "disconnected");
  const offer = !occurrenceId || (!status.dismissed && !linked.length && status.eligible);
  const choices = offer ? status.available : linked.map((item) => item.provider);
  if (!choices.length && !notice) return null;
  const connected = linked.some((item) => item.status === "active" || item.status === "reconnect" || item.status === "disconnecting");

  return (
    <section id={occurrenceId ? undefined : "calendario"} className={`space-y-3 rounded-2xl border border-border bg-surface p-4 text-sm ${className}`.trim()}>
      {!occurrenceId && (
        <div>
          <h2 className="text-sm font-medium text-ink">{connected ? "Calendario conectado" : "Calendario"}</h2>
          <p className="mt-1 text-xs text-ink-muted">
            {connected
              ? "Tu calendario está vinculado. Podés cambiar el alta de «Voy» o desconectarlo cuando quieras."
              : "Conectá Google Calendar u Outlook. Después elegís si, al marcar «Voy», el plan se agrega solo."}
          </p>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {offer && occurrenceId && (
        <p>Podés conectar tu calendario y elegir si, al marcar «Voy», el plan se agrega solo.</p>
      )}
      {choices.map((provider) => {
        const account = status.connections.find((item) => item.provider === provider);
        const stopping = account?.status === "disconnecting";
        const active = account?.status === "active";
        const reconnect = account?.status === "reconnect";
        const expanded = provider === selected;
        const manage = !occurrenceId || reconnect;
        const finishingCleanup = Boolean(account?.cleanupRequested);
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
                No podemos garantizar el retiro de las copias. Revisá «Agenda Social · Voy» en {names[provider]} y borrá las copias futuras manualmente.
              </p>
            )}
            {account?.status === "disconnected" && provider === "microsoft" && (
              <p className="text-xs">También podés quitar el permiso de Agenda Social en Aplicaciones y servicios de tu cuenta Microsoft.</p>
            )}
            {active && !occurrenceId && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={account.syncGoing}
                  disabled={busy}
                  onChange={(event) => {
                    const enabledGoing = event.target.checked;
                    void act(async () => {
                      track("ajustes", "cambiar", "calendario", { valor: enabledGoing ? "alta" : "sin-alta" });
                      await clientApiPost(`/calendar/${provider}/going-sync`, { enabled: enabledGoing });
                    });
                  }}
                />
                <span>
                  Al marcar «Voy», agregar el plan automáticamente a {names[provider]}.
                  <span className="mt-1 block text-xs text-ink-muted">
                    Podés dejar el calendario conectado y tener esta opción apagada. Si la apagás, se retiran las copias futuras.
                  </span>
                </span>
              </label>
            )}
            {!stopping && !active && (manage || !account) && (
              <button type="button" className="btn-secondary" disabled={busy} aria-expanded={expanded}
                onClick={() => {
                  select(expanded ? undefined : provider);
                  setEmail(account?.email ?? "");
                  setSyncGoing(undefined);
                }}>
                {expanded ? "Cerrar" : `${reconnect ? "Reconectar" : "Conectar"} ${names[provider]}`}
              </button>
            )}
            {(expanded || (active && !occurrenceId)) && !stopping && (
              <div className="space-y-3 text-ink-muted">
                {!active && (
                  <>
                    <label className="block">
                      Cuenta de destino en {names[provider]}
                      <input className="input-field mt-1" inputMode="email" autoComplete="email"
                        value={email} onChange={(e) => setEmail(e.target.value)} />
                    </label>
                    {finishingCleanup ? (
                      <p>Reconectá para terminar de retirar las copias y detener la sincronización.</p>
                    ) : (
                      <>
                        <fieldset className="space-y-2">
                          <legend className="text-ink">
                            Al marcar «Voy», ¿querés que el plan se agregue automáticamente a tu calendario?
                          </legend>
                          <label className="flex items-start gap-2">
                            <input type="radio" name={`sync-going-${provider}`} className="mt-1"
                              checked={syncGoing === true} onChange={() => setSyncGoing(true)} />
                            <span>Sí. Se copian los «Voy» futuros y los que marques después.</span>
                          </label>
                          <label className="flex items-start gap-2">
                            <input type="radio" name={`sync-going-${provider}`} className="mt-1"
                              checked={syncGoing === false} onChange={() => setSyncGoing(false)} />
                            <span>No. El calendario queda conectado y podés activar el alta después en tu perfil.</span>
                          </label>
                        </fieldset>
                        {syncGoing === true && (
                          <p>
                            Se enviarán {status.count} fechas futuras marcadas «Voy» y las próximas que confirmes
                            al calendario separado «Agenda Social · Voy». Incluye título, horario, zona, lugar y enlace.
                            Quien tenga acceso a ese calendario podrá verlas.
                          </p>
                        )}
                        {syncGoing === false && (
                          <p>No se copiará ningún «Voy» mientras esta opción esté apagada.</p>
                        )}
                      </>
                    )}
                    <p>
                      {provider === "microsoft" ? "Microsoft pide acceso de lectura y escritura a calendarios. " : ""}
                      Solo administramos nuestras copias. No importamos reuniones, comentarios ni datos de grupos.
                    </p>
                    <button type="button" className="btn-primary"
                      disabled={busy || !email.trim().includes("@") || (!finishingCleanup && syncGoing === undefined)}
                      onClick={() => act(async () => {
                        track(occurrenceId ? "ficha" : "ajustes", "conectar", "calendario", { valor: provider });
                        const res = await fetch(`/auth/${provider}-calendar`, {
                          method: "POST", headers: { "Content-Type": "application/json", "x-calendar": "connect" },
                          body: JSON.stringify({
                            email: email.trim(),
                            occurrenceId,
                            syncGoing: finishingCleanup ? account?.syncGoing ?? true : syncGoing,
                          }),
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
