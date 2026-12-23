import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Board } from "@/components/board";
import { SetupGate } from "@/components/setup-gate";
import { colors } from "@/lib/theme";

export default function LatestScreen() {
  const router = useRouter();
  return (
    <SetupGate>
      <View style={styles.screen}>
        <Board />
        <Pressable style={styles.fab} onPress={() => router.push("/publicar")} accessibilityLabel="Publicar">
          <Text style={styles.fabLabel}>Publicar</Text>
        </Pressable>
      </View>
    </SetupGate>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  fab: {
    position: "absolute",
    right: 16,
    bottom: 88,
    backgroundColor: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  fabLabel: { color: colors.canvas, fontWeight: "700" },
});
