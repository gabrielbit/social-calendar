"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect,useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type {PlanChange,Snapshot} from "@/lib/social";
import { formatEventDate,formatEventTime } from "@/lib/dates";
import { track } from "@/lib/analytics";
import { notifyChangesUpdated } from "@/lib/notifications";

export function useWeeklyVisit(user:string|null,weekly:boolean) {
  const [since,setSince]=useState<number>();
  useEffect(()=>{
    if(!user||!weekly) return;
    let active=true;
    async function record(){
      if(document.visibilityState!=="visible") return;
      const {data,error}=await createClient().rpc("visit_week");
      if(active&&!error) setSince(data?Date.parse(data):0);
    }
    void record();
    document.addEventListener("visibilitychange",record);
    return ()=>{active=false;document.removeEventListener("visibilitychange",record)};
  },[user,weekly]);
  return weekly?since:undefined;
}

function describe(s:Snapshot) {
  return [formatEventDate(s.start,s.zone),formatEventTime(s.start,s.end,s.zone,s.day)??"Todo el día",
    s.mode==="online"?"Online":s.place].filter(Boolean).join(" · ");
}

export function Changes({changes}:{changes:PlanChange[]}) {
  const router=useRouter();
  const [error,setError]=useState(false);
  if(!changes.length)return null;
  async function review(id:string){
    const {error}=await createClient().rpc("set_plan_state",{p_id:id,p_action:"review"});
    setError(Boolean(error));
    if(!error){
      track("notificaciones","revisar","cambio",{ocurrencia:id});
      notifyChangesUpdated();
      router.refresh();
    }
  }
  return <section aria-label="Cambios en mis planes" className="mb-5 space-y-2">
    {changes.map(({title,occurrence_id:id,current_details:current,previous,going})=>
      <div className="rounded-2xl border border-accent/40 bg-accent-soft p-4 text-sm" key={id}>
        <h2 className="font-medium">{going?"Voy · ":""}{!current?"Un plan ya no está disponible":
          `${current.cancelled?"Se canceló":"Cambió"}: ${title}`}</h2>
        {previous&&<p className="mt-1 text-ink-muted">Antes: {describe(previous)}</p>}
        {current&&!current.cancelled&&<p>Ahora: {describe(current)}
          {previous?.link!==current.link?" · Se actualizó el acceso":""}</p>}
        <div className="mt-3 flex gap-4 text-xs">
          {current&&!current.cancelled&&<Link className="underline" href={`/e/${id}`}>Ver plan</Link>}
          <button className="text-accent" onClick={()=>review(id)}>Marcar como revisado</button>
        </div>
      </div>)}
    {error&&<p role="alert">No se pudo marcar como revisado.</p>}
  </section>
}
