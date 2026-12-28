import type { Metadata } from "next";
import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { Container } from "@/components/layout/Container";
import { AcceptGroupInvitation } from "@/components/social/Groups";
import { UUID } from "@/lib/auth-return";
import { createClient } from "@/lib/supabase/server";
import { currentUser } from "@/lib/supabase/user";

export const metadata: Metadata = {
  title: "Invitación a un grupo privado",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ token: string }> };

export default async function InvitationPage({ params }: Props) {
  const { token } = await params;
  const client = await createClient();
  const { data: invitation, error } = UUID.test(token)
    ? await client.rpc("preview_group_invitation", { p_token: token })
      .maybeSingle<{ name: string | null }>()
    : { data: null, error: null };
  const user = await currentUser();
  const { data: profile } = invitation && user
    ? await client.from("profiles").select("display_name,slug").eq("id", user.id).maybeSingle()
    : { data: null };
  const next = `/invitacion/${token}`;

  return (
    <Container className="max-w-lg py-10 sm:py-16">
      <div className="card space-y-5 p-6">
        <LockKeyhole className="size-6 text-accent" aria-hidden />
        <h1 className="break-words text-2xl font-semibold">
          {invitation?.name ? `Te invitaron a ${invitation.name}` : "Invitación a un grupo privado"}
        </h1>
        {error ? (
          <p role="alert">No se pudo verificar la invitación. Volvé a abrir el enlace en unos minutos.</p>
        ) : !invitation ? (
          <p>El enlace venció, se revocó o no es válido. Pedile uno nuevo a quien te invitó.</p>
        ) : (
          <>
            <p>Es una agenda colaborativa privada. Solo sus integrantes ven quién participa y qué planes suma cada persona.</p>
            <p className="text-sm text-ink-muted">
              Unirte no implica seguir a nadie ni guardar estos planes. Tu agenda personal, tus corazones y «Voy» siguen siendo privados.
            </p>
            {!user ? (
              <Link className="btn-primary" href={`/auth/login?next=${next}`}>
                Entrar para revisar la invitación
              </Link>
            ) : profile ? (
              <>
                <p>Vas a participar como {profile.display_name} (@{profile.slug}).</p>
                <AcceptGroupInvitation token={token} />
              </>
            ) : (
              <Link className="btn-primary" href={`/onboarding?next=${next}`}>
                Completar mi perfil para participar
              </Link>
            )}
          </>
        )}
        <Link className="block text-sm text-ink-muted hover:text-ink" href="/">Volver a lo último</Link>
      </div>
    </Container>
  );
}
