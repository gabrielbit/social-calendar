import { TabList, TabSlot, TabTrigger, Tabs } from "expo-router/ui";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "@/lib/theme";

export default function AppTabs() {
  return (
    <Tabs>
      <TabSlot />
      <TabList style={styles.list}>
        <TabTrigger name="index" href="/" asChild>
          <TabButton>Lo último</TabButton>
        </TabTrigger>
        <TabTrigger name="calendario" href="/calendario" asChild>
          <TabButton>Calendario</TabButton>
        </TabTrigger>
        <TabTrigger name="perfil" href="/perfil" asChild>
          <TabButton>Perfil</TabButton>
        </TabTrigger>
      </TabList>
    </Tabs>
  );
}

function TabButton({ children, isFocused, ...props }: { children: string; isFocused?: boolean }) {
  return (
    <Pressable {...props} style={styles.tab}>
      <Text style={[styles.label, isFocused && styles.active]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: "row",
    justifyContent: "space-around",
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
  },
  tab: { paddingHorizontal: 8 },
  label: { color: colors.muted, fontWeight: "600" },
  active: { color: colors.accent },
});
