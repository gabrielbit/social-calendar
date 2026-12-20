import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, Text } from "react-native";
import { Button, ErrorText, Field, Muted } from "@/components/ui";
import { config } from "@/lib/config";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import { useSession } from "@/state/session";

export default function GroupsScreen() {
  const router = useRouter();
  const { audience, refresh, demo } = useSession();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (demo) {
      setError("La vista de ejemplo no crea grupos.");
      return;
    }
    const { error: createError } = await getSupabase().rpc("create_plan_group", { p_name: name.trim() });
    if (createError) setError(createError.message);
    else {
      setName("");
      await refresh();
    }
  }

  async function invite(groupId: string) {
    const { data, error: inviteError } = await getSupabase().rpc("manage_group_invitation", { p_group_id: groupId, p_issue: true });
    if (inviteError) {
      setError(inviteError.message);
      return;
    }
    const rows = (Array.isArray(data) ? data : data ? [data] : []) as { token?: string }[];
    const token = rows[0]?.token;
    if (!token) {
      setError("No se pudo crear la invitación.");
      return;
    }
    const url = `${config.appUrl}/invitacion/${token}`;
    await Share.share({ message: url, url });
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Muted>Los grupos son privados. Sumar un plan no lo guarda en tu agenda ni lo publica.</Muted>
      {audience.groups.map((group) => (
        <Pressable key={group.id} style={styles.row} onPress={() => router.push(`/grupos/${group.id}`)}>
          <Text style={styles.name}>{group.name}</Text>
          {group.owner_id === audience.id ? (
            <Text style={styles.link} onPress={() => void invite(group.id)}>
              Invitar
            </Text>
          ) : null}
        </Pressable>
      ))}
      <Field value={name} onChangeText={setName} placeholder="Nombre del grupo" />
      <Button label="Crear grupo" onPress={() => void create()} />
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 12 },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  name: { color: colors.ink, fontSize: 16 },
  link: { color: colors.accent },
});
