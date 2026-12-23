import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatEventClock, formatEventDate } from "@/lib/dates";
import { recurrenceLabel } from "@/lib/domain";
import { colors } from "@/lib/theme";
import type { Audience, SocialDate } from "@/lib/types";
import { FollowButton } from "./follow-button";
import { MediaImage } from "./media-image";
import { PlanActions } from "./plan-actions";

export function PlanCard({
  plan,
  audience,
  context,
  onChanged,
}: {
  plan: SocialDate;
  audience: Audience;
  context: "wall" | "calendar" | "profile";
  onChanged?: () => void;
}) {
  const ended = Date.parse(plan.ends_at) <= Date.now();
  const posts = plan.reposts;
  const first = posts.find((post) => audience.follows.includes(post.id)) ?? posts[0];
  const weekday = new Intl.DateTimeFormat("es", { weekday: "long", timeZone: plan.timezone }).format(new Date(plan.starts_at));
  const repeat = recurrenceLabel(plan.rrule, weekday, plan.timezone);

  return (
    <View style={styles.card}>
      <Link href={`/e/${plan.occurrence_id}`} asChild>
        <Pressable>
          <MediaImage url={plan.cover_image_url} label={plan.title} style={styles.cover} />
        </Pressable>
      </Link>
      <View style={styles.body}>
        <Text style={styles.when}>
          {context === "wall" ? `${formatEventDate(plan.starts_at, plan.timezone)} · ` : ""}
          {formatEventClock(plan.starts_at, plan.timezone, plan.all_day)}
          {ended ? " · Ya pasó" : ""}
        </Text>
        <Link href={`/e/${plan.occurrence_id}`}>
          <Text style={styles.title}>{plan.title}</Text>
        </Link>
        <Text style={styles.place}>{[plan.venue_name, plan.zone ?? plan.city].filter(Boolean).join(" · ")}</Text>
        {repeat ? <Text style={styles.meta}>{repeat}{context !== "calendar" ? " · próxima edición" : ""}</Text> : null}
        {first?.note ? <Text style={styles.note}>«{first.note}»</Text> : null}
        <Text style={styles.meta}>
          {first ? `Compartido por ${first.name} · ` : ""}
          {first ? "Original de " : "Publicado por "}
          <Link href={`/a/${plan.author_slug}`}>
            <Text style={styles.link}>@{plan.author_slug}</Text>
          </Link>
        </Text>
        {context !== "profile" && plan.suggested ? (
          <View style={styles.suggest}>
            <Text style={styles.meta}>Sugerido ·</Text>
            <FollowButton
              profileId={first?.id ?? plan.author_id}
              displayName={first?.name ?? plan.author_name}
              following={false}
              pending={audience.pending.includes(first?.id ?? plan.author_id)}
            />
          </View>
        ) : null}
        {context === "calendar" ? (
          <Text style={styles.origin}>
            {[
              plan.own && "Tus planes",
              plan.saved && "Mi agenda",
              plan.following && "Siguiendo",
              ...plan.contributions.map((item) => `${audience.groups.find((group) => group.id === item.group_id)?.name ?? "Grupo"} · ${item.name}`),
            ]
              .filter(Boolean)
              .join(" / ")}
          </Text>
        ) : null}
        {!ended ? <PlanActions plan={plan} audience={audience} showGoing={context === "calendar" && plan.saved} onChanged={onChanged} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  cover: { width: 92, height: 116, borderRadius: 16 },
  body: { flex: 1, minWidth: 0 },
  when: { color: colors.accent, fontSize: 12, fontWeight: "600" },
  title: { color: colors.ink, fontSize: 18, fontWeight: "700", marginTop: 4 },
  place: { color: colors.muted, marginTop: 4 },
  meta: { color: colors.muted, fontSize: 12, marginTop: 4 },
  note: { color: colors.ink, marginTop: 6 },
  link: { color: colors.ink },
  suggest: { marginTop: 8, gap: 8, flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  origin: { color: colors.accent, fontSize: 12, marginTop: 4 },
});
