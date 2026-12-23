import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { Button, ErrorText, Loading, Muted } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import { useSession } from "@/state/session";

export default function InviteScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const router = useRouter();
  const { session, refresh } = useSession();
  const [name, setName] = useState<string | null>(null);
  const [valid, setValid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    void getSupabase()
      .rpc("preview_group_invitation", { p_token: token })
      .then(({ data, error: previewError }) => {
        if (previewError) setError(previewError.message);
        const row = (Array.isArray(data) ? data[0] : data) as { name?: string | null } | undefined;
        setValid(Boolean(row));
        setName(row?.name ?? null);
        setLoading(false);
      });
  }, [token, session]);

  if (loading) return <Loading />;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={styles.title}>{name ? `Te invitaron a ${name}` : "Invitación a un grupo privado"}</Text>
      <Muted>Unirte no implica seguir a nadie ni guardar estos planes.</Muted>
      {!valid ? <Muted>El enlace venció, se revocó o no es válido.</Muted> : null}
      {valid && !session ? <Button label="Entrar para unirte" onPress={() => router.push("/login")} /> : null}
      {valid && session ? (
        <Button
          label="Unirme"
          onPress={() => {
            void getSupabase()
              .rpc("accept_group_invitation", { p_token: token })
              .then(async ({ data, error: acceptError }) => {
                if (acceptError) {
                  setError(acceptError.message);
                  return;
                }
                await refresh();
                const groupId = typeof data === "string" ? data : (data as { id?: string } | null)?.id;
                router.replace(groupId ? `/grupos/${groupId}` : "/calendario");
              });
          }}
        />
      ) : null}
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 20, gap: 12 },
  title: { color: colors.ink, fontSize: 26, fontWeight: "700" },
});
