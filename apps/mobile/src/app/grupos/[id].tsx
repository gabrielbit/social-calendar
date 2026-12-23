import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { FollowButton } from "@/components/follow-button";
import { Button, Loading, Muted } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import { useSession } from "@/state/session";

type Member = { user_id: string; display_name: string | null; slug: string | null; is_me: boolean };

export default function GroupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { audience, refresh } = useSession();
  const [name, setName] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id || !audience.id) {
      setLoading(false);
      return;
    }
    const db = getSupabase();
    void Promise.all([
      db.from("plan_groups").select("name").eq("id", id).maybeSingle(),
      db.from("group_roster").select("user_id, display_name, slug, is_me").eq("group_id", id),
    ]).then(([group, roster]) => {
      setName(group.data?.name ?? "Grupo");
      setMembers((roster.data ?? []) as Member[]);
      setLoading(false);
    });
  }, [id, audience.id]);

  if (!audience.id) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Muted>Entrá para ver este grupo.</Muted>
        <Button label="Entrar" onPress={() => router.push("/login")} />
      </ScrollView>
    );
  }
  if (loading) return <Loading />;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={styles.title}>{name}</Text>
      <Muted>Seguir a alguien del grupo es aparte: no cambia la membresía ni lo que cada uno suma.</Muted>
      {members.map((member) => (
        <Pressable key={member.user_id} style={styles.row} onPress={() => member.slug && router.push(`/a/${member.slug}`)}>
          <Text style={styles.name}>{member.display_name ?? "Integrante"}</Text>
          {!member.is_me ? (
            <FollowButton
              profileId={member.user_id}
              displayName={member.display_name ?? "Integrante"}
              following={audience.follows.includes(member.user_id)}
              pending={audience.pending.includes(member.user_id)}
            />
          ) : null}
        </Pressable>
      ))}
      <Button
        label="Salir del grupo"
        kind="secondary"
        onPress={() => {
          void getSupabase()
            .rpc("remove_group_member", { p_group_id: id, p_user_id: audience.id })
            .then(() => refresh())
            .then(() => router.replace("/calendario"));
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 12 },
  title: { color: colors.ink, fontSize: 26, fontWeight: "700" },
  row: { gap: 8, paddingVertical: 8 },
  name: { color: colors.ink, fontSize: 16 },
});
