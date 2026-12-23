import { Link } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { Button, ErrorText, Field, Muted } from "@/components/ui";
import { formatEventClock, formatEventDate } from "@/lib/dates";
import { searchPeople, searchPlans } from "@/lib/queries";
import { colors } from "@/lib/theme";

export default function ExploreScreen() {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<{ id: string; slug: string; display_name: string; is_private: boolean }[]>([]);
  const [plans, setPlans] = useState<{ occurrence_id: string; title: string; starts_at: string; timezone: string; all_day: boolean; author_slug: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    setError(null);
    try {
      const q = query.trim().replace(/^@/, "");
      const [nextPeople, nextPlans] = await Promise.all([q ? searchPeople(q) : Promise.resolve([]), searchPlans(q)]);
      setPeople(nextPeople);
      setPlans(nextPlans);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo buscar.");
    }
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Muted>Buscá una persona o un plan.</Muted>
      <Field value={query} onChangeText={setQuery} placeholder="Nombre, @usuario o título del plan" onSubmitEditing={() => void search()} />
      <Button label="Buscar" onPress={() => void search()} />
      <ErrorText>{error}</ErrorText>
      {people.map((person) => (
        <Link key={person.id} href={`/a/${person.slug}`} asChild>
          <Pressable style={styles.row}>
            <Text style={styles.title}>{person.display_name}</Text>
            <Text style={styles.meta}>@{person.slug}{person.is_private ? " · Privado" : ""}</Text>
          </Pressable>
        </Link>
      ))}
      {plans.map((plan) => (
        <Link key={plan.occurrence_id} href={`/e/${plan.occurrence_id}`} asChild>
          <Pressable style={styles.row}>
            <Text style={styles.title}>{plan.title}</Text>
            <Text style={styles.meta}>
              {formatEventDate(plan.starts_at, plan.timezone)} · {formatEventClock(plan.starts_at, plan.timezone, plan.all_day)} · @{plan.author_slug}
            </Text>
          </Pressable>
        </Link>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 10 },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  meta: { color: colors.muted, marginTop: 2 },
});
