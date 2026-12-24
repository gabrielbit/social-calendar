import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button, ErrorText, Field, Muted, Pill } from "@/components/ui";
import { config } from "@/lib/config";
import { formatEventClock, formatEventDate } from "@/lib/dates";
import { searchPeople, searchPlaces, searchPlans } from "@/lib/queries";
import { searchEventHits, type SearchEventHit, type SearchWhen } from "@/lib/search";
import { colors } from "@/lib/theme";

type PlanRow = {
  occurrence_id: string;
  title: string;
  starts_at: string;
  timezone: string;
  all_day: boolean;
  author_slug: string;
  author_name?: string;
  venue_name?: string | null;
  memory_label?: string | null;
};

function fromHit(hit: SearchEventHit): PlanRow {
  return {
    occurrence_id: hit.occurrenceId,
    title: hit.title,
    starts_at: hit.startsAt,
    timezone: hit.timezone,
    all_day: hit.allDay,
    author_slug: hit.authorSlug,
    author_name: hit.authorName,
    venue_name: hit.venueName ?? hit.zone,
    memory_label: hit.memoryLabel,
  };
}

export default function ExploreScreen() {
  const [query, setQuery] = useState("");
  const [when, setWhen] = useState<SearchWhen>("upcoming");
  const [whenChosen, setWhenChosen] = useState(false);
  const [people, setPeople] = useState<{ id: string; slug: string; display_name: string; is_private: boolean }[]>([]);
  const [places, setPlaces] = useState<{ id: string; slug: string; name: string; zone: string | null; address: string | null }[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ranked, setRanked] = useState(false);

  async function search(nextWhen = when, chosen = whenChosen, nextQuery = query) {
    setError(null);
    try {
      const q = nextQuery.trim().replace(/^@/, "");
      if (!q) {
        const [nextPlans] = await Promise.all([
          nextWhen === "past" || chosen
            ? searchEventHits({ when: nextWhen }).then((result) => result.results.map(fromHit))
            : searchPlans(""),
        ]);
        setPeople([]);
        setPlaces([]);
        setPlans(nextPlans);
        setRanked(false);
        return;
      }

      const [nextPeople, nextPlaces, nextSearch] = await Promise.all([
        searchPeople(q),
        searchPlaces(q),
        searchEventHits({ q, when: chosen ? nextWhen : undefined }),
      ]);
      setPeople(nextPeople);
      setPlaces(nextPlaces);
      setPlans(nextSearch.results.map(fromHit));
      setWhen(nextSearch.when);
      setRanked(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo buscar.");
    }
  }

  useEffect(() => {
    void search("upcoming", false, "");
    // Carga inicial cronológica, igual que Explorar web sin consulta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function chooseWhen(next: SearchWhen) {
    setWhen(next);
    setWhenChosen(true);
    void search(next, true, query);
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Muted>Buscá una persona, un lugar o un plan.</Muted>
      <Field
        value={query}
        onChangeText={setQuery}
        placeholder="Persona, lugar, plan o recuerdo"
        autoFocus
        onSubmitEditing={() => void search(when, whenChosen, query)}
      />
      <View style={styles.pills}>
        <Pill label="Próximos" active={when === "upcoming"} onPress={() => chooseWhen("upcoming")} />
        <Pill label="Pasados" active={when === "past"} onPress={() => chooseWhen("past")} />
      </View>
      <Button label="Buscar" onPress={() => void search(when, whenChosen, query)} />
      <ErrorText>{error}</ErrorText>

      {ranked ? <Muted>Planes por relevancia</Muted> : <Muted>Planes por fecha</Muted>}
      {plans.map((plan) => (
        <Link key={plan.occurrence_id} href={`/e/${plan.occurrence_id}`} asChild>
          <Pressable style={styles.row}>
            <Text style={styles.title}>{plan.title}</Text>
            <Text style={styles.meta}>
              {formatEventDate(plan.starts_at, plan.timezone)} · {formatEventClock(plan.starts_at, plan.timezone, plan.all_day)}
              {plan.venue_name ? ` · ${plan.venue_name}` : ""}
              {` · ${plan.author_name ?? `@${plan.author_slug}`}`}
            </Text>
            {plan.memory_label ? <Text style={styles.memory}>{plan.memory_label}</Text> : null}
          </Pressable>
        </Link>
      ))}

      {people.length ? <Muted>Personas</Muted> : null}
      {people.map((person) => (
        <Link key={person.id} href={`/a/${person.slug}`} asChild>
          <Pressable style={styles.row}>
            <Text style={styles.title}>{person.display_name}</Text>
            <Text style={styles.meta}>@{person.slug}{person.is_private ? " · Privado" : ""}</Text>
          </Pressable>
        </Link>
      ))}
      {places.length ? <Muted>Lugares</Muted> : null}
      {places.map((place) => (
        <Pressable
          key={place.id}
          style={styles.row}
          onPress={() => void Linking.openURL(`${config.appUrl}/l/${place.slug}`)}
        >
          <Text style={styles.title}>{place.name}</Text>
          <Text style={styles.meta}>{place.zone ?? place.address ?? "Lugar"}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 10 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { color: colors.ink, fontSize: 16, fontWeight: "600" },
  meta: { color: colors.muted, marginTop: 2 },
  memory: { color: colors.accent, marginTop: 4, fontSize: 12 },
});
