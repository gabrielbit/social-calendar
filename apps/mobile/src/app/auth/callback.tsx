import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Loading, Muted, Screen } from "@/components/ui";

export default function AuthCallbackScreen() {
  const router = useRouter();
  const url = Linking.useURL();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function finish() {
      if (!url) return;
      try {
        const parsed = new URL(url);
        const code = parsed.searchParams.get("code");
        if (code) {
          const { error: exchangeError } = await getSupabase().auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        }
        router.replace("/onboarding");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "No se pudo completar el acceso.");
      }
    }
    void finish();
  }, [url, router]);

  if (error) {
    return (
      <Screen style={{ padding: 20, justifyContent: "center" }}>
        <Muted>{error}</Muted>
      </Screen>
    );
  }
  return <Loading />;
}
