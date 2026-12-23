# Agenda Comunidad — app móvil

Cliente React Native (Expo) para iOS y Android. Usa el mismo Supabase y la misma API Fastify que la web.

## Requisitos

- Node.js ≥ 22
- pnpm 9
- Expo Go, un development build, o un emulador

## Configuración

Copiá `.env.example` a `.env` y completá las claves públicas:

```bash
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_ANON_KEY=
EXPO_PUBLIC_API_URL=http://localhost:3001
EXPO_PUBLIC_APP_URL=http://localhost:3000
```

En el proyecto de Supabase, agregá estas URLs de redirección:

- `agendacomunidad://auth/callback`
- `agendacomunidad://`

El inicio de sesión con Google no conecta Calendar.

## Desarrollo

Desde la raíz del monorepo:

```bash
pnpm install
pnpm --filter @agenda/mobile start
```

Después abrí iOS (`i`) o Android (`a`). En un teléfono físico, `EXPO_PUBLIC_API_URL` y Supabase local tienen que apuntar a la IP de la máquina, no a `localhost`.

Sin backend, la app ofrece una vista de ejemplo para recorrer la navegación. Esos planes no son datos reales.

## Builds nativos

Este proyecto usa generación nativa continua: no se versionan las carpetas `ios/` ni `android/`.

```bash
pnpm --filter @agenda/mobile exec expo prebuild
pnpm --filter @agenda/mobile exec expo run:ios
pnpm --filter @agenda/mobile exec expo run:android
```

También se puede usar EAS Build.

## Qué cubre

- Descubrir planes sin cuenta
- Lo último, Calendario y Perfil
- Corazón, Voy, repost, compartir y sumar a un grupo
- Seguir perfiles, publicar y editar
- Invitaciones a grupos privados
- Acceso con Google, enlace por correo o contraseña
