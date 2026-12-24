import { Suspense } from "react";
import Link from "next/link";
import { ExploreFilters } from "@/components/explore/ExploreFilters";
import { ExploreSearchForm } from "@/components/explore/ExploreSearchForm";
import { SearchHitList } from "@/components/explore/SearchHitList";
import { FollowButton } from "@/components/agenda/FollowButton";
import { VenueCard, type VenueCardData } from "@/components/venues/VenueCard";
import { EventDayList } from "@/components/events/EventDayList";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { getFeaturedTags } from "@/lib/queries";
import { relationships } from "@/lib/profile-queries";
import {
  hitToExploreResult,
  parseSearchWhen,
  resolveSearchTimeZone,
  searchErrorMessage,
  searchEventHits,
  type SearchWhen,
} from "@/lib/search";
import { createClient } from "@/lib/supabase/server";
import type { ExploreResult } from "@/lib/types";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Explorar",
  description: "Buscá personas, lugares y planes por nombre, fecha, tema o zona.",
};

type Props = {
  searchParams: Promise<{
    from?: string;
    to?: string;
    tag?: string;
    zone?: string;
    q?: string;
    when?: string;
    timezone?: string;
  }>;
};

type Person = { id: string; slug: string; display_name: string; is_private: boolean };

function chronologicalPlans(opts: {
  q: string;
  from?: string;
  to?: string;
  tag?: string;
  zone?: string;
  when?: SearchWhen;
}) {
  const now = Date.now();
  const past = opts.when === "past" && !opts.from && !opts.to;
  return {
    p_query: opts.q,
    p_from: opts.from || (past ? new Date(now - 730 * 86400000).toISOString() : new Date(now).toISOString()),
    p_to: opts.to || (opts.q ? "infinity" : past ? new Date(now).toISOString() : new Date(now + 90 * 86400000).toISOString()),
    p_tag: opts.tag ?? "",
    p_zone: opts.zone ?? "",
  };
}

