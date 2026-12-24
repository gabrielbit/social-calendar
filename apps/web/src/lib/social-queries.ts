import { cache } from "react";
import { missingVenueSchema } from "@/lib/schema-compat";
import { createClient } from "@/lib/supabase/server";
import type {Audience, PersonalState, PlanChange, SocialData, SocialDate} from "./social";

function requireData<T>(result:{data:T|null;error:{message:string}|null}):T {
  if(result.error) throw new Error(result.error.message);
  if(result.data===null) throw new Error("No pudimos recuperar tus planes.");
  return result.data;
}

const currentAudience=cache(async ():Promise<Audience>=>{
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) return {id:null,name:"",private:false,groups:[],follows:[],people:[],places:[],venueFollows:[],connected:false,syncGoing:false};
  const [profile,groups,follows,venueFollows,connections]=await Promise.all([
    db.from("profiles_public").select("display_name,is_private").eq("id",user.id).maybeSingle(),
    db.from("plan_groups").select("id,name,owner_id").order("name"),
    db.from("follows").select("following_id").eq("follower_id",user.id),
    db.from("venue_follows").select("venue_id").eq("follower_id",user.id),
    db.from("calendar_connections").select("status,sync_going").eq("user_id",user.id).eq("status","active"),
  ]);
  const calendarRows = connections.error && missingVenueSchema(connections.error)
    ? (await db.from("calendar_connections").select("status").eq("user_id",user.id).eq("status","active")).data
    : connections.data;
  if(profile.error) throw new Error(profile.error.message);
  // The venues migration may land after the web deploy. A missing table must not take down the signed-in home.
  const followedVenues=venueFollows.error && missingVenueSchema(venueFollows.error)
    ? []
    : requireData(venueFollows).map(row=>row.venue_id);
  const followIds=requireData(follows).map(row=>row.following_id);
  let people:{id:string;slug:string;name:string}[]=[];
  if(followIds.length){
    const followed=await db.from("profiles_public").select("id,slug,display_name").in("id",followIds);
    if(!followed.error){
      people=(followed.data??[]).map(row=>({id:row.id,slug:row.slug,name:row.display_name}))
        .sort((a,b)=>a.name.localeCompare(b.name,"es"));
    }
  }
  let places:{id:string;slug:string;name:string}[]=[];
  if(followedVenues.length){
    const venues=await db.from("venues").select("id,slug,name").in("id",followedVenues);
    if(!venues.error){
      places=(venues.data??[]).flatMap(row=>row.slug?[{id:row.id,slug:row.slug,name:row.name}]:[])
        .sort((a,b)=>a.name.localeCompare(b.name,"es"));
    }
  }
  return {id:user.id,name:profile.data?.display_name??"",private:profile.data?.is_private??true,
    groups:requireData(groups),follows:followIds,people,places,
    venueFollows:followedVenues,
    connected:Boolean(calendarRows?.length),
    syncGoing:Boolean(calendarRows?.some(row=>!("sync_going" in row) || row.sync_going))};
});

export async function getSocialData(opts:{profileId?:string; occurrenceId?:string; results?:string[]; includePast?:boolean}={}):Promise<SocialData>{
  const db=await createClient();
  const audience=await currentAudience();
  const following=new Set(audience.follows);
  const followedVenues=new Set(audience.venueFollows);
  const events:SocialDate[]=[];
  if(opts.results?.length===0)return {audience,events};
  const now=new Date();
  const from=new Date(now);
  from.setMonth(from.getMonth()-12);
  const pageSize=300;
  for(let offset=0;;offset+=pageSize) {
    let query=db.from("social_dates").select("*");
    if(!opts.occurrenceId) query=query.gt("ends_at",(opts.includePast?from:now).toISOString());
    if(opts.occurrenceId) query=query.eq("occurrence_id",opts.occurrenceId);
    if(opts.results) query=query.in("occurrence_id",opts.results);
    if(opts.profileId) {
      const id=opts.profileId;
      if(!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Perfil inválido");
      query=query.or(`author_id.eq.${id},reposted_by.cs.{${id}}`);
    }
    const rows=requireData(await query.order("starts_at").order("occurrence_id").range(offset,offset+pageSize-1)) as SocialDate[];
    const personal=new Map<string,PersonalState>();
    if(audience.id && rows.length){
      const contexts=requireData(await db.rpc("my_plan_context",{ids:rows.map(row=>row.occurrence_id)}));
      for(const state of contexts) personal.set(state.occurrence_id,state);
    }
    for(const row of rows){
      const followsAuthor=following.has(row.author_id)||row.reposts.some(p=>following.has(p.id));
      const venueFollowing=Boolean(row.venue_id && followedVenues.has(row.venue_id));
      const follows=followsAuthor||venueFollowing;
      const mine=row.author_id===audience.id||row.reposts.some(p=>p.id===audience.id);
      events.push({...row,tag_slugs:[],saved:false,going:false,overlap:false,contributions:[],
        ...personal.get(row.occurrence_id),following:follows,venueFollowing,suggested:!mine&&!follows,own:mine});
    }
    if(rows.length<pageSize) break;
  }
  return {audience,events};
}

export async function getChanges():Promise<PlanChange[]>{
  if(!(await currentAudience()).id) return [];
  const db=await createClient();
  return requireData(await db.rpc("plan_changes"));
}
