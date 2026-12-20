import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { config } from "@/lib/config";
import { saveIntent } from "@/lib/intent";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import type { Audience, SocialDate } from "@/lib/types";
import { useSession } from "@/state/session";
import { Button, Field } from "./ui";

export function PlanActions({
  plan,
  audience,
  showGoing,
  onChanged,
}: {
  plan: SocialDate;
  audience: Audience;
  showGoing?: boolean;
  onChanged?: () => void;
}) {
  const router = useRouter();
  const { demo } = useSession();
  const [saved, setSaved] = useState(plan.saved);
  const [going, setGoing] = useState(plan.going);
  const [reposted, setReposted] = useState(plan.reposts.some((post) => post.id === audience.id));
  const [note, setNote] = useState(plan.reposts.find((post) => post.id === audience.id)?.note ?? "");
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const group = audience.groups.find((item) => plan.contributions.some((contribution) => contribution.group_id === item.id));

  async function requireAccount(save: boolean) {
    await saveIntent(
      save
        ? { intent: "save", target: plan.occurrence_id, next: `/e/${plan.occurrence_id}`, label: plan.title }
        : { intent: "return", next: `/e/${plan.occurrence_id}` },
    );
    router.push("/login");
  }

  async function act(action: "save" | "unsave" | "going" | "not_going" | "repost" | "unrepost", nextNote = note) {
    if (!audience.id) {
      await requireAccount(action === "save");
      return;
    }
    if (demo) {
      setMessage("La vista de ejemplo no guarda cambios. Conectá el backend para usar tu agenda.");
      return;
    }
    const removing = action === "unsave" && going;
    if (removing) {
      Alert.alert("Quitar de Mi agenda", "También dejarás de marcar que vas. ¿Quitar de Mi agenda?", [
        { text: "Cancelar", style: "cancel" },
        { text: "Quitar", style: "destructive", onPress: () => void run("remove_confirmed", nextNote, action) },
      ]);
      return;
    }
    await run(action, nextNote, action);
  }

  async function run(rpcAction: string, nextNote: string, action: string) {
    setBusy(true);
    setMessage("");
    try {
      const { error } = await getSupabase().rpc("set_plan_state", {
        p_id: plan.occurrence_id,
        p_action: rpcAction,
        p_note: nextNote,
      });
      if (error) {
        setMessage(error.message);
        return;
      }
      if (action === "save" || action === "going") setSaved(true);
      if (action === "going") setGoing(true);
      if (action === "not_going" || action === "unsave") setGoing(false);
      if (action === "unsave") setSaved(false);
      if (action === "repost") setReposted(true);
      if (action === "unrepost") {
        setReposted(false);
        setNote("");
      }
      setEditing(false);
      setMessage(
        {
          save: "Guardado en Mi agenda · Solo vos",
          unsave: `Quitado de Mi agenda${group ? ` · Sigue en ${group.name}` : ""}`,
          going: plan.overlap ? "Vas a ir · Coincide con otro plan confirmado" : "Marcaste que vas · Solo vos",
          not_going: "Ya no vas · Sigue guardado",
          repost: nextNote.trim() ? "Comentario sumado a tu repost" : "Compartido en tu perfil",
          unrepost: "Quitado de tu perfil",
        }[action] ?? "",
      );
      onChanged?.();
    } catch {
      setMessage("No se pudo actualizar. Volvé a intentar.");
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const url = `${config.appUrl}/e/${plan.occurrence_id}`;
    await Share.share({ title: plan.title, message: `${plan.title}\n${url}`, url });
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable accessibilityLabel={saved ? "Quitar de Mi agenda" : "Guardar en Mi agenda"} disabled={busy} onPress={() => void act(saved ? "unsave" : "save")}>
          <Text style={[styles.icon, saved && styles.heart]}>{saved ? "♥" : "♡"}</Text>
        </Pressable>
        {plan.distributable && plan.author_id !== audience.id ? (
          <Pressable accessibilityLabel={reposted ? "Quitar repost" : "Repostear en mi perfil"} disabled={busy} onPress={() => void act(reposted ? "unrepost" : "repost", "")}>
            <Text style={[styles.icon, reposted && styles.on]}>{reposted ? "↻" : "↺"}</Text>
          </Pressable>
        ) : null}
        {plan.distributable ? (
          <Pressable accessibilityLabel="Compartir enlace" disabled={busy} onPress={() => void share()}>
            <Text style={styles.icon}>↗</Text>
          </Pressable>
        ) : null}
        {plan.distributable && audience.id ? (
          <Pressable accessibilityLabel="Sumar a grupo" onPress={() => router.push({ pathname: "/grupo-plan", params: { id: plan.occurrence_id } })}>
            <Text style={styles.icon}>＋</Text>
          </Pressable>
        ) : null}
        {showGoing ? (
          <Pressable style={styles.going} disabled={busy} onPress={() => void act(going ? "not_going" : "going")}>
            <Text style={styles.goingLabel}>{going ? "Ya no voy" : "Voy"}</Text>
          </Pressable>
        ) : null}
      </View>
      {showGoing ? <Text style={styles.hint}>«Voy» es privado. No reserva lugar ni incluye entrada.</Text> : null}
      {editing ? (
        <View style={styles.note}>
          <Field value={note} onChangeText={setNote} maxLength={240} placeholder="¿Por qué lo recomendás? (opcional)" />
          <Button label="Guardar comentario" onPress={() => void act("repost", note)} />
        </View>
      ) : null}
      {message ? (
        <Text style={styles.message}>
          {message}
          {reposted && message === "Compartido en tu perfil" ? "  " : ""}
        </Text>
      ) : null}
      {reposted && !editing && message.startsWith("Compartido") ? (
        <Pressable onPress={() => setEditing(true)}>
          <Text style={styles.link}>Sumar comentario</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  icon: { color: colors.ink, fontSize: 22 },
  heart: { color: colors.heart },
  on: { color: colors.accent },
  going: { marginLeft: "auto", borderRadius: 999, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 6 },
  goingLabel: { color: colors.ink, fontWeight: "600" },
  hint: { color: colors.faint, fontSize: 12 },
  note: { gap: 8 },
  message: { color: colors.muted, fontSize: 12 },
  link: { color: colors.accent, fontSize: 12 },
});
