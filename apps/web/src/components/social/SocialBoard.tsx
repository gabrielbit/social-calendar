"use client";

import Link from "next/link";
import { useRouter,useSearchParams } from "next/navigation";
import { useState,useEffect } from "react";
import { CalendarDays,MapPin,Search,SlidersHorizontal,X } from "lucide-react";
import { DEFAULT_TIMEZONE } from "@agenda/domain";
import { collapseRecurringPlans,dateWindow,defaultLayers,filterPlans,planMatchesSource,ranges,resolveSocialLayers,socialLayersKey,wallChronological,zonePreferenceKey,type PlanRange,type SocialData } from "@/lib/social";
import { parsePersonSlug } from "@/lib/person-agenda";
import { hasSharedFilter,parseDay,parseRange,parseZone } from "@/lib/view-url";
import { EventDayList } from "@/components/events/EventDayList";
import { EventRow } from "@/components/events/EventRow";
import { GroupManager } from "./Groups";
import { useWeeklyVisit } from "./Updates";
import { useFullWall } from "./useFullWall";
import { ShareViewButton } from "./ShareViewButton";
import { capaAnalytics, track } from "@/lib/analytics";
import type { AgendaPerson } from "@/lib/person-agenda";

type BoardProps=SocialData & {calendar?:boolean; now:string; person?:AgendaPerson|null; /** Sólo si «events» trae apenas los primeros planes. */ total?:number};

function store(key:string,value:string) {
  try{localStorage.setItem(key,value)}catch{/* Session-only preferences. */}
}

