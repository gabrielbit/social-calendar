import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { mediaSource } from "@/lib/media";
import { colors } from "@/lib/theme";

export function MediaImage({
  url,
  label,
  style,
}: {
  url: string | null | undefined;
  label: string;
  style?: object;
}) {
  const [source, setSource] = useState<{ uri: string; headers?: Record<string, string> } | null>(null);

  useEffect(() => {
    let active = true;
    void mediaSource(url).then((next) => {
      if (active) setSource(next);
    });
    return () => {
      active = false;
    };
  }, [url]);

  if (!source) {
    return (
      <View style={[styles.fallback, style]}>
        <Text style={styles.letter}>{label.slice(0, 1).toUpperCase()}</Text>
      </View>
    );
  }
  return <Image source={source} style={[styles.image, style]} contentFit="cover" />;
}

const styles = StyleSheet.create({
  image: { backgroundColor: colors.accentSoft },
  fallback: { backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" },
  letter: { color: colors.accent, fontSize: 22, fontWeight: "700" },
});
