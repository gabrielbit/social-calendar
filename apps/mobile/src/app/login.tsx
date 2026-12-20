import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { Button, ErrorText, Field, Muted, Title } from "@/components/ui";
import { clearIntent } from "@/lib/intent";
import { getSupabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<"email" | "password" | "signup">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const redirectTo = Linking.createURL("auth/callback");

  async function enter() {
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabase();
      if (mode === "email") {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: redirectTo },
        });
        if (otpError) throw otpError;
        setSent(true);
        return;
      }
      if (mode === "signup") {
        if (password !== confirm) throw new Error("Las contraseñas no coinciden.");
        const { data, error: signError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: redirectTo },
        });
        if (signError) throw signError;
        if (!data.session) {
          setSent(true);
          return;
        }
      } else {
        const { error: signError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (signError) throw signError;
      }
      router.replace("/onboarding");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo entrar.");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabase();
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (oauthError || !data.url) throw oauthError ?? new Error("No se pudo abrir Google.");
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type !== "success") return;
      const url = new URL(result.url);
      const code = url.searchParams.get("code");
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) throw exchangeError;
      }
      router.replace("/onboarding");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo entrar con Google.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Title>Entrá o creá tu cuenta</Title>
      <Muted>Un solo acceso para cuentas nuevas y existentes. Entrar con Google no conecta Calendar.</Muted>
      {sent ? (
        <Text style={styles.sent}>Revisá tu correo. El enlace abre esta app y conserva lo que ibas a hacer.</Text>
      ) : (
        <>
          <Button label="Continuar con Google" kind="accent" disabled={busy} onPress={() => void google()} />
          <Field autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} placeholder="Correo" />
          {mode !== "email" ? <Field secureTextEntry value={password} onChangeText={setPassword} placeholder="Contraseña" /> : null}
          {mode === "signup" ? <Field secureTextEntry value={confirm} onChangeText={setConfirm} placeholder="Repetí la contraseña" /> : null}
          <Button label={mode === "email" ? "Enviar enlace" : mode === "signup" ? "Crear cuenta" : "Entrar"} disabled={busy} onPress={() => void enter()} />
          <Button label={mode === "email" ? "Usar contraseña" : "Usar enlace por correo"} kind="secondary" onPress={() => setMode(mode === "email" ? "password" : "email")} />
          <Button label={mode === "signup" ? "Ya tengo cuenta" : "Crear cuenta con contraseña"} kind="secondary" onPress={() => setMode(mode === "signup" ? "password" : "signup")} />
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <Button
        label="Cancelar"
        kind="secondary"
        onPress={() => {
          void clearIntent();
          router.back();
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: 20, gap: 12 },
  sent: { color: colors.ink, lineHeight: 22 },
});
