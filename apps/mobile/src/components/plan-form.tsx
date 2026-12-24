import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { fromZonedTime } from "date-fns-tz";
import { Button, ErrorText, Field, Muted, Pill } from "@/components/ui";
import { api } from "@/lib/api";
import { DEFAULT_TIMEZONE } from "@/lib/config";
import { buildRrule, slugify, textToHtml, type RepeatFreq } from "@/lib/domain";
import { saveIntent } from "@/lib/intent";
import { uploadEventImage } from "@/lib/media";
import { locationPatch } from "@/lib/plan-location";
import { readJson, writeJson } from "@/lib/storage";
import { colors } from "@/lib/theme";
import { useSession } from "@/state/session";

export type PlanDraft = {
  title: string;
  date: string;
  start: string;
  end: string;
  allDay: boolean;
  place: string;
  online: boolean;
  onlineUrl: string;
  link: string;
  description: string;
  visibility: "public" | "shared" | "private";
  repeat: "none" | RepeatFreq;
  count: string;
};

const emptyDraft = (): PlanDraft => {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    title: "",
    date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    start: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    end: `${pad(end.getHours())}:${pad(end.getMinutes())}`,
    allDay: false,
    place: "",
    online: false,
    onlineUrl: "",
    link: "",
    description: "",
    visibility: "public",
    repeat: "none",
    count: "8",
  };
};