export function SocialBoard({events:received,total,audience,calendar=false,now,person=null}:BoardProps) {
  const params=useSearchParams();
  const router=useRouter();
  const range=parseRange(params.get("rango"));
  const day=parseDay(params.get("fecha"));
  const urlZone=parseZone(params.get("zone"));
  const shared=hasSharedFilter(params);
  const group=params.get("grupo");
  const only=params.get("solo");
  const mode=params.get("vista");
  const zone=DEFAULT_TIMEZONE;
  const [browserZone,setBrowserZone]=useState(DEFAULT_TIMEZONE as string);
  const [location,setLocation]=useState(urlZone??"");
  const [editing,setEditing]=useState(false);
  const [limit,setLimit]=useState(30);
  const [preferred,setPreferred]=useState(defaultLayers);
  const [agendasOpen,setAgendasOpen]=useState(false);
  const partial=total!==undefined;
  const wall=useFullWall(received,partial&&(limit>received.length||Boolean(location)||editing));
  const preview=partial&&!wall.events;
  const events=wall.events??received;
  const key=socialLayersKey(audience.id);
  const locationKey=zonePreferenceKey(audience.id);
  const [clock,setClock]=useState(()=>new Date(now));
  const since=useWeeklyVisit(audience.id,range==="semana"&&!day);
  useEffect(()=>{
    setBrowserZone(Intl.DateTimeFormat().resolvedOptions().timeZone||DEFAULT_TIMEZONE);
    const timer=setInterval(()=>setClock(new Date()),60000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(key)??"null");
      if(Array.isArray(saved)&&saved.every(x=>typeof x==="string"))setPreferred(saved);
      if(urlZone){setLocation(urlZone);return;}
      if(shared){setLocation("");return;}
      const place=localStorage.getItem(locationKey)??localStorage.getItem("agenda:zone:guest")??"";
      setLocation(place);
      if(audience.id&&place)store(locationKey,place);
    }catch{/* Storage isn't required to use the calendar. */}
  },[key,locationKey,audience.id,urlZone,shared]);
  useEffect(()=>{
    try{
      const saved=Number(sessionStorage.getItem(`agenda:limit:${locationKey}:${params.toString()}`));
      if(Number.isSafeInteger(saved)&&saved>=30)setLimit(saved);
    }catch{/* The list can start from the first page. */}
  },[locationKey,params]);

  const options=[{id:"mine",name:"Mi agenda"},{id:"following",name:"Siguiendo"},
    {id:"venues",name:"Lugares que sigo"},{id:"suggested",name:"Sugeridos"},...audience.groups];
  const layerNames=new Map(options.map(o=>[o.id,o.name]));
  const layers=resolveSocialLayers({
    capas:params.get("capas"),
    grupo:group,
    solo:only,
    desde:params.has("desde"),
    preferred,
    allowed:options.map(option=>option.id),
  });
  const mine=layers.length===1&&layers[0]==="mine";
  const going=layers.length===1&&layers[0]==="going";
  const scoped=Boolean(person);
  const wallPerson=!calendar?audience.people.find(item=>item.slug===parsePersonSlug(params.get("persona"))):undefined;
  const wallPlace=!calendar?audience.places?.find(item=>item.slug===parsePersonSlug(params.get("lugar"))):undefined;
  const wallGroup=!calendar?audience.groups.find(item=>item.id===params.get("grupo")):undefined;
  const wallSource=wallPerson?{personId:wallPerson.id,name:wallPerson.name}:wallPlace?{venueId:wallPlace.id,name:wallPlace.name}:wallGroup?{groupId:wallGroup.id,name:wallGroup.name}:null;
  const visibleEvents=person?events.filter(event=>event.author_id===person.id||event.reposts.some(post=>post.id===person.id)):wallSource?events.filter(event=>planMatchesSource(event,wallSource)):events;
  // El adelanto ya viene ordenado del servidor: reordenar una parte cambiaría el resultado.
  const data=preview&&!location?received.filter(event=>Date.parse(event.ends_at)>+clock):collapseRecurringPlans(filterPlans(visibleEvents,{range,day,location:scoped||wallSource?"":location,now:clock,zone,layers:calendar&&!scoped?layers:undefined}),calendar,wallChronological(range,day,Boolean(wallSource))?"start":"activity");
  const bounds=dateWindow(clock,range,zone);
  const fmt=new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"short",timeZone:zone});
  const newCount=since?data.filter(e=>Date.parse(e.published_at)>since).length:0;
  const layerSummary=going?"Solo confirmados":layers.map(id=>layerNames.get(id)).filter(Boolean).join(" · ")||"Agendas";
  const layersAreDefault=!going&&layers.length===defaultLayers.length&&defaultLayers.every(id=>layers.includes(id));
  const dayLabel=day?new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"short",timeZone:zone}).format(new Date(`${day}T12:00:00`)):"";
  function url(changes:Record<string,string|null>,path=calendar?"/mi-agenda":"/"){
    const q=new URLSearchParams(params);
    q.delete("done");q.delete("target");
    for(const [k,v] of Object.entries(changes)) {
      if(v===null) q.delete(k);else q.set(k,v);
    }
    return path+(q.size?`?${q}`:"");
  }
  const origen=calendar?"calendario":"muro";
  function selectLayers(next:string[]) {
    setPreferred(next);store(key,JSON.stringify(next));
    window.history.replaceState(null,"",url({capas:next.join(","),grupo:null,solo:null,desde:null}));
  }
  function toggle(id:string){
    const current=layers.filter(v=>v!=="going");
    const active=!current.includes(id);
    track("calendario","filtro",capaAnalytics(id),{valor:active?"activar":"desactivar"});
    selectLayers(active?[...current,id]:current.filter(v=>v!==id));
  }
  const empty=<div className="card space-y-3 text-sm text-ink-muted">
    <p>{person||wallSource?`${(person??wallSource)!.name} no tiene planes para estas fechas.`:!layers.length&&calendar?"Activá una agenda para ver sus planes.":mine?"No tenés guardados para estas fechas. Tocá el corazón en un plan para encontrarlo acá.":going?"Cuando marques «Voy», vas a encontrar tus planes confirmados acá.":"No encontramos planes para estas fechas."}</p>
    <div className="flex flex-wrap gap-2">
      {calendar&&<Link href="/" className="btn-primary">Ver lo último</Link>}
      {range!=="todo"&&<Link className="btn-secondary" href={url({rango:range==="semana"?"proxima":"todo",fecha:null})}>
        {range==="semana"?"Próxima semana":"Ver más fechas"}</Link>}
      {location&&<button className="pill" onClick={()=>{track(origen,"filtro","zona",{valor:"todas"});store(locationKey,"");setLocation("");router.replace(url({zone:null}),{scroll:false})}}>Todas las zonas</button>}
      {!mine&&!going&&<><Link className="btn-secondary" href="/explorar" onClick={()=>track(origen,"buscar","personas")}>Buscar personas</Link><Link className="pill" href="/events/new" onClick={()=>track(origen,"crear","evento")}>Publicar un plan</Link></>}
    </div>
  </div>;
  return <div className={`relative mx-auto w-full px-4 py-6 sm:px-6 sm:py-10 ${calendar?"max-w-5xl":"max-w-2xl"}`}>
    <div className="flex items-center justify-between gap-2">
      <h1 className="page-title">{calendar?"Calendario":"Lo último"}</h1>
      <div className="flex items-center gap-1">
        {calendar&&audience.id&&<GroupManager groups={audience.groups}/>}
        {!calendar&&<Link href="/explorar" className="plan-button" aria-label="Buscar personas y planes" onClick={()=>track("muro","buscar","personas")}><Search size={20}/></Link>}
        <ShareViewButton origen={origen}/>
        <button className="pill flex max-w-40 items-center gap-1" onClick={()=>setEditing(!editing)} aria-expanded={editing}>
          <MapPin className="shrink-0" size={15}/><span className="truncate">{location||"Elegir zona"}</span>
        </button>
      </div>
    </div>
    {!audience.id&&!calendar&&<p className="mt-2 text-sm text-ink-muted">Descubrí planes y seguí a quienes los comparten.</p>}
    {browserZone!==zone&&<p className="mt-2 text-xs text-ink-faint">Horarios en hora de Buenos Aires.</p>}
    {editing&&<form className="mt-4 flex items-center gap-2" onSubmit={e=>{
      e.preventDefault();const text=String(new FormData(e.currentTarget).get("zone")??"").trim();
      track(origen,"filtro","zona",{valor:text?"aplicar":"todas"});
      setLocation(text);store(locationKey,text);setEditing(false);router.replace(url({zone:text||null}),{scroll:false});
    }}>
      <input className="input-field" aria-label="Ciudad o zona de sugerencias" name="zone" list="zones" maxLength={120}
        autoFocus placeholder="Ciudad o zona de sugerencias" defaultValue={location}/>
      <datalist id="zones">{[...new Set(events.flatMap(p=>[p.city,p.zone]))].filter(Boolean).map(x=><option key={x} value={x!}/>)}</datalist>
      <button className="btn-secondary">Aplicar</button>
      <button type="button" className="pill" onClick={()=>{track(origen,"filtro","zona",{valor:"todas"});setLocation("");store(locationKey,"");setEditing(false);router.replace(url({zone:null}),{scroll:false})}}>Todas</button>
    </form>}
    {calendar?<div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 mt-4 border-b border-border bg-canvas/95 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6">
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center" aria-label="Filtros del calendario">
        <div className="flex flex-wrap items-center gap-1.5 sm:min-w-0 sm:flex-1 sm:flex-nowrap sm:overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&_.pill]:px-2.5">
          {(Object.keys(ranges) as PlanRange[]).filter(k=>k!=="proxima"||range==="proxima").map(k=>
            <Link key={k} scroll={false} className={`pill shrink-0 ${range===k&&!day?"bg-accent-soft pill-active":""}`}
              href={url({rango:k,fecha:null})} onClick={()=>track("calendario","filtro","rango",{valor:k})}>{ranges[k]}</Link>)}
          <span className="mx-0.5 hidden h-4 w-px shrink-0 bg-border sm:block" aria-hidden/>
          {!scoped&&audience.id&&<button className={`pill shrink-0 ${mine?"pill-active":""}`} aria-pressed={mine} onClick={()=>{track("calendario","filtro","miAgenda",{valor:mine?"desactivar":"activar"});selectLayers(mine?defaultLayers:["mine"])}}>Mi agenda</button>}
          {!scoped&&audience.id&&<button className={`pill shrink-0 ${going?"pill-active":""}`} aria-pressed={going} onClick={()=>{track("calendario","filtro","voy",{valor:going?"desactivar":"activar"});selectLayers(going?defaultLayers:["going"])}}>Voy</button>}
          {audience.id&&<button className={`pill flex shrink-0 items-center gap-1 ${agendasOpen||!layersAreDefault||scoped?"pill-active":""}`} aria-expanded={agendasOpen}
            title={scoped?person?.name:layerSummary} onClick={()=>{track("calendario","filtro","agendas",{valor:agendasOpen?"cerrar":"abrir"});setAgendasOpen(!agendasOpen)}}><SlidersHorizontal size={14}/>{scoped?person?.name:"Agendas"}</button>}
        </div>
        <div className="flex items-center gap-2">
          <label className={`pill relative inline-flex shrink-0 cursor-pointer items-center gap-1 ${day?"pill-active":""}`}>
            <CalendarDays size={14}/>
            <span>{day?dayLabel:"Fecha"}</span>
            <input type="date" aria-label="Filtrar por fecha" className="absolute inset-0 cursor-pointer opacity-0" value={day??""}
              onChange={e=>{track("calendario","filtro","fecha",{valor:e.target.value?"elegir":"quitar"});router.replace(url({fecha:e.target.value||null,rango:"todo"}),{scroll:false})}}/>
          </label>
          {day&&<button type="button" className="plan-button size-8" aria-label="Quitar filtro de fecha"
            onClick={()=>{track("calendario","filtro","fecha",{valor:"quitar"});router.replace(url({fecha:null}),{scroll:false})}}><X size={16}/></button>}
          <div className="seg shrink-0" role="radiogroup" aria-label="Vista de calendario">{["lista","semana","mes"].map(k=><Link key={k} scroll={false} role="radio" aria-checked={(mode??"lista")===k} className={`seg-opt capitalize ${(mode??"lista")===k?"seg-opt-on":""}`}
            href={url({vista:k})} onClick={()=>track("calendario","cambiar","vista",{valor:k})}>{k}</Link>)}</div>
        </div>
      </div>
      {agendasOpen&&<div className="mt-2 rounded-2xl border border-border bg-surface p-3">
        {options.map(o=><label key={o.id} className="flex cursor-pointer items-center gap-2 py-2 text-sm">
          <input type="checkbox" checked={!scoped&&layers.includes(o.id)} onChange={()=>toggle(o.id)}/>{o.name}
        </label>)}
        {audience.people?.length?<div className="mt-2 border-t border-border pt-2">
          <p className="pb-1 text-xs text-ink-muted">Personas que sigo</p>
          {audience.people.map(followed=><Link key={followed.id} href={url({persona:followed.slug,capas:null,grupo:null,solo:null})}
            className={`flex items-center justify-between py-2 text-sm ${person?.id===followed.id?"text-accent":""}`}
            onClick={()=>track("calendario","filtro","persona",{valor:"aislar"})}>{followed.name}</Link>)}
        </div>:null}
        <button className="text-xs text-accent" onClick={()=>{track("calendario","filtro","agendas",{valor:"restablecer"});selectLayers(defaultLayers);window.history.replaceState(null,"",url({capas:defaultLayers.join(","),persona:null,grupo:null,solo:null,desde:null}))}}>Restablecer</button>
      </div>}
    </div>:<><nav aria-label="Fechas" className="my-5 flex gap-1.5 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {(Object.keys(ranges) as PlanRange[]).filter(k=>k!=="proxima"||range==="proxima").map(k=>
        <Link key={k} scroll={false} className={`pill shrink-0 ${range===k&&!day?"bg-accent-soft pill-active":""}`}
          href={url({rango:k,fecha:null})} onClick={()=>track("muro","filtro","rango",{valor:k})}>{ranges[k]}</Link>)}
    </nav>
    {audience.id&&(audience.people.length||audience.places?.length||audience.groups.length)?<div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Filtrar por agenda">
      {audience.people.length||audience.places?.length?<select aria-label="Personas y lugares" className="pill max-w-52 bg-canvas"
        value={wallPerson?`persona:${wallPerson.slug}`:wallPlace?`lugar:${wallPlace.slug}`:""}
        onChange={e=>{
          const value=e.target.value;
          const [kind,slug]=value.split(":");
          track("muro","filtro",kind==="lugar"?"lugar":"persona",{valor:value?"aislar":"todas"});
          router.replace(url({persona:kind==="persona"?slug??null:null,lugar:kind==="lugar"?slug??null:null,grupo:null}),{scroll:false});
        }}>
        <option value="">Personas y lugares</option>
        {audience.people.length?<optgroup label="Personas">{audience.people.map(item=><option key={item.id} value={`persona:${item.slug}`}>{item.name}</option>)}</optgroup>:null}
        {audience.places?.length?<optgroup label="Lugares">{audience.places.map(item=><option key={item.id} value={`lugar:${item.slug}`}>{item.name}</option>)}</optgroup>:null}
      </select>:null}
      {audience.groups.length?<select aria-label="Agendas compartidas" className="pill max-w-52 bg-canvas"
        value={wallGroup?.id??""}
        onChange={e=>{
          const id=e.target.value;
          track("muro","filtro","grupo",{valor:id?"aislar":"todas"});
          router.replace(url({grupo:id||null,persona:null,lugar:null}),{scroll:false});
        }}>
        <option value="">Agendas compartidas</option>
        {audience.groups.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select>:null}
      {wallSource?<button type="button" className="text-sm text-accent" onClick={()=>{track("muro","filtro","persona",{valor:"todas"});router.replace(url({persona:null,lugar:null,grupo:null}),{scroll:false})}}>Ver todo</button>:null}
    </div>:null}
    {wallSource?<p className="mb-3 text-sm text-ink-muted">Solo {wallSource.name}</p>:null}
    {day&&<p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
      Planes del {new Intl.DateTimeFormat("es-AR",{weekday:"long",day:"numeric",month:"long",timeZone:zone}).format(new Date(`${day}T12:00:00`))}
      <Link className="text-accent underline" href={url({fecha:null})}>Ver todos</Link>
    </p>}
    <Link className="mb-5 inline-flex items-center gap-2 text-sm text-accent" href={url({desde:"muro",lugar:null},"/mi-agenda")}
      onClick={()=>track("muro","ver","calendario")}>
      <CalendarDays size={16}/>Ver en calendario</Link></>}
    {calendar&&day&&<p className="mt-3 text-xs text-ink-muted">Planes del {new Intl.DateTimeFormat("es-AR",{weekday:"long",day:"numeric",month:"long",timeZone:zone}).format(new Date(`${day}T12:00:00`))}</p>}
    {calendar&&params.has("desde")&&<Link className="mt-2 block text-sm text-accent" href={url({capas:null,desde:null,vista:null,solo:null,grupo:null,persona:null,muro:null},"/")}>Volver a lo último</Link>}
    {calendar&&person&&<p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
      Agenda de {person.name}
      <Link className="text-accent underline" href={url({persona:null})} onClick={()=>track("calendario","filtro","persona",{valor:"quitar"})}>Volver a tus agendas</Link>
    </p>}
    {bounds.end&&!day&&<p className="mb-3 text-sm text-ink-muted">{fmt.format(bounds.start)} – {fmt.format(new Date(+bounds.end-1))}
      {since?` · ${newCount?`${newCount} ${newCount===1?"plan nuevo":"planes nuevos"}`:"Estás al día"}`:""}</p>}
    {calendar?<EventDayList events={data.slice(0,limit)} audience={audience} empty={empty} since={since} stickyDays/>:
        data.length?data.slice(0,limit).map((event,index)=><EventRow key={event.occurrence_id} event={event} audience={audience} context="wall" since={since} priority={index<2}/>):preview&&!wall.failed?<p role="status" className="text-sm text-ink-muted">Buscando planes…</p>:empty}
    {wall.failed&&<p role="alert" className="mt-5 text-sm text-ink-muted">No pudimos cargar el resto de los planes.</p>}
    {(preview||data.length>limit)&&<button className="btn-secondary mt-5" disabled={wall.loading} onClick={()=>{if(wall.failed){wall.retry();return;}track(origen,"ver","mas");const next=limit+30;setLimit(next);try{sessionStorage.setItem(`agenda:limit:${locationKey}:${params.toString()}`,String(next))}catch{/* Optional. */}}}>{wall.loading?"Cargando planes…":wall.failed?"Reintentar":"Ver más planes"}</button>}
    {range==="semana"&&data.length>0&&<Link href={url({rango:"proxima"})} className="mt-6 block text-sm text-accent" onClick={()=>track(origen,"filtro","rango",{valor:"proxima"})}>Próxima semana →</Link>}
  </div>
}
