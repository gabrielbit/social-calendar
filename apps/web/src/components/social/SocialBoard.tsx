"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState,useEffect } from "react";
import { CalendarDays,MapPin,Search,SlidersHorizontal } from "lucide-react";
import { DEFAULT_TIMEZONE } from "@agenda/domain";
import { dateWindow,defaultLayers,filterPlans,ranges,type PlanChange,type PlanRange,type SocialData } from "@/lib/social";
import { EventDayList } from "@/components/events/EventDayList";
import { EventRow } from "@/components/events/EventRow";
import { GroupManager } from "./Groups";
import { Changes,useWeeklyVisit } from "./Updates";

type BoardProps=SocialData & {calendar?:boolean;changes:PlanChange[]; now:string};

function store(key:string,value:string) {
  try{localStorage.setItem(key,value)}catch{/* Session-only preferences. */}
}

export function SocialBoard({events,audience,calendar=false,changes,now}:BoardProps) {
  const params=useSearchParams();
  const requested=params.get("rango")??"";
  const range=Object.hasOwn(ranges,requested)?requested as PlanRange:"todo";
  const focus=params.get("fecha")??"";
  const day=/^\d{4}-\d\d-\d\d$/.test(focus)?focus:undefined;
  const group=params.get("grupo");
  const only=params.get("solo");
  const mode=params.get("vista");
  const [zone,setZone]=useState(DEFAULT_TIMEZONE as string);
  const [location,setLocation]=useState("");
  const [editing,setEditing]=useState(false);
  const [limit,setLimit]=useState(30);
  const [preferred,setPreferred]=useState(defaultLayers);
  const key=`agenda:layers:${audience.id??"guest"}`;
  const locationKey=`agenda:zone:${audience.id??"guest"}`;
  const [clock,setClock]=useState(()=>new Date(now));
  const since=useWeeklyVisit(audience.id,range==="semana"&&!day);
  useEffect(()=>{
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone||DEFAULT_TIMEZONE);
    const timer=setInterval(()=>setClock(new Date()),60000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(key)??"null");
      if(Array.isArray(saved)&&saved.every(x=>typeof x==="string"))setPreferred(saved);
      const place=localStorage.getItem(locationKey)??localStorage.getItem("agenda:zone:guest")??"";
      setLocation(place);
      if(audience.id&&place)store(locationKey,place);
    }catch{/* Storage isn't required to use the calendar. */}
  },[key,locationKey,audience.id]);

  const options=[{id:"mine",name:"Mi agenda"},{id:"following",name:"Siguiendo"},
    {id:"suggested",name:"Sugeridos"},...audience.groups];
  const layerNames=new Map(options.map(o=>[o.id,o.name]));
  const selected=params.get("capas")?.split(",")??
    (group?[group]:only==="mine"||only==="going"?[only]:params.has("desde")?defaultLayers:preferred);
  const layers=selected.filter(id=>layerNames.has(id)||id==="going");
  const mine=layers.length===1&&layers[0]==="mine";
  const going=layers.length===1&&layers[0]==="going";
  const data=filterPlans(events,{range,day,location,now:clock,zone,layers:calendar?layers:undefined});
  const bounds=dateWindow(clock,range,zone);
  const fmt=new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"short",timeZone:zone});
  const newCount=since?data.filter(e=>Date.parse(e.published_at)>since).length:0;
  function url(changes:Record<string,string|null>,path=calendar?"/mi-agenda":"/"){
    const q=new URLSearchParams(params);
    q.delete("done");q.delete("target");
    for(const [k,v] of Object.entries(changes)) {
      if(v===null) q.delete(k);else q.set(k,v);
    }
    return path+(q.size?`?${q}`:"");
  }
  function selectLayers(next:string[]) {
    setPreferred(next);store(key,JSON.stringify(next));
    window.history.replaceState(null,"",url({capas:next.join(","),grupo:null,solo:null,desde:null}));
  }
  function toggle(id:string){
    const current=layers.filter(v=>v!=="going");
    selectLayers(current.includes(id)?current.filter(v=>v!==id):[...current,id]);
  }
  const empty=<div className="card space-y-3 text-sm text-ink-muted">
    <p>{!layers.length&&calendar?"Activá una agenda para ver sus planes.":mine?"No tenés guardados para estas fechas. Tocá el corazón en un plan para encontrarlo acá.":going?"Cuando marques «Voy», vas a encontrar tus planes confirmados acá.":"No encontramos planes para estas fechas."}</p>
    <div className="flex flex-wrap gap-2">
      {calendar&&<Link href={audience.id?"/":"/?muro=1"} className="btn-primary">Ver el Muro</Link>}
      {range!=="todo"&&<Link className="btn-secondary" href={url({rango:range==="semana"?"proxima":"todo",fecha:null})}>
        {range==="semana"?"Próxima semana":"Ver más fechas"}</Link>}
      {location&&<button className="pill" onClick={()=>{store(locationKey,"");setLocation("")}}>Todas las zonas</button>}
      {!mine&&!going&&<><Link className="btn-secondary" href="/explorar">Buscar personas</Link><Link className="pill" href="/events/new">Publicar un plan</Link></>}
    </div>
  </div>;
  return <div className={`relative mx-auto w-full px-4 py-6 sm:px-6 sm:py-10 max-w-2xl`}>
    <div className="flex items-center justify-between gap-2">
      <h1 className="page-title">{calendar?"Calendario":"Muro"}</h1>
      <div className="flex items-center gap-1">
        {calendar&&audience.id&&<GroupManager groups={audience.groups}/>}
        {!calendar&&<Link href="/explorar" className="plan-button" aria-label="Buscar personas y planes"><Search size={20}/></Link>}
        <button className="pill flex max-w-40 items-center gap-1" onClick={()=>setEditing(!editing)} aria-expanded={editing}>
          <MapPin className="shrink-0" size={15}/><span className="truncate">{location||"Elegir zona"}</span>
        </button>
      </div>
    </div>
    {!audience.id&&!calendar&&<p className="mt-2 text-sm text-ink-muted">Descubrí planes y seguí a quienes los comparten.</p>}
    {editing&&<form className="mt-4 flex items-center gap-2" onSubmit={e=>{
      e.preventDefault();const text=String(new FormData(e.currentTarget).get("zone")??"").trim();
      setLocation(text);store(locationKey,text);setEditing(false);
    }}>
      <input className="input-field" aria-label="Ciudad o zona de sugerencias" name="zone" list="zones" maxLength={120}
        autoFocus placeholder="Ciudad o zona de sugerencias" defaultValue={location}/>
      <datalist id="zones">{[...new Set(events.flatMap(p=>[p.city,p.zone]))].filter(Boolean).map(x=><option key={x} value={x!}/>)}</datalist>
      <button className="btn-secondary">Aplicar</button>
      <button type="button" className="pill" onClick={()=>{setLocation("");store(locationKey,"");setEditing(false)}}>Todas</button>
    </form>}
    <nav aria-label="Fechas" className="my-5 flex flex-wrap gap-1.5">
      {(Object.keys(ranges) as PlanRange[]).filter(k=>k!=="proxima"||range==="proxima").map(k=>
        <Link key={k} scroll={false} className={`pill ${range===k&&!day?"bg-accent-soft pill-active":""}`}
          href={url({rango:k,fecha:null})}>{ranges[k]}</Link>)}
    </nav>
    {day&&!calendar&&<p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
      Planes del {new Intl.DateTimeFormat("es-AR",{weekday:"long",day:"numeric",month:"long",timeZone:zone}).format(new Date(`${day}T12:00:00`))}
      <Link className="text-accent underline" href={url({fecha:null})}>Ver todos</Link>
    </p>}
    {calendar?<div className="mb-5">
      <div className="flex flex-wrap gap-2">
        <button className={`pill ${mine?"pill-active":""}`} aria-pressed={mine} onClick={()=>selectLayers(mine?defaultLayers:["mine"])}>Solo mi agenda</button>
        <button className={`pill ${going?"pill-active":""}`} aria-pressed={going} onClick={()=>selectLayers(going?defaultLayers:["going"])}>Solo Voy</button>
        <details className="relative">
          <summary className="pill flex cursor-pointer items-center gap-1"><SlidersHorizontal size={14}/>Agendas</summary>
          <div className="card absolute right-0 z-20 mt-2 w-52 shadow-xl">
            {options.map(o=><label key={o.id} className="flex cursor-pointer items-center gap-2 py-2 text-sm">
              <input type="checkbox" checked={layers.includes(o.id)} onChange={()=>toggle(o.id)}/>{o.name}
            </label>)}
            <button className="text-xs text-accent" onClick={()=>selectLayers(defaultLayers)}>Restablecer</button>
          </div>
        </details>
      </div>
      <p className="my-3 text-xs text-ink-muted">{going?"Solo confirmados":layers.map(id=>layerNames.get(id)).join(" · ")}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="seg" role="radiogroup" aria-label="Vista de calendario">{["lista","semana","mes"].map(k=><Link key={k} scroll={false} role="radio" aria-checked={(mode??"lista")===k} className={`seg-opt capitalize ${(mode??"lista")===k?"seg-opt-on":""}`}
          href={url({vista:k})}>{k}</Link>)}</div>
        <input type="date" aria-label="Ir a una fecha" className="rounded-lg bg-surface p-2 text-sm" value={day??""}
          onChange={e=>window.history.replaceState(null,"",url({fecha:e.target.value||null,rango:"todo"}))}/>
      </div>
      {params.has("desde")&&<Link className="mt-2 block text-sm text-accent" href={url({capas:null,desde:null,fecha:null,vista:null,solo:null,grupo:null},"/")}>Volver al Muro</Link>}
    </div>:<Link className="mb-5 inline-flex items-center gap-2 text-sm text-accent" href={url({desde:"muro"},"/mi-agenda")}>
      <CalendarDays size={16}/>Ver en calendario</Link>}
    {bounds.end&&!day&&<p className="mb-3 text-sm text-ink-muted">{fmt.format(bounds.start)} – {fmt.format(new Date(+bounds.end-1))}
      {since?` · ${newCount?`${newCount} ${newCount===1?"plan nuevo":"planes nuevos"}`:changes.length?"Sin planes nuevos":"Estás al día"}`:""}
      {changes.length?` · ${changes.length} ${changes.length===1?"cambio":"cambios"}`:""}</p>}
    <Changes changes={changes}/>
    {calendar?<EventDayList events={data.slice(0,limit)} audience={audience} empty={empty} since={since}/>:
        data.length?data.slice(0,limit).map(event=><EventRow key={event.occurrence_id} event={event} audience={audience} context="wall" since={since}/>):empty}
    {data.length>limit&&<button className="btn-secondary mt-5" onClick={()=>setLimit(limit+30)}>Ver más planes</button>}
    {range==="semana"&&data.length>0&&<Link href={url({rango:"proxima"})} className="mt-6 block text-sm text-accent">Próxima semana →</Link>}
  </div>
}
