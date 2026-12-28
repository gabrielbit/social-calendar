"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  clientApiDelete,
  clientApiGet,
  clientApiPatch,
  clientApiPost,
} from "@/lib/api-client";
import { AgentUsers } from "@/components/admin/AgentUsers";
import { similarPlaces } from "@/lib/similar-places";

type Place = {
  venueId: string;
  name: string;
  slug: string | null;
  kind: string;
  address: string | null;
  city: string | null;
  zone: string | null;
  websiteUrl: string | null;
  verified?: boolean;
  eventCount: number;
  watch: boolean;
  lastSyncedAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  sources: Array<{ id: string; kind: string; url: string; enabled: boolean }>;
};

type Claim = {
  id: string;
  role: string;
  contact: string;
  message: string | null;
  createdAt: string;
  venue: { id: string; name: string; slug: string | null; address: string | null };
  claimant: { id: string; name: string; slug: string };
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

type ReviewCandidate = {
  id: string;
  title: string;
  startsAt: string;
  endsAt?: string;
  venueName?: string | null;
  authorName?: string | null;
  authorSlug?: string | null;
  reasons: string[];
};

type Review = {
  id: string;
  venueName: string | null;
  reasons: string[];
  candidate: { title?: string | null; startsAt?: string | null; sourceUrl?: string | null };
  existingEventId: string | null;
  matchCandidates?: ReviewCandidate[];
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
  /** Falta si la API publicada es anterior a los reclamos. */
  claims?: Claim[];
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

  const [claimNotes, setClaimNotes] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});

  const claims = data.claims ?? [];
  const loose = data.places.filter((place) => place.kind !== "place");
  const publicPlaces = data.places.filter((place) => place.kind === "place");
  const duplicates = useMemo(() => similarPlaces(data.places), [data.places]);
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
          <h2 className="text-lg font-semibold text-ink">Pedidos para administrar lugares</h2>
          <p className="page-lede">Si aprobás, esa persona pasa a controlar el perfil y el lugar queda verificado.</p>
        </div>
        {claims.length === 0 ? <p className="text-sm text-ink-muted">No hay pedidos pendientes.</p> : null}
        {claims.map((claim) => (
          <article key={claim.id} className="card space-y-3">
            <div>
              <h3 className="font-medium text-ink">
                {claim.venue.slug ? (
                  <Link href={`/l/${claim.venue.slug}`} className="hover:text-accent-300">{claim.venue.name}</Link>
                ) : claim.venue.name}
              </h3>
              <p className="text-sm text-ink-muted">
                Lo pide <Link href={`/a/${claim.claimant.slug}`} className="text-ink hover:text-accent-300">{claim.claimant.name}</Link>
                {" · "}{claim.role}{" · "}{claim.contact}
              </p>
              {claim.message ? <p className="mt-1 break-words text-sm text-ink-muted">«{claim.message}»</p> : null}
            </div>
            <input
              className="input-field"
              aria-label="Nota para quien lo pidió"
              placeholder="Nota para quien lo pidió (opcional)"
              maxLength={500}
              value={claimNotes[claim.id] ?? ""}
              onChange={(e) => setClaimNotes((current) => ({ ...current, [claim.id]: e.target.value }))}
            />
            <div className="flex gap-2">
              {(["approve", "reject"] as const).map((action) => (
                <button
                  key={action}
                  type="button"
                  className={action === "approve" ? "btn-primary" : "btn-secondary"}
                  disabled={Boolean(busy)}
                  onClick={() => void run(`${action}-${claim.id}`, async () => {
                    await clientApiPost(`/admin/claims/${claim.id}`, {
                      action,
                      note: claimNotes[claim.id]?.trim() || undefined,
                    });
                  })}
                >
                  {action === "approve" ? "Aprobar" : "Rechazar"}
                </button>
              ))}
            </div>
          </article>
        ))}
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

        {loose.length > 0 ? (
          <div className="card space-y-3">
            <p className="text-pretty text-sm text-ink-muted">
              {loose.length === 1 ? "Hay 1 dirección sin perfil." : `Hay ${loose.length} direcciones sin perfil.`}
              {" "}Al convertirlas en lugares tienen página propia, se pueden seguir y aparecen en Explorar.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-secondary"
                disabled={Boolean(busy)}
                onClick={() => setSelected(selected.size === loose.length ? new Set() : new Set(loose.map((place) => place.venueId)))}
              >
                {selected.size === loose.length ? "Quitar selección" : "Seleccionar todas"}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={Boolean(busy) || selected.size === 0}
                onClick={() => void run("promote", async () => {
                  await clientApiPost("/admin/places/promote", { venueIds: [...selected] });
                  setSelected(new Set());
                })}
              >
                Convertir en lugares{selected.size > 0 ? ` (${selected.size})` : ""}
              </button>
            </div>
          </div>
        ) : null}

        <div className="space-y-3">
          {data.places.map((place) => {
            const twin = duplicates.get(place.venueId);
            const mergeInto = publicPlaces.find((other) => other.venueId === mergeTargets[place.venueId]);
            const draft = sourceDrafts[place.venueId] ?? { kind: "agenda", url: "" };
            return (
              <article key={place.venueId} className="card space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="flex flex-wrap items-center gap-2 font-medium text-ink">
                      {place.kind === "place" && place.slug ? (
                        <Link href={`/l/${place.slug}`} className="hover:text-accent-300">{place.name}</Link>
                      ) : (
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`Seleccionar ${place.name}`}
                            checked={selected.has(place.venueId)}
                            disabled={Boolean(busy)}
                            onChange={(event) => {
                              const next = new Set(selected);
                              if (event.target.checked) next.add(place.venueId);
                              else next.delete(place.venueId);
                              setSelected(next);
                            }}
                          />
                          {place.name}
                        </label>
                      )}
                      <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
                        {place.kind !== "place" ? "Dirección" : place.verified ? "Verificado" : "Lugar"}
                      </span>
                    </h3>
                    <p className="text-sm text-ink-muted">
                      {[place.address, place.zone, place.city].filter(Boolean).join(" · ") || "Sin dirección"}
                      {" · "}
                      {place.eventCount} eventos del catálogo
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

                {twin ? <p className="text-sm text-accent-300">Puede ser el mismo lugar que {twin.name}.</p> : null}
                {place.verified ? null : <details className="text-sm text-ink-muted" open={twin ? true : undefined}>
                  <summary className="cursor-pointer hover:text-ink">Unir con otro lugar</summary>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <select
                      className="input-field"
                      aria-label={`Lugar que reemplaza a ${place.name}`}
                      value={mergeTargets[place.venueId] ?? ""}
                      onChange={(e) => setMergeTargets((current) => ({ ...current, [place.venueId]: e.target.value }))}
                    >
                      <option value="">Elegí el lugar que queda</option>
                      {publicPlaces.filter((other) => other.venueId !== place.venueId).map((other) => (
                        <option key={other.venueId} value={other.venueId}>{other.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-secondary shrink-0"
                      disabled={Boolean(busy) || !mergeInto}
                      onClick={() => {
                        if (!mergeInto) return;
                        const text = `Los eventos, seguidores y fuentes de «${place.name}» pasan a «${mergeInto.name}», y «${place.name}» se borra. No se puede deshacer.`;
                        if (!window.confirm(text)) return;
                        void run(`merge-${place.venueId}`, async () => {
                          await clientApiPost(`/admin/places/${place.venueId}/merge`, { intoVenueId: mergeInto.venueId });
                        });
                      }}
                    >
                      Unir
                    </button>
                  </div>
                </details>}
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
        {error ? <p className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p> : null}
        {data.reviews.length === 0 ? <p className="text-sm text-ink-muted">No hay nada pendiente.</p> : null}
        {data.reviews.map((review) => {
          const candidates = review.matchCandidates ?? [];
          return (
          <article key={review.id} className="card space-y-2">
            <h3 className="font-medium text-ink">{review.candidate.title || "Sin título"}</h3>
            <p className="text-sm text-ink-muted">
              {review.venueName ?? "Lugar"} · {review.candidate.startsAt ?? "sin fecha"}
            </p>
            <p className="text-xs text-ink-faint">{review.reasons.join(" · ")}</p>
            {review.candidate.sourceUrl ? <p className="truncate text-xs text-ink-faint">{review.candidate.sourceUrl}</p> : null}
            {candidates.length > 0 ? (
              <div className="space-y-2 rounded-xl border border-white/10 p-3">
                <p className="text-sm text-ink">Posibles originales. Elegí uno, publicá por separado o descartá.</p>
                {candidates.map((item) => (
                  <div key={`${review.id}-${item.id}-${item.startsAt}`} className="flex flex-col gap-2 rounded-lg bg-white/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-medium text-ink">{item.title}</p>
                      <p className="text-xs text-ink-muted">
                        {item.startsAt}
                        {item.venueName ? ` · ${item.venueName}` : ""}
                        {item.authorName ? ` · ${item.authorName}` : ""}
                        {item.authorSlug ? ` (@${item.authorSlug})` : ""}
                      </p>
                      <p className="text-xs text-ink-faint">{item.reasons.join(" · ")}</p>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary shrink-0"
                      disabled={Boolean(busy)}
                      onClick={() => void run(`link-${review.id}-${item.id}`, async () => {
                        await clientApiPost(`/admin/reviews/${review.id}`, { action: "link", eventId: item.id });
                      })}
                    >
                      Elegir este original
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={() => void run(`pub-${review.id}`, async () => { await clientApiPost(`/admin/reviews/${review.id}`, { action: "publish" }); })}>
                {candidates.length > 0 ? "Publicar por separado" : "Publicar"}
              </button>
              <button type="button" className="btn-secondary" disabled={Boolean(busy)} onClick={() => void run(`dis-${review.id}`, async () => { await clientApiPost(`/admin/reviews/${review.id}`, { action: "dismiss" }); })}>
                Descartar
              </button>
            </div>
          </article>
          );
        })}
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

      <AgentUsers />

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
