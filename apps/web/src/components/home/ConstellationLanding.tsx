import { TrackLink } from "@/components/analytics/TrackLink";
import { LivingConstellation } from "@/components/home/LivingConstellation";
import type { LivingGraph } from "@/lib/living-constellation";

const PILLARS = [
  {
    hue: "330,85%,72%",
    title: "Cerca tuyo y de lo que te gusta.",
    text: "Eventos por zona y por tema, apenas se publican.",
  },
  {
    hue: "258,85%,76%",
    title: "Tu gente.",
    text: "A qué van tus amigos y qué organizan las personas que seguís.",
  },
  {
    hue: "34,90%,70%",
    title: "Lo tuyo, al mundo.",
    text: "Publicás una vez y les llega a tus seguidores, en orden y al instante.",
  },
];

export function ConstellationLanding({ graph }: { graph: LivingGraph }) {
  return (
    <LivingConstellation graph={graph} fullBleed>
      <p className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-accent">
        <span className="size-1.5 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden />
        En vivo
      </p>
      <h1 className="mt-4 text-balance text-4xl font-semibold leading-[1.05] tracking-tight text-ink sm:text-5xl xl:text-6xl">
        Lo que está pasando, cerca tuyo.
      </h1>
      <p className="mt-5 max-w-md text-pretty text-base text-ink-muted sm:text-lg">
        Una red social para descubrir los planes de tu barrio y de lo que te interesa, ver en qué andan tus amigos y la
        gente que seguís, y mostrarle al mundo lo que hacés vos. Todo ordenado y en tiempo real.
      </p>
      <ul className="mt-7 hidden max-w-md flex-col gap-3 text-sm sm:flex">
        {PILLARS.map((pillar) => (
          <li key={pillar.title} className="flex gap-3">
            <span
              className="mt-1.5 size-2 shrink-0 rounded-full"
              style={{ background: `hsl(${pillar.hue})`, boxShadow: `0 0 10px hsl(${pillar.hue})` }}
              aria-hidden
            />
            <span>
              <span className="font-medium text-ink">{pillar.title}</span>{" "}
              <span className="text-ink-muted">{pillar.text}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap items-center gap-2">
        <TrackLink href="/" origen="inicio" accion="abrir" objeto="muro" className="btn-primary">
          Ver planes
        </TrackLink>
        <TrackLink href="/auth/login?next=/como-funciona" origen="inicio" accion="abrir" objeto="acceso" className="btn-secondary">
          Entrar
        </TrackLink>
        <TrackLink href="/auth/signup?next=/como-funciona" origen="inicio" accion="crear" objeto="cuenta" className="px-3 py-2 text-sm text-ink-muted transition-colors hover:text-ink">
          o creá tu cuenta
        </TrackLink>
      </div>
    </LivingConstellation>
  );
}
