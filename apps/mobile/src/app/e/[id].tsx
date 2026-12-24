import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { MediaImage } from "@/components/media-image";
import { PlanActions } from "@/components/plan-actions";
import { Button, ErrorText, Loading, Muted } from "@/components/ui";
import { api } from "@/lib/api";
import { formatEventDate, formatEventTime } from "@/lib/dates";
import { plainText, recurrenceLabel } from "@/lib/domain";
import { loadDetail } from "@/lib/queries";
import { colors } from "@/lib/theme";
import type { OccurrenceDetail } from "@/lib/types";
import { useSession } from "@/state/session";

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { audience, demo } = useSession();
  const [detail, setDetail] = useState<OccurrenceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);

  async function reload() {
    if (!id) return;
    try {
      setDetail(await loadDetail(id));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo abrir el plan.");
    }
  }

  useEffect(() => {
    void reload();
  }, [id]);

  useEffect(() => {
    if (demo || !audience.id) {
      setAdmin(false);
      return;
    }
    void api
      .get<{ admin: boolean }>("/admin/status")
      .then((status) => setAdmin(Boolean(status.admin)))
      .catch(() => setAdmin(false));
  }, [audience.id, demo]);

  if (!detail && !error) return <Loading />;
  if (!detail) {
    return (
      <View style={styles.missing}>
        <Muted>Este plan no está disponible.</Muted>
        <ErrorText>{error}</ErrorText>
      </View>
    );
  }

  const own =
    detail.event.author_id === audience.id ||
    (admin && detail.event.author?.slug === "agenda-social");
  const place =
    detail.event.location_mode === "online"
      ? "Online"
      : [detail.event.venue?.name, detail.event.venue?.zone ?? detail.event.venue?.city].filter(Boolean).join(" · ");

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <MediaImage url={detail.event.cover_image_url} label={detail.event.title} style={styles.cover} />
      <Text style={styles.title}>{detail.event.title}</Text>
      {detail.cancelled ? <Text style={styles.cancel}>Este plan se canceló.</Text> : null}
      <Muted>
        {formatEventDate(detail.starts_at, detail.timezone)} · {formatEventTime(detail.starts_at, detail.ends_at, detail.timezone, detail.all_day)}
      </Muted>
      {place ? <Muted>{place}</Muted> : null}
      {detail.event.rrule ? <Muted>{recurrenceLabel(detail.event.rrule)}</Muted> : null}
      {detail.event.author ? (
        <Link href={`/a/${detail.event.author.slug}`}>
          <Text style={styles.link}>Publicado por @{detail.event.author.slug}</Text>
        </Link>
      ) : null}
      {plainText(detail.event.description_html) ? <Text style={styles.body}>{plainText(detail.event.description_html)}</Text> : null}
      {detail.social && !detail.cancelled ? (
        <PlanActions plan={detail.social} audience={detail.audience} showGoing onChanged={() => void reload()} />
      ) : null}
      {own ? (
        <View style={styles.owner}>
          <Button label="Editar" kind="secondary" onPress={() => router.push(`/editar/${detail.event.id}?ocurrencia=${detail.id}`)} />
          <Button
            label="Cancelar esta fecha"
            kind="secondary"
            onPress={() => {
              if (demo) return;
              Alert.alert("Cancelar", "¿Cancelar esta fecha?", [
                { text: "Volver", style: "cancel" },
                {
                  text: "Cancelar fecha",
                  style: "destructive",
                  onPress: () => {
                    void api.post(`/events/occurrences/${detail.id}/cancel`, { scope: "this" }).then(() => reload());
                  },
                },
              ]);
            }}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  cover: { width: "100%", height: 220, borderRadius: 20 },
  title: { color: colors.ink, fontSize: 28, fontWeight: "700" },
  body: { color: colors.ink, lineHeight: 22 },
  link: { color: colors.accent },
  cancel: { color: colors.danger, fontWeight: "600" },
  owner: { gap: 8, marginTop: 8 },
  missing: { flex: 1, padding: 20, backgroundColor: colors.canvas },
});
