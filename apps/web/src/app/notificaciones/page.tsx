import { redirect } from "next/navigation";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { Changes } from "@/components/social/Updates";
import { MarkNotificationsSeen } from "@/components/social/MarkNotificationsSeen";
import { getChanges } from "@/lib/social-queries";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Notificaciones" };

export default async function NotificationsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login?next=/notificaciones");

  const changes = await getChanges();

  return (
    <Container className="py-10">
      <PageHeader
        title="Notificaciones"
        description="Los planes que guardaste o a los que vas, cuando cambian de fecha, lugar o se cancelan."
      />
      <MarkNotificationsSeen userId={user.id} changes={changes} />
      {changes.length ? (
        <Changes changes={changes} />
      ) : (
        <p className="text-sm text-ink-muted">No hay cambios para revisar.</p>
      )}
    </Container>
  );
}
