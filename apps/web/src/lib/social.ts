import { addDays, startOfDay, startOfWeek } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import type { ExploreResult } from "./types";

export type PlanGroup = {id:string; name:string; owner_id:string};
export type FollowedPerson = {id:string; slug:string; name:string};
export type Audience = {
  id:string | null;
  name:string;
  private:boolean;
  groups:PlanGroup[];
  follows:string[];
  people:FollowedPerson[];
  venueFollows:string[];
  connected:boolean;
};
export type Repost = {id:string; name:string; slug:string; note:string; shared_at:string};
export type PersonalState = {
  saved:boolean; going:boolean; overlap:boolean;
  contributions:{group_id:string; added_by:string; name:string}[];
};
export type SocialDate = ExploreResult & PersonalState & {
  event_id:string;
  author_id:string;
  rrule?:string|null;
  distributable:boolean;
  activity_at:string;
  published_at:string;
  reposts:Repost[];
  venue_name:string|null;
  venue_id?:string|null;
  venue_slug?:string|null;
  city:string|null;
  following:boolean;
  venueFollowing?:boolean;
  suggested:boolean;
  own:boolean;
  is_free?:boolean;
  price_label?:string|null;
  site_url?:string|null;
};
export type Snapshot = {
  start:string; end:string; zone:string; day:boolean; place:string;
  mode:string; link:string|null; cancelled:boolean;
};
export type PlanChange = {
  occurrence_id:string; title:string|null; previous:Snapshot|null; current_details:Snapshot|null; going:boolean;
};
export type SocialData = {audience:Audience; events:SocialDate[]};
export const ranges = {todo:"Próximos",hoy:"Hoy",semana:"Esta semana",finde:"Este finde",proxima:"Próxima semana"};
export type PlanRange = keyof typeof ranges;
export const defaultLayers = ["mine","following","suggested"];
export const calendarExtraLayers = ["personal","fechas"];

export function socialLayersKey(userId:string|null|undefined) {
  return `agenda:layers:${userId??"guest"}`;
}

export function calendarExtrasKey(userId:string) {
  return `agenda:calendar-layers:${userId}`;
}

export function zonePreferenceKey(userId:string|null|undefined) {
  return `agenda:zone:${userId??"guest"}`;
}

export function resolveSocialLayers(opts:{
  capas?:string|null;
  grupo?:string|null;
  solo?:string|null;
  desde?:boolean;
  preferred?:readonly string[]|null;
  allowed:Iterable<string>;
}) {
  const allowed=new Set(opts.allowed);
  const selected=opts.capas!=null ? opts.capas.split(",") :
    opts.grupo ? [opts.grupo] :
    opts.solo==="mine"||opts.solo==="going" ? [opts.solo] :
    opts.desde ? defaultLayers :
    [...(opts.preferred??defaultLayers)];
  return selected.filter(id=>allowed.has(id)||id==="going");
}

export function dateWindow(now:Date, range:PlanRange, zone:string) {
  const local = toZonedTime(now,zone);
  const monday = startOfWeek(local,{weekStartsOn:1});
  const boundary = (offset:number) => fromZonedTime(addDays(monday,offset),zone);
  const weekend = boundary(4);
  const start = range==="proxima" ? boundary(7) : range==="finde" && weekend>now ? weekend : now;
  const end = range==="todo" ? null : range==="hoy" ? fromZonedTime(addDays(startOfDay(local),1),zone) :
    boundary(range==="proxima" ? 14 : 7);
  return {start,end};
}

export function inLayer(event:SocialDate, layers:string[]) {
  return (layers.includes("mine") && (event.saved || event.own)) ||
    (layers.includes("going") && event.going) ||
    (layers.includes("following") && event.following) ||
    (layers.includes("venues") && event.venueFollowing) ||
    (layers.includes("suggested") && event.suggested) ||
    event.contributions.some(c=>layers.includes(c.group_id));
}

export function planMatchesLocation(event:SocialDate, location:string, layers?:string[]) {
  const needle=location.trim().toLocaleLowerCase("es");
  if(!needle || !event.suggested) return true;
  if(layers && inLayer(event, layers.filter(layer=>layer!=="suggested"))) return true;
  return [event.zone,event.city,event.venue_name].some(value=>value?.toLocaleLowerCase("es").includes(needle));
}

export function filterPlans(events:SocialDate[], opts:{
  range:PlanRange; now:Date; zone:string; location:string; layers?:string[]; day?:string;
}) {
  const {start,end}=dateWindow(opts.now,opts.range,opts.zone);
  const day = opts.day && fromZonedTime(`${opts.day}T00:00`,opts.zone);
  const nextDay = day && fromZonedTime(addDays(toZonedTime(day,opts.zone),1),opts.zone);
  return events.filter(e=>{
    if(opts.layers && !inLayer(e,opts.layers)) return false;
    const begins=new Date(e.starts_at), ends=new Date(e.ends_at);
    if(day && nextDay ? (ends<=day || begins>=nextDay) : ends<=start || (end && begins>=end)) return false;
    // Location narrows discovery, never somebody's commitments or group layers.
    return planMatchesLocation(e, opts.location, opts.layers);
  }).sort((a,b)=> (opts.layers ? Date.parse(a.starts_at)-Date.parse(b.starts_at) :
    Date.parse(b.activity_at)-Date.parse(a.activity_at) || Date.parse(a.starts_at)-Date.parse(b.starts_at))
    || a.occurrence_id.localeCompare(b.occurrence_id));
}

export function collapseRecurringPlans(events:SocialDate[], calendar=false) {
  if(calendar) return events;
  const groups=new Map<string,SocialDate[]>();
  for(const event of events){
    const key=event.event_id||event.occurrence_id;
    const list=groups.get(key);
    if(list) list.push(event); else groups.set(key,[event]);
  }
  return [...groups.values()].map(list=>{
    const next=[...list].sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)||a.occurrence_id.localeCompare(b.occurrence_id))[0]!;
    const activity_at=list.reduce((latest,event)=>Date.parse(event.activity_at)>Date.parse(latest)?event.activity_at:latest,next.activity_at);
    return {...next,activity_at};
  }).sort((a,b)=>Date.parse(b.activity_at)-Date.parse(a.activity_at)||Date.parse(a.starts_at)-Date.parse(b.starts_at)||a.occurrence_id.localeCompare(b.occurrence_id));
}
