"use client";

import { useEffect, useState } from "react";
import { usePathname,useSearchParams } from "next/navigation";
import { rememberSection } from "@/lib/return-to";
import { createClient } from "@/lib/supabase/client";
import { eventDayKey } from "@/lib/dates";
import { UUID } from "@/lib/auth-return";

export function SectionMemory() {
  const pathname = usePathname();
  const params = useSearchParams();
  const [toast,setToast]=useState<{label:string;href:string}|null>(null);

  useEffect(() => {
    const url=new URL(location.href);
    const done=params.get("done"),target=params.get("target");
    for(const k of ["done","pending","target"]) url.searchParams.delete(k);
    rememberSection(pathname+url.search);
    if(!done)return;
    let active=true;
    async function show(){
      if((done==="save"||done==="going")&&target&&UUID.test(target)){
        const {data}=await createClient().from("plan_saves").select("event_occurrences(starts_at,timezone)").eq("occurrence_id",target).maybeSingle();
        const event=Array.isArray(data?.event_occurrences)?data.event_occurrences[0]:data?.event_occurrences;
        if(!active||!event)return;
        setToast({
          label:done==="going"?"Marcaste que vas · Solo vos":"Guardado en Mi agenda · Solo vos",
          href:`/mi-agenda?solo=${done==="going"?"going":"mine"}&fecha=${eventDayKey(event.starts_at,event.timezone)}`,
        });
      }else if(done==="follow"){
        setToast({label:params.has("pending")?"Solicitud enviada":"Ya seguís a este perfil",href:"/"});
      }else if(done==="repost"){
        setToast({label:"Compartido en tu perfil",href:"/"});
      }else if(done==="venue"){
        setToast({label:"Ahora seguís este lugar",href:"/"});
      }
      if(active)window.history.replaceState(null,"",url.pathname+url.search+url.hash);
    }
    void show();
    return ()=>{active=false};
  }, [pathname,params]);

  useEffect(()=>{
    if(!toast)return;
    const timer=setTimeout(()=>setToast(null),7000);
    return ()=>clearTimeout(timer);
  },[toast]);

  return toast?<div role="status" className="section-toast fixed inset-x-3 bottom-5 z-nav mx-auto flex max-w-sm items-center justify-between gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-canvas shadow-lg">
    {toast.label}<a className="font-semibold underline" href={toast.href}>{toast.href==="/"?"Ver lo último":"Ver"}</a>
  </div>:null;
}
