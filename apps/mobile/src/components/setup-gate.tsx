import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/lib/theme";
import { useSession } from "@/state/session";
import { Button } from "./ui";

export function SetupGate({ children }: { children: React.ReactNode }) {
  const { configured, demo, enterDemo } = useSession();
  if (configured || demo) return children;
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Agenda Comunidad</Text>
      <Text style={styles.copy}>
        Para ver planes reales, completá EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY y EXPO_PUBLIC_API_URL.
      </Text>
      <Button label="Ver la app con datos de ejemplo" kind="accent" onPress={enterDemo} />
      <Text style={styles.note}>La vista de ejemplo no publica ni guarda nada.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.canvas, justifyContent: "center", padding: 24, gap: 16 },
  title: { color: colors.ink, fontSize: 28, fontWeight: "700" },
  copy: { color: colors.muted, lineHeight: 22 },
  note: { color: colors.faint, fontSize: 12 },
});
