import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { FollowButton } from "@/components/follow-button";
import { PlanCard } from "@/components/plan-card";
import { Loading, Muted } from "@/components/ui";
import { PROFILE_TYPE_LABELS } from "@/lib/domain";
import { loadProfile, loadSocial } from "@/lib/queries";
import { collapseRecurringPlans } from "@/lib/social";
import { colors } from "@/lib/theme";
import type { ProfilePublic, SocialDate } from "@/lib/types";
import { useSession } from "@/state/session";

export default function PublicProfileScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { audience } = useSession();
  const [profile, setProfile] = useState<ProfilePublic | null>(null);
  const [events, setEvents] = useState<SocialDate[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    void loadProfile(slug)
      .then(async (next) => {
        setProfile(next);
        if (!next) return;
        const readable = audience.id === next.id || !next.is_private || audience.follows.includes(next.id);
        if (!readable) {
          setEvents([]);
          return;
        }
        const social = await loadSocial({ profileId: next.id });
        setEvents(collapseRecurringPlans(social.events));
      })
      .finally(() => setLoading(false));
  }, [slug, audience.id, audience.follows]);

  if (loading) return <Loading />;
  if (!profile) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Muted>No encontramos ese perfil.</Muted>
      </ScrollView>
    );
  }
  const readable = audience.id === profile.id || !profile.is_private || audience.follows.includes(profile.id);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={styles.name}>{profile.display_name}</Text>
      <Muted>
        @{profile.slug} · {PROFILE_TYPE_LABELS[profile.profile_type] ?? profile.profile_type}
        {profile.is_private ? " · Privado" : ""}
      </Muted>
      {readable && profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
      {readable && profile.public_location ? <Muted>{profile.public_location}</Muted> : null}
      {audience.id !== profile.id ? (
        <FollowButton
          profileId={profile.id}
          displayName={profile.display_name}
          isPrivate={profile.is_private}
          following={audience.follows.includes(profile.id)}
          pending={audience.pending.includes(profile.id)}
        />
      ) : null}
      {!readable ? <Muted>Este perfil es privado. Solicitá seguir para ver sus planes.</Muted> : null}
      {events.map((plan) => (
        <PlanCard key={plan.occurrence_id} plan={plan} audience={audience} context="profile" />
      ))}
      {readable && !events.length ? <Muted>Todavía no hay planes publicados para las próximas fechas.</Muted> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  name: { color: colors.ink, fontSize: 28, fontWeight: "700" },
  bio: { color: colors.ink, lineHeight: 22 },
});
