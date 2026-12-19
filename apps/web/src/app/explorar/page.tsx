import { Suspense } from "react";
import Link from "next/link";
import { ExploreFilters } from "@/components/explore/ExploreFilters";
import { FollowButton } from "@/components/agenda/FollowButton";
import { EventDayList } from "@/components/events/EventDayList";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { getFeaturedTags } from "@/lib/queries";
import { relationships } from "@/lib/profile-queries";
import { createClient } from "@/lib/supabase/server";
import type { ExploreResult } from "@/lib/types";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Explorar",
  description: "Buscá personas y planes por nombre, fecha, tema o zona.",
};

type Props = {
  searchParams: Promise<{
    from?: string;
    to?: string;
    tag?: string;
    zone?: string;
    q?: string;
  }>;
};

type Person = { id: string; slug: string; display_name: string; is_private: boolean };

export default async function ExplorarPage({ searchParams }: Props) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().replace(/^@/, "").slice(0, 120) : "";
  const db = await createClient();
  const [tags, plans, people, auth] = await Promise.all([
    getFeaturedTags(50),
    db.rpc("search_plans", {
      p_query: q,
      p_from: params.from || new Date().toISOString(),
      p_to: params.to || (q ? "infinity" : new Date(Date.now() + 90 * 86400000).toISOString()),
      p_tag: params.tag ?? "",
      p_zone: params.zone ?? "",
    }),
    q ? db.rpc("search_people", { p_query: q }) : { data: [], error: null },
    q ? db.auth.getUser() : { data: { user: null } },
  ]);
  const profiles = (people.data ?? []) as Person[];
  const user = auth.data.user;
  const { following, pending } = await relationships(user?.id, profiles.map((person) => person.id));
  const results = (plans.data ?? []) as ExploreResult[];

  return (
    <Container className="py-8 sm:py-12">
      <PageHeader title="Explorar" description="Buscá una persona o un plan." />
      <form action="/explorar" role="search" className="mb-6 flex gap-2">
        <input key={q} className="input-field min-w-0 flex-1" name="q" type="search" defaultValue={q}
          maxLength={120} aria-label="Buscar personas y planes" placeholder="Nombre, @usuario o título del plan" />
        {(["from", "to", "tag", "zone"] as const).map((key) => params[key]
          ? <input key={key} type="hidden" name={key} value={params[key]} /> : null)}
        <button className="btn-accent" type="submit">Buscar</button>
      </form>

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
                    initialPending={pending.has(person.id)} loggedIn={Boolean(user)} />
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <h2 className="mb-3 text-lg font-medium">Planes</h2>
      <Suspense fallback={<div className="h-24 animate-pulse rounded-2xl bg-surface" />}>
        <ExploreFilters tags={tags} />
      </Suspense>

      <section className="mt-10" aria-label="Resultados">
        {plans.error ? <p role="alert">No se pudieron consultar los planes. Revisá los filtros e intentá de nuevo.</p> : <EventDayList
          events={results}
          empty={
            <div className="rounded-2xl border border-border px-6 py-16 text-center">
              <p className="text-pretty text-ink-muted">No encontramos eventos con esos filtros.</p>
              <Link href="/explorar" className="btn-secondary mt-6">
                Limpiar filtros
              </Link>
            </div>
          }
        />}
      </section>
    </Container>
  );
}
