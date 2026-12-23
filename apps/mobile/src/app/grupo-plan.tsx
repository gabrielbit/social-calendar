import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { Button, ErrorText, Muted, Pill } from "@/components/ui";
import { editGroupPlans } from "@/lib/group-plans";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import { usePlans } from "@/state/plans";
import { useSession } from "@/state/session";

export default function GroupPlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { audience, demo } = useSession();
  const { data, reload } = usePlans();
  const plan = data?.events.find((event) => event.occurrence_id === id);
  const [selected, setSelected] = useState<string[]>(plan?.contributions.map((item) => item.group_id) ?? []);
  const [scope, setScope] = useState<"occurrence" | "series">("occurrence");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!plan || demo) {
      setError(demo ? "La vista de ejemplo no cambia grupos." : "No encontramos el plan.");
      return;
    }
    const current = new Set(plan.contributions.map((item) => item.group_id));
    const add = selected.filter((groupId) => !current.has(groupId));
    const remove = [...current].filter((groupId) => !selected.includes(groupId));
    try {
      await editGroupPlans(getSupabase(), {
        occurrenceId: plan.occurrence_id,
        add,
        remove,
        scope: plan.rrule ? scope : "occurrence",
      });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No se pudo completar la acción. Volvé a intentar.");
      return;
    }
    await reload();
    router.back();
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Muted>Solo el grupo ve tus aportes. No se guardan en Mi agenda ni se publican en tu perfil.</Muted>
      {audience.groups.map((group) => (
        <Pressable
          key={group.id}
          onPress={() => setSelected((current) => (current.includes(group.id) ? current.filter((item) => item !== group.id) : [...current, group.id]))}
        >
          <Text style={styles.row}>{selected.includes(group.id) ? "☑" : "☐"} {group.name}</Text>
        </Pressable>
      ))}
      {!audience.groups.length ? <Muted>Todavía no tenés grupos. Crealos desde el calendario.</Muted> : null}
      {plan?.rrule ? (
        <>
          <Pill label="Solo esta fecha" active={scope === "occurrence"} onPress={() => setScope("occurrence")} />
          <Pill label="Toda la serie" active={scope === "series"} onPress={() => setScope("series")} />
        </>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <Button label="Guardar" onPress={() => void save()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 12 },
  row: { color: colors.ink, fontSize: 16, paddingVertical: 8 },
});
