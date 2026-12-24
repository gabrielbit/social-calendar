"use client";

import { useMemo, useState } from "react";
import {
  clientApiDelete,
  clientApiGet,
  clientApiPatch,
  clientApiPost,
} from "@/lib/api-client";

type Place = {
  venueId: string;
  name: string;
  slug: string | null;
  kind: string;
  address: string | null;
  city: string | null;
  zone: string | null;
  websiteUrl: string | null;
  eventCount: number;
  watch: boolean;
  lastSyncedAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  sources: Array<{ id: string; kind: string; url: string; enabled: boolean }>;
};

type Criterion = {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
};

type AdminUser = {
  userId: string;
  slug: string | null;
  displayName: string | null;
};

type Review = {
  id: string;
  venueName: string | null;
  reasons: string[];
  candidate: { title?: string | null; startsAt?: string | null; sourceUrl?: string | null };
  existingEventId: string | null;
};

type Run = {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  summary: Record<string, unknown>;
};

export type AdminOverview = {
  publisher: { name: string; slug: string };
  sourceSlugs: string[];
  places: Place[];
  criteria: Criterion[];
  admins: AdminUser[];
  reviews: Review[];
  runs: Run[];
  minConfidence: number;
};

const SOURCE_KINDS = [
  { value: "website", label: "Web" },
  { value: "agenda", label: "Agenda" },
  { value: "instagram", label: "Instagram" },
  { value: "tickets", label: "Entradas" },
  { value: "ics", label: "ICS" },
];

