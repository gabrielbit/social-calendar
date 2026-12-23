import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { PlanCard } from "@/components/plan-card";
import { SetupGate } from "@/components/setup-gate";
import { Button, Loading, Muted, Title } from "@/components/ui";
import { collapseRecurringPlans } from "@/lib/social";
import { loadSocial } from "@/lib/queries";
import { colors } from "@/lib/theme";
import type { SocialDate } from "@/lib/types";
import { useSession } from "@/state/session";

export default function ProfileTab() {
  const router = useRouter();
  const { audience, session } = useSession();
  const [events, setEvents] = useState<SocialDate[]>([]);
  const [loading, setLoading] = useState(Boolean(audience.id));

  useEffect(() => {
    if (!audience.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadSocial({ profileId: audience.id })
      .then((data) => setEvents(collapseRecurringPlans(data.events)))
      .finally(() => setLoading(false));
  }, [audience.id]);

  return (
    <SetupGate>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Title>Perfil</Title>
        {!session ? (
          <View style={styles.block}>
            <Muted>Entrá para guardar planes, seguir personas y publicar.</Muted>
            <Button label="Entrar" onPress={() => router.push("/login")} />
          </View>
        ) : (
          <View style={styles.block}>
            <Text style={styles.name}>{audience.name || "Tu perfil"}</Text>
            {audience.slug ? <Muted>@{audience.slug}</Muted> : null}
            <Button label="Ver perfil público" kind="secondary" onPress={() => audience.slug && router.push(`/a/${audience.slug}`)} />
            <Button label="Ajustes" kind="secondary" onPress={() => router.push("/ajustes")} />
            <Button label="Publicar un plan" onPress={() => router.push("/publicar")} />
          </View>
        )}
        {loading ? <Loading /> : null}
        {events.map((plan) => (
          <PlanCard key={plan.occurrence_id} plan={plan} audience={audience} context="profile" />
        ))}
      </ScrollView>
    </SetupGate>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 16, paddingBottom: 120, gap: 12 },
  block: { gap: 10 },
  name: { color: colors.ink, fontSize: 22, fontWeight: "700" },
});
