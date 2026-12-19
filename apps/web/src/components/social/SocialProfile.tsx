import Link from "next/link";
import { getSocialData } from "@/lib/social-queries";
import { collapseRecurringPlans } from "@/lib/social";
import { EventDayList } from "@/components/events/EventDayList";

export async function SocialProfile({profileId}:{profileId:string}) {
  const {events,audience}=await getSocialData({profileId});
  return <EventDayList events={collapseRecurringPlans(events)} audience={audience} profileId={profileId}
    empty={<div className="card space-y-4 text-sm text-ink-muted">
      <p>Todavía no hay planes publicados para las próximas fechas.</p>
      {audience.id===profileId&&<div className="flex flex-wrap gap-2">
        <Link href="/events/new" className="btn-primary">Publicar un plan</Link>
        <Link href="/explorar" className="btn-secondary">Buscar para recomendar</Link>
      </div>}
    </div>}/>;
}
