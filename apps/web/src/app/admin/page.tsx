import { redirect } from "next/navigation";
import { AdminLoader } from "@/components/admin/AdminLoader";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Admin" };

export default async function AdminPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login?next=/admin");

  return (
    <Container className="py-10">
      <PageHeader
        title="Admin"
        description="Configurá los lugares que la app mantiene al día, los criterios de revisión y quién puede entrar acá."
      />
      <AdminLoader />
    </Container>
  );
}
