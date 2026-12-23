"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Heart, Repeat2, Share2, ThumbsDown, ThumbsUp } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { socialLoginUrl } from "@/lib/social-login";
import type { Audience, SocialDate } from "@/lib/social";
import { GroupPicker } from "./Groups";
import { CalendarOffer } from "@/components/settings/CalendarOffer";
import { useEventDetailNavigateAway } from "@/components/events/EventDetailDialog";
import { appUrl, eventDayKey } from "@/lib/dates";
import { track, type AnalyticsOrigin } from "@/lib/analytics";

export function PlanActions({plan,audience,showGoing=false,goingCard=false,origen="ficha"}:{
  plan:SocialDate; audience:Audience; showGoing?:boolean; goingCard?:boolean; origen?:AnalyticsOrigin;
}) {
  const [declined,setDeclined]=useState(false);
  const router=useRouter();
  const navigate=useEventDetailNavigateAway();
  const [busy,start]=useTransition();
  const [message,setMessage]=useState("");
  const [editing,setEditing]=useState(false);
  const repost=plan.reposts.find(p=>p.id===audience.id);
  const [reposted,setReposted]=useState(Boolean(repost));
  const [note,setNote]=useState(repost?.note??"");
  const [saved,setSaved]=useState(plan.saved);
  const [going,setGoing]=useState(plan.going);
  const group=audience.groups.find(g=>plan.contributions.some(c=>c.group_id===g.id));
  const calendar=`/mi-agenda?solo=mine&fecha=${eventDayKey(plan.starts_at,plan.timezone)}`;

  function login(intent:"save"|"going"|"repost"|"return"="return") {
    track(origen,"pedir","acceso",{valor:intent==="save"?"guardar":intent==="going"?"voy":intent==="repost"?"repost":"accion",ocurrencia:plan.occurrence_id});
    const href=socialLoginUrl(intent,plan.occurrence_id,plan.title);
    if(navigate) navigate(href); else router.push(href);
  }

  async function sharePlan() {
    const url=typeof window!=="undefined"?`${window.location.origin}/e/${plan.occurrence_id}`:appUrl(`/e/${plan.occurrence_id}`);
    try {
      if(navigator.share){
        await navigator.share({title:plan.title,url});
        track(origen,"compartir","plan",{valor:"nativo",ocurrencia:plan.occurrence_id});
        return;
      }
      await navigator.clipboard.writeText(url);
      track(origen,"compartir","plan",{valor:"copiado",ocurrencia:plan.occurrence_id});
      setMessage("Enlace copiado");
    } catch(error) {
      if(error instanceof DOMException&&error.name==="AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        track(origen,"compartir","plan",{valor:"copiado",ocurrencia:plan.occurrence_id});
        setMessage("Enlace copiado");
      } catch {
        setMessage("No se pudo compartir. Volvé a intentar.");
      }
    }
  }

  function act(action:"save"|"unsave"|"going"|"not_going"|"repost"|"unrepost", nextNote=note){
    if(!audience.id) return login(action==="save"?"save":action==="going"?"going":action==="repost"?"repost":"return");
    const removing=action==="unsave"&&going;
    if(removing&&!window.confirm(`También dejarás de marcar que vas.${audience.connected?" Se quitará de tu calendario conectado.":""} ¿Quitar de Mi agenda?`))return;
    const savingNote=action==="repost"&&editing;
    setMessage("");
    start(async()=>{
      try {
        const {error}=await createClient().rpc("set_plan_state",{
          p_id:plan.occurrence_id,p_action:removing?"remove_confirmed":action,p_note:nextNote,
        });
        if(error) { setMessage(error.message);return; }
        const measured={
          save:["guardar","plan"],
          unsave:["quitar","plan"],
          going:["marcar","voy"],
          not_going:["quitar","voy"],
          repost:savingNote?["comentar","repost"]:["repostear","plan"],
          unrepost:["quitar","repost"],
        }[action] as [string,string];
        track(origen,measured[0],measured[1],{ocurrencia:plan.occurrence_id});
        if(action==="save"||action==="going") setSaved(true);
        if(action==="going") setGoing(true);
        if(action==="not_going"||action==="unsave") setGoing(false);
        if(action==="unsave") setSaved(false);
        if(action==="repost") setReposted(true);
        if(action==="unrepost") { setReposted(false); setNote(""); }
        setEditing(false);
        setMessage({
          save:"Guardado en Mi agenda · Solo vos",
          unsave:`Quitado de Mi agenda${group?` · Sigue en ${group.name}`:""}`,
          going:plan.overlap?"Vas a ir · Coincide con otro plan confirmado":"Marcaste que vas · Solo vos",
          not_going:"Ya no vas · Sigue guardado",
          repost:savingNote&&nextNote.trim()?"Comentario sumado a tu repost":"Compartido en tu perfil",
          unrepost:"Quitado de tu perfil",
        }[action]);
        router.refresh();
      }catch{setMessage("No se pudo actualizar. Volvé a intentar.")}
    });
  }

  return <div className="mt-1">
    <div className="flex flex-wrap items-center gap-1">
      <button className="plan-button" disabled={busy} aria-pressed={saved} onClick={()=>act(saved?"unsave":"save")}
        aria-label={saved?"Quitar de Mi agenda":"Guardar en Mi agenda"} title={saved?"Quitar de Mi agenda":"Guardar en Mi agenda"}>
        <Heart size={19} className={saved?"fill-rose-400 text-rose-400":""}/>
      </button>
      {plan.distributable&&plan.author_id!==audience.id&&
        <button className="plan-button" aria-pressed={reposted} disabled={busy}
          aria-label={reposted?"Quitar repost":"Repostear en mi perfil"} title={reposted?"Quitar repost":"Repostear en mi perfil"}
          onClick={()=>reposted?act("unrepost",""):act("repost","")}>
          <Repeat2 size={20} className={reposted?"text-accent":""}/>
        </button>}
      {plan.distributable&&
        <button className="plan-button" type="button" disabled={busy}
          aria-label="Compartir enlace" title="Compartir enlace" onClick={()=>void sharePlan()}>
          <Share2 size={19}/>
        </button>}
      {plan.distributable&&audience.id&&<GroupPicker groups={audience.groups} occurrenceId={plan.occurrence_id}
        userId={audience.id} contributions={plan.contributions} recurring={Boolean(plan.rrule)} origen={origen}/>}
      {showGoing&&!goingCard?<button disabled={busy} className="pill ml-auto flex items-center gap-1" aria-pressed={going}
        onClick={()=>act(going?"not_going":"going")}>
        {going&&<Check size={15}/>}{going?"Ya no voy":"Voy"}
      </button>:null}
      {going&&!goingCard&&<span className="text-xs font-medium text-accent">Voy</span>}
    </div>
    {goingCard&&<div className="mt-3 rounded-2xl border border-border bg-surface p-4">
      <p className="mb-3 text-sm font-medium text-ink">¿Vas a ir?</p>
      <div className="flex gap-2">
        <button type="button" disabled={busy} aria-pressed={going} onClick={()=>{setDeclined(false);if(!going)act("going")}}
          className={`btn-secondary flex-1 text-sm ${going?"border-accent bg-accent-soft text-accent":""}`}>
          <ThumbsUp className="size-4" aria-hidden/>Voy
        </button>
        <button type="button" disabled={busy} aria-pressed={declined} onClick={()=>{setDeclined(true);if(going)act("not_going")}}
          className={`btn-secondary flex-1 text-sm ${declined?"border-ink-muted bg-canvas text-ink-muted":""}`}>
          <ThumbsDown className="size-4" aria-hidden/>No voy
        </button>
      </div>
      <p className="mt-2 text-xs text-ink-faint">«Voy» es privado. No reserva lugar ni incluye entrada.</p>
    </div>}
    {editing&&<form className="mt-2 space-y-2 rounded-xl bg-surface p-3" onSubmit={e=>{e.preventDefault();act("repost",note)}}>
      <textarea autoFocus aria-label="Comentario del repost" placeholder="¿Por qué lo recomendás? (opcional)" className="input-field"
        rows={2} maxLength={240} value={note} onChange={e=>setNote(e.target.value)}/>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className="btn-primary">Guardar comentario</button>
        <button type="button" className="pill" onClick={()=>setEditing(false)}>Cancelar</button>
      </div>
    </form>}
    <div role="status" className="text-xs text-ink-muted">{message}
      {message.startsWith("Guardado")&&<Link className="ml-2 text-accent underline" href={calendar}
        onClick={e=>{if(navigate){e.preventDefault();navigate(calendar)}}}>Ver</Link>}
      {reposted&&!editing&&message==="Compartido en tu perfil"&&<button type="button"
        className="ml-2 text-accent underline" onClick={()=>setEditing(true)}>Sumar comentario</button>}
    </div>
    {going&&showGoing&&<CalendarOffer occurrenceId={plan.occurrence_id}/>}
  </div>
}