export function PlanForm({
  initial,
  eventId,
  occurrenceId,
  recurring,
}: {
  initial?: Partial<PlanDraft>;
  eventId?: string;
  occurrenceId?: string;
  recurring?: boolean;
}) {
  const router = useRouter();
  const { audience, demo } = useSession();
  const [draft, setDraft] = useState<PlanDraft>({ ...emptyDraft(), ...initial });
  const [cover, setCover] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<"this" | "following" | "all" | null>(recurring ? null : "all");

  function patch(next: Partial<PlanDraft>) {
    setDraft((current) => ({ ...current, ...next }));
  }

  async function pickImage() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setBusy(true);
    try {
      setCover(await uploadEventImage(asset.uri, asset.mimeType ?? "image/jpeg", asset.fileSize));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo subir la imagen");
    } finally {
      setBusy(false);
    }
  }

  async function submit(nextScope = scope) {
    setError(null);
    if (!draft.title.trim()) {
      setError("Escribí un título.");
      return;
    }
    if (!draft.online && !draft.place.trim()) {
      setError("Indicá el lugar o elegí online.");
      return;
    }
    const link = (draft.online ? draft.onlineUrl : draft.link).trim();
    if (link && !/^https?:\/\//i.test(link)) {
      setError("El enlace debe comenzar con https:// o http://.");
      return;
    }
    if (!audience.id) {
      await writeJson("agenda:guest-plan", draft);
      await saveIntent({ intent: "return", next: "/publicar" });
      router.push("/login");
      return;
    }
    if (demo) {
      setError("La vista de ejemplo no publica planes.");
      return;
    }
    if (recurring && !nextScope) {
      setError("Elegí si el cambio vale para esta fecha, las siguientes o toda la serie.");
      return;
    }
    setBusy(true);
    try {
      const timezone = DEFAULT_TIMEZONE;
      const startLocal = `${draft.date}T${draft.allDay ? "00:00" : draft.start}:00`;
      const endDate = draft.allDay ? nextDay(draft.date) : draft.date;
      const endLocal = `${endDate}T${draft.allDay ? "00:00" : draft.end}:00`;
      const startsAt = fromZonedTime(startLocal, timezone).toISOString();
      const endsAt = fromZonedTime(endLocal, timezone).toISOString();
      const count = Number(draft.count);
      const payload = {
        title: draft.title.trim(),
        descriptionHtml: draft.description.trim() ? textToHtml(draft.description.trim()) : undefined,
        visibility: draft.visibility,
        startsAt,
        endsAt,
        allDay: draft.allDay,
        timezone,
        rrule: draft.repeat === "none" ? null : buildRrule({ freq: draft.repeat, count: Number.isInteger(count) && count > 0 ? count : null }),
        locationMode: draft.online ? "online" : "physical",
        ...locationPatch(draft, eventId ? initial : undefined),
        onlineUrl: draft.online ? draft.onlineUrl.trim() || null : null,
        siteUrl: draft.online ? null : draft.link.trim() || null,
        coverImageUrl: cover,
        tagSlugs: [] as string[],
        publisher: { id: audience.id, name: audience.name, slug: audience.slug, isPrivate: audience.private, confirmed: true },
      };
      const result = eventId
        ? await api.patch<{ occurrences: { id: string; cancelled: boolean }[] }>(`/events/${eventId}`, {
            ...payload,
            occurrenceId,
            scope: nextScope ?? "all",
          })
        : await api.post<{ occurrences: { id: string; cancelled: boolean }[] }>("/events", payload);
      const preferred = result.occurrences.find((item) => !item.cancelled) ?? result.occurrences[0];
      if (preferred) router.replace(`/e/${preferred.id}`);
      else router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo publicar.");
    } finally {
      setBusy(false);
    }
  }

  const audienceLabel =
    draft.visibility === "private" ? "solo vos" : audience.private ? "tus seguidores aceptados" : "cualquier persona, incluso sin cuenta";

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Field value={draft.title} onChangeText={(title) => patch({ title })} placeholder="Título" />
      <Field value={draft.date} onChangeText={(date) => patch({ date })} placeholder="Fecha AAAA-MM-DD" />
      <Pressable onPress={() => patch({ allDay: !draft.allDay })}>
        <Text style={styles.check}>{draft.allDay ? "☑" : "☐"} Todo el día</Text>
      </Pressable>
      {!draft.allDay ? (
        <View style={styles.row}>
          <Field style={styles.half} value={draft.start} onChangeText={(start) => patch({ start })} placeholder="Inicio HH:MM" />
          <Field style={styles.half} value={draft.end} onChangeText={(end) => patch({ end })} placeholder="Fin HH:MM" />
        </View>
      ) : null}
      <View style={styles.pills}>
        <Pill label="Presencial" active={!draft.online} onPress={() => patch({ online: false })} />
        <Pill label="Online" active={draft.online} onPress={() => patch({ online: true })} />
      </View>
      {draft.online ? (
        <Field autoCapitalize="none" value={draft.onlineUrl} onChangeText={(onlineUrl) => patch({ onlineUrl })} placeholder="Enlace online" />
      ) : (
        <>
          <Field value={draft.place} onChangeText={(place) => patch({ place })} placeholder="Lugar" />
          <Field autoCapitalize="none" value={draft.link} onChangeText={(link) => patch({ link })} placeholder="Enlace opcional" />
        </>
      )}
      <Field value={draft.description} onChangeText={(description) => patch({ description })} placeholder="Descripción opcional" multiline />
      <View style={styles.pills}>
        <Pill label="Público" active={draft.visibility === "public"} onPress={() => patch({ visibility: "public" })} />
        <Pill label="Seguidores" active={draft.visibility === "shared"} onPress={() => patch({ visibility: "shared" })} />
        <Pill label="Solo yo" active={draft.visibility === "private"} onPress={() => patch({ visibility: "private" })} />
      </View>
      <View style={styles.pills}>
        <Pill label="Una fecha" active={draft.repeat === "none"} onPress={() => patch({ repeat: "none" })} />
        <Pill label="Cada día" active={draft.repeat === "DAILY"} onPress={() => patch({ repeat: "DAILY" })} />
        <Pill label="Cada semana" active={draft.repeat === "WEEKLY"} onPress={() => patch({ repeat: "WEEKLY" })} />
        <Pill label="Cada mes" active={draft.repeat === "MONTHLY"} onPress={() => patch({ repeat: "MONTHLY" })} />
      </View>
      {draft.repeat !== "none" ? <Field value={draft.count} onChangeText={(count) => patch({ count })} keyboardType="number-pad" placeholder="Cantidad de fechas" /> : null}
      {audience.id ? <Button label={cover ? "Flyer listo" : "Agregar flyer"} kind="secondary" disabled={busy} onPress={() => void pickImage()} /> : null}
      {recurring ? (
        <View style={styles.pills}>
          <Pill label="Solo esta fecha" active={scope === "this"} onPress={() => setScope("this")} />
          <Pill label="Esta y las siguientes" active={scope === "following"} onPress={() => setScope("following")} />
          <Pill label="Toda la serie" active={scope === "all"} onPress={() => setScope("all")} />
        </View>
      ) : null}
      {audience.id ? (
        <Muted>
          Publicás como {audience.name} · @{audience.slug || slugify(audience.name)}. Lo ve: {audienceLabel}.
        </Muted>
      ) : (
        <Muted>Podés completar el plan ahora. Para publicarlo vas a entrar o crear tu cuenta.</Muted>
      )}
      <ErrorText>{error}</ErrorText>
      <Button label={eventId ? "Guardar cambios" : "Publicar"} disabled={busy} onPress={() => void submit()} />
    </ScrollView>
  );
}

export async function readGuestDraft() {
  return readJson<PlanDraft>("agenda:guest-plan");
}

function nextDay(date: string) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + 1);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  row: { flexDirection: "row", gap: 8, width: "100%" },
  half: { flex: 1, minWidth: 0 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  check: { color: colors.ink, fontSize: 16 },
});
