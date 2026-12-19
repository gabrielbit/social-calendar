import { HomeCalendar } from "@/components/calendar/HomeCalendar";
import { SocialBoard } from "@/components/social/SocialBoard";
import { getCalendarExtras } from "@/lib/queries";
import { getChanges,getSocialData } from "@/lib/social-queries";

export const metadata = {title:"Calendario"};

type Props = {searchParams:Promise<{vista?:string; fecha?:string}>};

export default async function CalendarPage({searchParams}:Props) {
  const {vista,fecha} = await searchParams;
  const [data,changes] = await Promise.all([getSocialData({includePast:true}),getChanges()]);
  if(vista==="lista"||!data.audience.id)
    return <SocialBoard {...data} changes={changes} now={new Date().toISOString()} calendar/>;
  const extras = await getCalendarExtras(data.audience.id);
  const day = fecha && /^\d{4}-\d\d-\d\d$/.test(fecha) ? fecha : undefined;
  return <HomeCalendar
    key={`${vista ?? "semana"}-${day ?? ""}`}
    events={data.events}
    groups={data.audience.groups}
    personal={extras.personal}
    birthdays={extras.birthdays}
    googleConnected={data.audience.connected}
    storageKey={`agenda:calendar-layers:${data.audience.id}`}
    initialMode={vista==="mes"?"mes":"semana"}
    initialDay={day}
  />;
}