export default async function ExplorarPage({ searchParams }: Props) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().replace(/^@/, "").slice(0, 120) : "";
  const db = await createClient();
  const zone = typeof params.zone === "string" ? params.zone : "";
  const whenParam = parseSearchWhen(typeof params.when === "string" ? params.when : undefined);
  const timezone = resolveSearchTimeZone(typeof params.timezone === "string" ? params.timezone : undefined);
  const useRankedSearch = Boolean(q) || (whenParam === "past" && !params.from && !params.to);

  const [tags, ranked, plans, people, auth, places] = await Promise.all([
    getFeaturedTags(50),
    useRankedSearch
      ? searchEventHits({
          q,
          when: whenParam,
          from: params.from,
          to: params.to,
          timezone,
          zone: params.zone,
          tag: params.tag,
        }).then((data) => ({ data, error: null as string | null })).catch((error: unknown) => ({
          data: null,
          error: searchErrorMessage(error),
        }))
      : Promise.resolve({ data: null, error: null as string | null }),
    useRankedSearch
      ? Promise.resolve({ data: [], error: null })
      : db.rpc("search_plans", chronologicalPlans({
          q,
          from: params.from,
          to: params.to,
          tag: params.tag,
          zone: params.zone,
          when: whenParam,
        })),
    q ? db.rpc("search_people", { p_query: q }) : { data: [], error: null },
    q ? db.auth.getUser() : { data: { user: null } },
    q || zone ? db.rpc("search_places", { p_query: q, p_zone: zone }) : { data: [] },
  ]);
  const profiles = (people.data ?? []) as Person[];
  const user = auth.data.user;
  const { following, pending } = await relationships(user?.id, profiles.map((person) => person.id));
  const venues = (places.data ?? []) as VenueCardData[];
  const results = useRankedSearch
    ? (ranked.data?.results ?? []).map(hitToExploreResult)
    : ((plans.data ?? []) as ExploreResult[]);
  const when: SearchWhen = whenParam ?? ranked.data?.when ?? "upcoming";
  const plansError = ranked.error || plans.error;
  const hidden = (["from", "to", "tag", "zone", "when"] as const).flatMap((key) =>
    params[key] ? [{ name: key, value: params[key]! }] : [],
  );

  return (
    <Container className="py-8 sm:py-12">
      <PageHeader title="Explorar" description="Buscá una persona, un lugar o un plan." />
      <ExploreSearchForm q={q} hidden={hidden} />

      {q ? (
        <section className="mb-8" aria-label="Planes">
          <h2 className="mb-3 text-lg font-medium">Planes</h2>
          <Suspense fallback={<div className="h-24 animate-pulse rounded-2xl bg-surface" />}>
            <ExploreFilters tags={tags} when={when} />
          </Suspense>
          <div className="mt-10">
            {plansError ? (
              <p role="alert">{typeof plansError === "string" ? plansError : "No se pudieron consultar los planes. Revisá los filtros e intentá de nuevo."}</p>
            ) : (
              <SearchHitList
                events={results}
                empty={
                  <div className="rounded-2xl border border-border px-6 py-16 text-center">
                    <p className="text-pretty text-ink-muted">No encontramos eventos con esos filtros.</p>
                    <Link href="/explorar" className="btn-secondary mt-6">
                      Limpiar filtros
                    </Link>
                  </div>
                }
              />
            )}
          </div>
        </section>
      ) : null}

      {q ? (
        <section className="mb-8" aria-label="Personas">
          <h2 className="mb-3 text-lg font-medium">Personas</h2>
          {people.error ? <p role="alert">No se pudo completar la búsqueda de personas.</p>
            : profiles.length === 0 ? <p className="text-sm text-ink-muted">No encontramos perfiles con ese nombre.</p> : null}
          <ul className="grid gap-3 md:grid-cols-2">
            {profiles.map((person) => (
              <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border p-4">
                <Link href={`/a/${person.slug}`} className="min-w-0 break-words">
                  <span className="font-medium">{person.display_name}</span>
                  <span className="block text-sm text-ink-muted">@{person.slug}{person.is_private ? " · Perfil privado" : ""}</span>
                </Link>
                {person.id !== user?.id ? (
                  <FollowButton profileId={person.id} agendaSlug={person.slug} displayName={person.display_name}
                    isPrivate={person.is_private} initialFollowing={following.has(person.id)}
                    initialPending={pending.has(person.id)} loggedIn={Boolean(user)} origen="explorar" />
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {venues.length > 0 ? (
        <section className="mb-8" aria-label="Lugares">
          <h2 className="mb-3 text-lg font-medium">Lugares</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {venues.map((venue) => (
              <li key={venue.id}>
                <VenueCard venue={venue} origen="explorar" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!q ? (
        <>
          <h2 className="mb-3 text-lg font-medium">Planes</h2>
          <Suspense fallback={<div className="h-24 animate-pulse rounded-2xl bg-surface" />}>
            <ExploreFilters tags={tags} when={when} />
          </Suspense>

          <section className="mt-10" aria-label="Resultados">
            {plansError ? <p role="alert">{typeof plansError === "string" ? plansError : "No se pudieron consultar los planes. Revisá los filtros e intentá de nuevo."}</p> : when === "past" ? (
              <SearchHitList
                events={results}
                empty={
                  <div className="rounded-2xl border border-border px-6 py-16 text-center">
                    <p className="text-pretty text-ink-muted">No encontramos eventos con esos filtros.</p>
                    <Link href="/explorar" className="btn-secondary mt-6">
                      Limpiar filtros
                    </Link>
                  </div>
                }
              />
            ) : (
              <EventDayList
                events={results}
                empty={
                  <div className="rounded-2xl border border-border px-6 py-16 text-center">
                    <p className="text-pretty text-ink-muted">No encontramos eventos con esos filtros.</p>
                    <Link href="/explorar" className="btn-secondary mt-6">
                      Limpiar filtros
                    </Link>
                  </div>
                }
              />
            )}
          </section>
        </>
      ) : null}
    </Container>
  );
}
