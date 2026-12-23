import { Link, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { PlanCard } from "@/components/plan-card";
import { Button, ErrorText, Field, Loading, Muted, Pill, Title } from "@/components/ui";
import { dateWindow, defaultLayers, filterPlans, collapseRecurringPlans, ranges, wallChronological, type PlanRange } from "@/lib/social";
import { deviceZone, formatRangeLabel, groupByDay } from "@/lib/dates";
import { getSupabase } from "@/lib/supabase";
import { readJson, readText, writeJson, writeText } from "@/lib/storage";
import { colors } from "@/lib/theme";
import type { PlanChange } from "@/lib/types";
import { usePlans } from "@/state/plans";
import { useSession } from "@/state/session";

export function Board({ calendar }: { calendar?: boolean }) {
  const router = useRouter();
  const { audience, demo } = useSession();
  const { data, changes, error, loading, reload } = usePlans();
  const [range, setRange] = useState<PlanRange>("todo");
  const [location, setLocation] = useState("");
  const [draftZone, setDraftZone] = useState("");
  const [editingZone, setEditingZone] = useState(false);
  const [layers, setLayers] = useState(defaultLayers);
  const [agendasOpen, setAgendasOpen] = useState(false);
  const [since, setSince] = useState<number>();
  const zone = deviceZone();
  const now = useMemo(() => new Date(), [data]);

  useEffect(() => {
    const key = `agenda:zone:${audience.id ?? "guest"}`;
    void readText(key).then((value) => {
      setLocation(value);
      setDraftZone(value);
    });
    void readJson<string[]>(`agenda:layers:${audience.id ?? "guest"}`).then((saved) => {
      if (Array.isArray(saved) && saved.every((item) => typeof item === "string")) setLayers(saved);
    });
  }, [audience.id]);

  useEffect(() => {
    if (!audience.id || demo || range !== "semana" || !calendar) return;
    void getSupabase()
      .rpc("visit_week")
      .then(({ data: stamp, error: visitError }) => {
        if (!visitError && stamp) setSince(Date.parse(String(stamp)));
      });
  }, [audience.id, demo, range, calendar]);

  if (loading && !data) return <Loading />;

  const events = data?.events ?? [];
  const selected = calendar ? layers : undefined;
  const filtered = collapseRecurringPlans(
    filterPlans(events, { range, now, zone, location, layers: selected }),
    Boolean(calendar),
    wallChronological(range) ? "start" : "activity",
  );
  const bounds = dateWindow(now, range, zone);
  const mine = layers.length === 1 && layers[0] === "mine";
  const going = layers.length === 1 && layers[0] === "going";
  const options = [
    { id: "mine", name: "Mi agenda" },
    { id: "following", name: "Siguiendo" },
    { id: "suggested", name: "Sugeridos" },
    ...audience.groups.map((group) => ({ id: group.id, name: group.name })),
  ];

  async function persistLayers(next: string[]) {
    setLayers(next);
    await writeJson(`agenda:layers:${audience.id ?? "guest"}`, next);
  }

  const empty = (
    <View style={styles.empty}>
      <Muted>
        {!layers.length && calendar
          ? "Activá una agenda para ver sus planes."
          : mine
            ? "No tenés guardados para estas fechas. Tocá el corazón en un plan para encontrarlo acá."
            : going
              ? "Cuando marques «Voy», vas a encontrar tus planes confirmados acá."
              : "No encontramos planes para estas fechas."}
      </Muted>
      {range !== "todo" ? <Button label={range === "semana" ? "Próxima semana" : "Ver más fechas"} kind="secondary" onPress={() => setRange(range === "semana" ? "proxima" : "todo")} /> : null}
      <Button label="Buscar personas" kind="secondary" onPress={() => router.push("/explorar")} />
      <Button label="Publicar un plan" kind="secondary" onPress={() => router.push("/publicar")} />
    </View>
  );

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Title>{calendar ? "Calendario" : "Lo último"}</Title>
        <View style={styles.headerActions}>
          {!calendar ? (
            <Pressable onPress={() => router.push("/explorar")} accessibilityLabel="Buscar personas y planes">
              <Text style={styles.icon}>⌕</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => setEditingZone((value) => !value)}>
            <Text style={styles.zone}>{location || "Elegir zona"}</Text>
          </Pressable>
        </View>
      </View>
      {!audience.id && !calendar ? <Muted>Descubrí planes y seguí a quienes los comparten.</Muted> : null}
      {demo ? <Text style={styles.demo}>Datos de ejemplo. No son planes publicados.</Text> : null}
      {editingZone ? (
        <View style={styles.zoneForm}>
          <Field value={draftZone} onChangeText={setDraftZone} placeholder="Ciudad o zona de sugerencias" />
          <Button
            label="Aplicar"
            kind="secondary"
            onPress={() => {
              const text = draftZone.trim();
              setLocation(text);
              setEditingZone(false);
              void writeText(`agenda:zone:${audience.id ?? "guest"}`, text);
            }}
          />
        </View>
      ) : null}
      <View style={styles.pills}>
        {(Object.keys(ranges) as PlanRange[])
          .filter((key) => key !== "proxima" || range === "proxima")
          .map((key) => (
            <Pill key={key} label={ranges[key]} active={range === key} onPress={() => setRange(key)} />
          ))}
        {calendar ? (
          <>
            <Pill label="Mi agenda" active={mine} onPress={() => void persistLayers(mine ? defaultLayers : ["mine"])} />
            <Pill label="Voy" active={going} onPress={() => void persistLayers(going ? defaultLayers : ["going"])} />
            <Pill label="Agendas" active={agendasOpen} onPress={() => setAgendasOpen((value) => !value)} />
          </>
        ) : null}
      </View>
      {calendar && agendasOpen ? (
        <View style={styles.agendas}>
          {options.map((option) => (
            <Pressable
              key={option.id}
              onPress={() => {
                const current = layers.filter((item) => item !== "going");
                void persistLayers(current.includes(option.id) ? current.filter((item) => item !== option.id) : [...current, option.id]);
              }}
            >
              <Text style={styles.check}>{layers.includes(option.id) ? "☑" : "☐"} {option.name}</Text>
            </Pressable>
          ))}
          {audience.id ? <Button label="Gestionar grupos" kind="secondary" onPress={() => router.push("/grupos")} /> : null}
        </View>
      ) : null}
      {!calendar ? (
        <Link href="/calendario">
          <Text style={styles.link}>Ver en calendario</Text>
        </Link>
      ) : null}
      {bounds.end ? <Muted>{formatRangeLabel(bounds.start, bounds.end, zone)}</Muted> : null}
      <Changes changes={changes} onReviewed={() => void reload()} />
      <ErrorText>{error}</ErrorText>
      {calendar
        ? groupByDay(filtered).map((day) => (
            <View key={day.key} style={styles.day}>
              <Text style={styles.dayLabel}>{day.label}</Text>
              {day.events.map((plan) => (
                <PlanCard key={plan.occurrence_id} plan={plan} audience={data?.audience ?? audience} context="calendar" onChanged={() => void reload()} />
              ))}
            </View>
          ))
        : filtered.map((plan) => (
            <PlanCard key={plan.occurrence_id} plan={plan} audience={data?.audience ?? audience} context="wall" onChanged={() => void reload()} />
          ))}
      {!filtered.length ? empty : null}
      {range === "semana" && filtered.length ? (
        <Pressable onPress={() => setRange("proxima")}>
          <Text style={styles.link}>Próxima semana →</Text>
        </Pressable>
      ) : null}
      {since ? <Muted>{filtered.filter((event) => Date.parse(event.published_at) > since).length ? "Hay planes nuevos" : "Estás al día"}</Muted> : null}
    </ScrollView>
  );
}

function Changes({ changes, onReviewed }: { changes: PlanChange[]; onReviewed: () => void }) {
  if (!changes.length) return null;
  return (
    <View style={styles.changes}>
      {changes.map((change) => (
        <View key={change.occurrence_id} style={styles.change}>
          <Text style={styles.changeTitle}>
            {change.going ? "Voy · " : ""}
            {!change.current_details ? "Un plan ya no está disponible" : `${change.current_details.cancelled ? "Se canceló" : "Cambió"}: ${change.title}`}
          </Text>
          <Pressable
            onPress={() => {
              void getSupabase()
                .rpc("set_plan_state", { p_id: change.occurrence_id, p_action: "review" })
                .then(() => onReviewed());
            }}
          >
            <Text style={styles.link}>Marcar como revisado</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, paddingBottom: 120, gap: 10 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { color: colors.ink, fontSize: 22 },
  zone: { color: colors.accent, maxWidth: 120 },
  demo: { color: colors.accent, fontSize: 12 },
  zoneForm: { gap: 8 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 4 },
  agendas: { gap: 8, padding: 12, borderRadius: 16, backgroundColor: colors.surface },
  check: { color: colors.ink, paddingVertical: 6 },
  link: { color: colors.accent, marginTop: 4 },
  empty: { gap: 10, paddingVertical: 12 },
  day: { marginTop: 8 },
  dayLabel: { color: colors.ink, fontWeight: "700" },
  changes: { gap: 8 },
  change: { padding: 12, borderRadius: 16, backgroundColor: colors.accentSoft, gap: 6 },
  changeTitle: { color: colors.ink, fontWeight: "600" },
});
