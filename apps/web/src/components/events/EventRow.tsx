import Link from "next/link";
import Image from "next/image";
import { recurrenceLabel } from "@agenda/domain";
import { formatEventClock,formatEventDate } from "@/lib/dates";
import type { Audience,SocialDate } from "@/lib/social";
import { profileMediaUrl } from "@/lib/profile-media";
import { PlanActions } from "@/components/social/PlanActions";
import { FollowButton } from "@/components/agenda/FollowButton";
import type { ExploreResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { TrackLink } from "@/components/analytics/TrackLink";
import { origenDeLista } from "@/lib/analytics";
import { EventPlace } from "@/components/venues/EventPlace";
import { PersonChip } from "@/components/agenda/PersonChip";

type EventRowProps = {
  event: ExploreResult;
  href?: string;
  className?: string;
  audience?:Audience;
  context?:"wall"|"calendar"|"profile";
  profileId?:string;
  since?:number;
  /** Para las primeras filas, que se ven sin hacer scroll. */
  priority?:boolean;
};

export function EventRow({ event, href, className,audience,context,profileId,since,priority }: EventRowProps) {
  const link = href ?? `/e/${event.occurrence_id}`;
  const clock = formatEventClock(event.starts_at, event.timezone, event.all_day);
  const origen = origenDeLista(context);
  if(audience&&"reposts" in event){
    const plan=event as SocialDate;
    const ended=Date.parse(plan.ends_at)<=Date.now();
    const posts=plan.reposts.filter(post=>!profileId||post.id===profileId);
    const first=posts.find(post=>audience.follows.includes(post.id))??posts[0];
    const others=posts.filter(post=>post!==first);
    const recent=since&&Date.parse(plan.published_at)>since;
    const reshared=since&&!recent&&posts[0]&&Date.parse(posts[0].shared_at)>since;
    const repeat=recurrenceLabel(plan.rrule,new Intl.DateTimeFormat("es",{weekday:"long",timeZone:event.timezone}).format(new Date(event.starts_at)),event.timezone);
    return <article className="flex min-w-0 gap-3 border-b border-border py-4 last:border-none sm:gap-5">
      <TrackLink href={link} origen={origen} accion="abrir" objeto="plan" params={{ocurrencia:event.occurrence_id}} className="relative aspect-[4/5] w-32 shrink-0 self-start overflow-hidden rounded-2xl bg-accent-soft sm:w-56" aria-label={event.title}>
        {event.cover_image_url?<Image src={profileMediaUrl(event.cover_image_url,480)} alt="" fill unoptimized priority={priority} sizes="(max-width: 640px) 128px, 224px" className="object-cover"/>:
        <span className="flex h-full flex-col items-center justify-center text-accent"><span className="text-2xl font-semibold">{new Intl.DateTimeFormat("es",{day:"numeric",timeZone:event.timezone}).format(new Date(event.starts_at))}</span>
          <span className="text-xs uppercase">{new Intl.DateTimeFormat("es",{month:"short",timeZone:event.timezone}).format(new Date(event.starts_at))}</span>        </span>}
      </TrackLink>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-accent">
          <time dateTime={event.starts_at}>{context==="wall"&&`${formatEventDate(event.starts_at,event.timezone)} · `}{clock}</time>
          {recent?<span className="rounded-full bg-accent-soft px-2 py-1">Nuevo</span>:null}
          {ended?<span className="rounded-full border border-border px-2 py-1 text-ink-muted">Ya pasó</span>:null}
        </div>
        <h3 className="mt-1 text-lg font-semibold leading-tight"><TrackLink href={link} origen={origen} accion="abrir" objeto="plan" params={{ocurrencia:event.occurrence_id}}>{event.title}</TrackLink></h3>
        <p className="mt-1 text-sm text-ink-muted"><EventPlace event={plan} origen={origen} params={{ocurrencia:event.occurrence_id}}/></p>
        {repeat&&<p className="mt-1 text-xs text-ink-muted">{repeat}{context!=="calendar"?" · próxima edición":""}</p>}
        {first?.note&&<p className="mt-2 break-words text-sm">«{first.note}»</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
          {first ? (
            <PersonChip
              slug={first.slug}
              name={first.name}
              origen={origen}
              prefix={reshared ? "También" : "Compartió"}
            />
          ) : null}
          {others.slice(0, 2).map((person) => (
            <PersonChip key={person.id} slug={person.slug} name={person.name} origen={origen} />
          ))}
          {others.length > 2 ? <Link href={link}>y {others.length - 2} más</Link> : null}
          {!first || event.author_slug !== first.slug ? (
            <PersonChip
              slug={event.author_slug}
              name={event.author_name}
              origen={origen}
              prefix={first ? "Original" : "Publicó"}
            />
          ) : null}
        </div>
        {context!=="profile"&&plan.suggested&&<div className="mt-1 flex items-center gap-2 text-xs text-ink-muted [&_button]:py-1 [&_button]:text-xs">
          Sugerido · <FollowButton profileId={first?.id??plan.author_id} agendaSlug={first?.slug??plan.author_slug}
            displayName={first?.name??plan.author_name} initialFollowing={false} loggedIn={Boolean(audience.id)} origen={origen}/>
        </div>}
        {context==="calendar"&&<p className="mt-1 text-xs text-accent">{[
          plan.own&&"Tus planes",plan.saved&&"Mi agenda",plan.venueFollowing?"Lugar que sigo":plan.following&&"Siguiendo",...plan.contributions.map(c=>`${audience.groups.find(g=>g.id===c.group_id)?.name??"Grupo"} · ${c.name}`)
        ].filter(Boolean).join(" / ")}</p>}
        {!ended&&<PlanActions key={`${plan.saved}-${plan.going}-${audience.id}`} plan={plan} audience={audience} showGoing={context==="calendar"&&plan.saved} origen={origen}/>}
      </div>
    </article>
  }
  const meta = [
    event.venue_name ? null : event.zone,
    ...event.tag_slugs.slice(0, 3).map((slug) => slug.replace(/-/g, " ")),
  ].filter(Boolean);

  return (
    <article className={cn("flex min-w-0 items-start gap-3 sm:gap-4", className)}>
      <p className="w-12 shrink-0 pt-1 text-sm tabular-nums text-ink-muted sm:w-14">{clock}</p>
      <TrackLink
        href={link}
        origen={origen}
        accion="abrir"
        objeto="plan"
        params={{ocurrencia:event.occurrence_id}}
        aria-label={event.title}
        className="relative size-16 shrink-0 overflow-hidden rounded-xl sm:size-[4.5rem]"
      >
        {event.cover_image_url ? (
          <Image
            src={profileMediaUrl(event.cover_image_url, 160)}
            unoptimized
            alt=""
            fill
            className="object-cover"
            sizes="72px"
          />
        ) : (
          <span className="flex size-full items-center justify-center bg-surface text-lg text-ink-faint">
            {event.title.charAt(0)}
          </span>
        )}
      </TrackLink>
      <div className="min-w-0 flex-1 pt-0.5">
        <h3 className="text-base font-medium text-pretty">
          <TrackLink href={link} origen={origen} accion="abrir" objeto="plan" params={{ocurrencia:event.occurrence_id}} className="text-ink hover:text-white">
            {event.title}
          </TrackLink>
        </h3>
        {event.venue_name ? (
          <p className="mt-0.5 text-sm text-ink-muted">
            <EventPlace event={event} origen={origen} params={{ocurrencia:event.occurrence_id}} />
          </p>
        ) : null}
        <p className="mt-0.5 truncate text-sm text-ink-muted">
          <PersonChip slug={event.author_slug} name={event.author_name} origen={origen} prefix="Publicó" />
        </p>
        {meta.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {meta.map((item) => (
              <li
                key={item}
                className="rounded-full border border-border px-2 py-0.5 text-xs capitalize text-ink-faint"
              >
                {item}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </article>
  );
}