export function AdminPanel({ initial }: { initial: AdminOverview }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newPlace, setNewPlace] = useState({ name: "", websiteUrl: "", address: "", city: "CABA" });
  const [sourceDrafts, setSourceDrafts] = useState<Record<string, { kind: string; url: string }>>({});
  const [adminSlug, setAdminSlug] = useState("");
  const [minConfidence, setMinConfidence] = useState(String(initial.minConfidence));

  const watched = useMemo(() => data.places.filter((place) => place.watch).length, [data.places]);

  async function reload() {
    const next = await clientApiGet<AdminOverview>("/admin/overview");
    setData(next);
    setMinConfidence(String(next.minConfidence));
  }

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await work();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar la acción");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-10">
      {error ? <p className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p> : null}

      <section className="card space-y-3">
        <h2 className="text-lg font-semibold text-ink">Publicador</h2>
        <p className="text-sm text-ink-muted">
          Los eventos del catálogo se publican como <strong className="text-ink">{data.publisher.name}</strong>
          {" "}(@{data.publisher.slug}). Hoy hay {data.places.length} lugares cargados y {watched} en seguimiento.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={Boolean(busy)}
            onClick={() => void run("reassign", async () => { await clientApiPost("/admin/reassign", {}); })}
          >
            Reasignar catálogo a {data.publisher.name}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={Boolean(busy)}
            onClick={() => void run("sync", async () => { await clientApiPost("/admin/sync", {}); })}
          >
            Correr actualización ahora
          </button>
        </div>
        <p className="text-xs text-ink-faint">
          Perfiles de origen actuales: {data.sourceSlugs.map((slug) => `@${slug}`).join(", ")}
        </p>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-ink">Lugares</h2>
          <p className="page-lede">Marcá cuáles tiene que mantener al día el agente. Cada lugar necesita al menos una URL fuente.</p>
        </div>

        <form
          className="card grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run("create-place", async () => {
              await clientApiPost("/admin/places", {
                name: newPlace.name,
                websiteUrl: newPlace.websiteUrl || undefined,
                address: newPlace.address || undefined,
                city: newPlace.city || undefined,
                watch: true,
              });
              setNewPlace({ name: "", websiteUrl: "", address: "", city: "CABA" });
            });
          }}
        >
          <input className="input-field" placeholder="Nombre del lugar" value={newPlace.name} onChange={(e) => setNewPlace({ ...newPlace, name: e.target.value })} required />
          <input className="input-field" placeholder="Web o agenda" value={newPlace.websiteUrl} onChange={(e) => setNewPlace({ ...newPlace, websiteUrl: e.target.value })} />
          <input className="input-field" placeholder="Dirección" value={newPlace.address} onChange={(e) => setNewPlace({ ...newPlace, address: e.target.value })} />
          <input className="input-field" placeholder="Ciudad" value={newPlace.city} onChange={(e) => setNewPlace({ ...newPlace, city: e.target.value })} />
          <button type="submit" className="btn-accent sm:col-span-2" disabled={Boolean(busy)}>Agregar lugar</button>
        </form>

        <div className="space-y-3">
          {data.places.map((place) => {
            const draft = sourceDrafts[place.venueId] ?? { kind: "agenda", url: "" };
            return (
              <article key={place.venueId} className="card space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-medium text-ink">{place.name}</h3>
                    <p className="text-sm text-ink-muted">
                      {[place.address, place.zone, place.city].filter(Boolean).join(" · ") || "Sin dirección"}
                      {" · "}
                      {place.eventCount} eventos
                    </p>
                    {place.lastStatus ? (
                      <p className="mt-1 text-xs text-ink-faint">
                        Última corrida: {place.lastStatus}
                        {place.lastError ? ` · ${place.lastError}` : ""}
                      </p>
                    ) : null}
                  </div>
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={place.watch}
                      disabled={Boolean(busy)}
                      onChange={(event) => {
                        const watch = event.target.checked;
                        void run(`watch-${place.venueId}`, async () => {
                          await clientApiPatch(`/admin/places/${place.venueId}`, { watch });
                        });
                      }}
                    />
                    Mantener actualizado
                  </label>
                </div>

                <ul className="space-y-1 text-sm text-ink-muted">
                  {place.sources.length === 0 ? <li>Sin fuentes todavía.</li> : null}
                  {place.sources.map((source) => (
                    <li key={source.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{source.kind} · {source.url}</span>
                      <button
                        type="button"
                        className="text-xs text-ink-faint hover:text-ink"
                        onClick={() => void run(`del-${source.id}`, async () => { await clientApiDelete(`/admin/sources/${source.id}`); })}
                      >
                        Quitar
                      </button>
                    </li>
                  ))}
                </ul>

                <form
                  className="flex flex-col gap-2 sm:flex-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(`src-${place.venueId}`, async () => {
                      await clientApiPost(`/admin/places/${place.venueId}/sources`, draft);
                      setSourceDrafts((current) => ({ ...current, [place.venueId]: { kind: "agenda", url: "" } }));
                    });
                  }}
                >
                  <select
                    className="input-field sm:w-36"
                    value={draft.kind}
                    onChange={(e) => setSourceDrafts((current) => ({ ...current, [place.venueId]: { ...draft, kind: e.target.value } }))}
                  >
                    {SOURCE_KINDS.map((kind) => (
                      <option key={kind.value} value={kind.value}>{kind.label}</option>
                    ))}
                  </select>
                  <input
                    className="input-field"
                    placeholder="https://"
                    value={draft.url}
                    onChange={(e) => setSourceDrafts((current) => ({ ...current, [place.venueId]: { ...draft, url: e.target.value } }))}
                    required
                  />
                  <button type="submit" className="btn-secondary" disabled={Boolean(busy)}>Sumar fuente</button>
                </form>
              </article>
            );
          })}
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-ink">Criterios de revisión</h2>
          <p className="page-lede">El agente intenta publicar o modificar. Solo manda a revisión lo que actives acá.</p>
        </div>
        <div className="card space-y-4">
          {data.criteria.map((criterion) => (
            <label key={criterion.key} className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1"
                checked={criterion.enabled}
                disabled={Boolean(busy)}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  void run(`crit-${criterion.key}`, async () => {
                    await clientApiPatch("/admin/criteria", {
                      items: [{ key: criterion.key, enabled }],
                    });
                  });
                }}
              />
              <span>
                <span className="block text-sm font-medium text-ink">{criterion.label}</span>
                <span className="block text-sm text-ink-muted">{criterion.description}</span>
              </span>
            </label>
          ))}
          <label className="block text-sm text-ink">
            Confianza mínima
            <input
              className="input-field mt-2 max-w-xs"
              type="number"
              min="0.1"
              max="1"
              step="0.05"
              value={minConfidence}
              onChange={(e) => setMinConfidence(e.target.value)}
              onBlur={() => {
                const value = Number(minConfidence);
                if (!Number.isFinite(value)) return;
                void run("confidence", async () => {
                  await clientApiPatch("/admin/criteria", { items: [], minConfidence: value });
                });
              }}
            />
          </label>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-ink">Cola de revisión</h2>
          <p className="page-lede">Hallazgos que el agente no publicó solo, según los criterios activos.</p>
        </div>
        {data.reviews.length === 0 ? <p className="text-sm text-ink-muted">No hay nada pendiente.</p> : null}
        {data.reviews.map((review) => (
          <article key={review.id} className="card space-y-2">
            <h3 className="font-medium text-ink">{review.candidate.title || "Sin título"}</h3>
            <p className="text-sm text-ink-muted">
              {review.venueName ?? "Lugar"} · {review.candidate.startsAt ?? "sin fecha"}
            </p>
            <p className="text-xs text-ink-faint">{review.reasons.join(" · ")}</p>
            {review.candidate.sourceUrl ? <p className="truncate text-xs text-ink-faint">{review.candidate.sourceUrl}</p> : null}
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={() => void run(`pub-${review.id}`, async () => { await clientApiPost(`/admin/reviews/${review.id}`, { action: "publish" }); })}>
                Publicar
              </button>
              <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => void run(`dis-${review.id}`, async () => { await clientApiPost(`/admin/reviews/${review.id}`, { action: "dismiss" }); })}>
                Descartar
              </button>
            </div>
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-ink">Admins</h2>
          <p className="page-lede">Sumá usuarios por su nombre de perfil. Tiene que quedar al menos uno.</p>
        </div>
        <ul className="card space-y-2">
          {data.admins.map((admin) => (
            <li key={admin.userId} className="flex items-center justify-between gap-2 text-sm">
              <span>{admin.displayName ?? "Sin nombre"} · @{admin.slug}</span>
              <button
                type="button"
                className="text-xs text-ink-faint hover:text-ink"
                onClick={() => void run(`rm-admin-${admin.userId}`, async () => { await clientApiDelete(`/admin/users/${admin.userId}`); })}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run("add-admin", async () => {
              await clientApiPost("/admin/users", { slug: adminSlug });
              setAdminSlug("");
            });
          }}
        >
          <input className="input-field" placeholder="usuario" value={adminSlug} onChange={(e) => setAdminSlug(e.target.value)} required />
          <button type="submit" className="btn-secondary" disabled={Boolean(busy)}>Sumar admin</button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-ink">Últimas corridas</h2>
        {data.runs.length === 0 ? <p className="text-sm text-ink-muted">Todavía no hubo corridas.</p> : null}
        {data.runs.map((runItem) => (
          <p key={runItem.id} className="text-sm text-ink-muted">
            {new Date(runItem.started_at).toLocaleString("es-AR")} · {runItem.status} · {JSON.stringify(runItem.summary)}
          </p>
        ))}
      </section>
    </div>
  );
}
