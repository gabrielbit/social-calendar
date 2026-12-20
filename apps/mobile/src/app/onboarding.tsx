import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { Button, ErrorText, Field, Muted, Title } from "@/components/ui";
import { api } from "@/lib/api";
import { isAutoProfileSlug, slugify } from "@/lib/domain";
import { clearIntent, readIntent } from "@/lib/intent";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import { useSession } from "@/state/session";

export default function OnboardingScreen() {
  const router = useRouter();
  const { refresh, demo } = useSession();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [needsIdentity, setNeedsIdentity] = useState(false);
  const [followName, setFollowName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void prepare();
  }, []);

  async function prepare() {
    if (demo) {
      router.replace("/");
      return;
    }
    try {
      const supabase = getSupabase();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.replace("/login");
        return;
      }
      const { data: profile } = await supabase.from("profiles_public").select("display_name,slug").eq("id", user.id).maybeSingle();
      let identity = profile;
      if (!identity) {
        const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
        const meta = user.user_metadata ?? {};
        const displayName =
          (typeof meta.full_name === "string" && meta.full_name.trim()) ||
          (typeof meta.name === "string" && meta.name.trim()) ||
          `Persona ${suffix.slice(0, 6)}`;
        const created = await api.post<{ profile: { displayName: string; slug: string } }>("/profiles/onboarding", {
          displayName,
          slug: `persona-${suffix}`,
          allowContact: false,
        });
        identity = { display_name: created.profile.displayName, slug: created.profile.slug };
      }
      setName(identity.display_name);
      setSlug(identity.slug);
      if (isAutoProfileSlug(identity.slug)) {
        setNeedsIdentity(true);
        return;
      }
      await finish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos preparar tu cuenta.");
    }
  }

  async function saveIdentity() {
    setBusy(true);
    setError(null);
    try {
      const nextSlug = slugify(slug);
      if (nextSlug.length < 2) throw new Error("Elegí un usuario de al menos 2 caracteres.");
      await api.patch("/profiles/me", { displayName: name.trim(), slug: nextSlug });
      setNeedsIdentity(false);
      await finish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar el perfil.");
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    const pending = await readIntent();
    const supabase = getSupabase();
    if (pending?.intent === "follow") {
      const { data } = await supabase.from("profiles_public").select("display_name").eq("id", pending.target).maybeSingle();
      setFollowName(data?.display_name ?? pending.label ?? "este perfil");
      return;
    }
    if (pending?.intent === "save") {
      const { error: saveError } = await supabase.rpc("set_plan_state", { p_id: pending.target, p_action: "save" });
      await clearIntent();
      if (saveError) {
        setError("No pudimos guardar el plan. Puede haber terminado o ya no estar disponible.");
        return;
      }
    } else {
      await clearIntent();
    }
    await refresh();
    router.replace((pending?.next as "/") || "/");
  }

  async function confirmFollow() {
    const pending = await readIntent();
    if (pending?.intent !== "follow") return;
    setBusy(true);
    try {
      await api.post(`/community/follow/${pending.target}`, {});
      await clearIntent();
      await refresh();
      router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo seguir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Title>{needsIdentity ? "Elegí cómo te ven" : followName ? `¿Seguir a ${followName}?` : "Preparando tu cuenta"}</Title>
      {needsIdentity ? (
        <>
          <Muted>Mostramos tu nombre antes de actuar ante otras personas. Podés cambiarlo después.</Muted>
          <Field value={name} onChangeText={setName} placeholder="Nombre" />
          <Field autoCapitalize="none" value={slug} onChangeText={setSlug} placeholder="usuario" />
          <Button label="Continuar" disabled={busy} onPress={() => void saveIdentity()} />
        </>
      ) : null}
      {followName ? (
        <>
          <Muted>Seguir es una acción aparte de guardar un plan.</Muted>
          <Button label="Seguir" disabled={busy} onPress={() => void confirmFollow()} />
          <Button
            label="Ahora no"
            kind="secondary"
            onPress={() => {
              void clearIntent();
              router.replace("/");
            }}
          />
        </>
      ) : null}
      {!needsIdentity && !followName && !error ? <Muted>Un momento…</Muted> : null}
      <ErrorText>{error}</ErrorText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 20, gap: 12 },
});
