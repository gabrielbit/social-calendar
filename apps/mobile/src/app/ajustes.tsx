import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { Button, ErrorText, Field, Muted } from "@/components/ui";
import { api } from "@/lib/api";
import { slugify } from "@/lib/domain";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import { useSession } from "@/state/session";

type RequestRow = { followerId: string; profile: { display_name: string; slug: string } };

export default function SettingsScreen() {
  const router = useRouter();
  const { audience, refresh, demo, session } = useSession();
  const [name, setName] = useState(audience.name);
  const [slug, setSlug] = useState(audience.slug);
  const [bio, setBio] = useState("");
  const [isPrivate, setPrivate] = useState(audience.private);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session || demo) return;
    void api.get<{ requests: RequestRow[] }>("/community/requests").then((result) => setRequests(result.requests)).catch(() => undefined);
  }, [session, demo]);

  async function save() {
    setError(null);
    try {
      await api.patch("/profiles/me", {
        displayName: name.trim(),
        slug: slugify(slug),
        bio,
        isPrivate,
      });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar.");
    }
  }

  if (!session) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Muted>Entrá para editar tu perfil.</Muted>
        <Button label="Entrar" onPress={() => router.push("/login")} />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Field value={name} onChangeText={setName} placeholder="Nombre" />
      <Field autoCapitalize="none" value={slug} onChangeText={setSlug} placeholder="Usuario" />
      <Field value={bio} onChangeText={setBio} placeholder="Bio" multiline />
      <Pressable onPress={() => setPrivate((value) => !value)}>
        <Text style={styles.check}>{isPrivate ? "☑" : "☐"} Perfil privado</Text>
      </Pressable>
      <Muted>Si lo hacés privado, solo tus seguidores aceptados ven tus planes. Los seguidores actuales se mantienen.</Muted>
      <Button label="Guardar" onPress={() => void save()} />
      <ErrorText>{error}</ErrorText>
      {requests.length ? <Text style={styles.heading}>Solicitudes</Text> : null}
      {requests.map((request) => (
        <Pressable
          key={request.followerId}
          style={styles.request}
          onPress={() => {
            void api.post(`/community/requests/${request.followerId}`, { action: "accept" }).then(() => {
              setRequests((current) => current.filter((item) => item.followerId !== request.followerId));
            });
          }}
        >
          <Text style={styles.name}>{request.profile.display_name}</Text>
          <Text style={styles.accept}>Aceptar</Text>
        </Pressable>
      ))}
      <Button
        label="Cerrar sesión"
        kind="secondary"
        onPress={() => {
          void getSupabase().auth.signOut().then(() => router.replace("/"));
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, gap: 12 },
  check: { color: colors.ink, fontSize: 16 },
  heading: { color: colors.ink, fontWeight: "700", marginTop: 8 },
  request: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8 },
  name: { color: colors.ink },
  accept: { color: colors.accent },
});
