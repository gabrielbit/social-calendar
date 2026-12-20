import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { PlanForm, type PlanDraft } from "@/components/plan-form";
import { Loading, Muted, Screen } from "@/components/ui";
import { loadDetail } from "@/lib/queries";
import { plainText } from "@/lib/domain";
import { formatInTimeZone } from "date-fns-tz";

export default function EditScreen() {
  const { eventId, ocurrencia } = useLocalSearchParams<{ eventId: string; ocurrencia?: string }>();
  const [initial, setInitial] = useState<Partial<PlanDraft> | null>(null);
  const [recurring, setRecurring] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!ocurrencia) {
      setMissing(true);
      return;
    }
    void loadDetail(ocurrencia).then((detail) => {
      if (!detail || detail.event.id !== eventId) {
        setMissing(true);
        return;
      }
      const zone = detail.timezone;
      setRecurring(Boolean(detail.event.rrule));
      setInitial({
        title: detail.event.title,
        date: formatInTimeZone(new Date(detail.starts_at), zone, "yyyy-MM-dd"),
        start: formatInTimeZone(new Date(detail.starts_at), zone, "HH:mm"),
        end: formatInTimeZone(new Date(detail.ends_at), zone, "HH:mm"),
        allDay: detail.all_day,
        place: detail.event.venue?.name ?? "",
        online: detail.event.location_mode === "online",
        onlineUrl: detail.event.online_url ?? "",
        link: detail.event.site_url ?? "",
        description: plainText(detail.event.description_html),
        visibility: detail.event.visibility,
        repeat: "none",
      });
    });
  }, [eventId, ocurrencia]);

  if (missing) {
    return (
      <Screen style={{ padding: 20 }}>
        <Muted>No se pudo abrir este plan para editarlo.</Muted>
      </Screen>
    );
  }
  if (!initial) return <Loading />;
  return <PlanForm initial={initial} eventId={eventId} occurrenceId={ocurrencia} recurring={recurring} />;
}
