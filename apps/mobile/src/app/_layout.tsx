import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { colors } from "@/lib/theme";
import { PlansProvider } from "@/state/plans";
import { SessionProvider, useSession } from "@/state/session";

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.canvas,
    card: colors.surface,
    text: colors.ink,
    border: colors.border,
    primary: colors.accent,
  },
};

function RootStack() {
  const { ready } = useSession();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.canvas },
        headerTintColor: colors.ink,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="explorar" options={{ title: "Buscar" }} />
      <Stack.Screen name="publicar" options={{ title: "Publicar" }} />
      <Stack.Screen name="login" options={{ title: "Entrar" }} />
      <Stack.Screen name="onboarding" options={{ title: "Tu cuenta" }} />
      <Stack.Screen name="ajustes" options={{ title: "Ajustes" }} />
      <Stack.Screen name="e/[id]" options={{ title: "Plan" }} />
      <Stack.Screen name="a/[slug]" options={{ title: "Perfil" }} />
      <Stack.Screen name="grupos/[id]" options={{ title: "Grupo" }} />
      <Stack.Screen name="invitacion/[token]" options={{ title: "Invitación" }} />
      <Stack.Screen name="grupo-plan" options={{ title: "Sumar a grupo" }} />
      <Stack.Screen name="editar/[eventId]" options={{ title: "Editar plan" }} />
      <Stack.Screen name="auth/callback" options={{ title: "Entrando" }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider value={theme}>
      <SessionProvider>
        <PlansProvider>
          <StatusBar style="light" />
          <RootStack />
        </PlansProvider>
      </SessionProvider>
    </ThemeProvider>
  );
}
