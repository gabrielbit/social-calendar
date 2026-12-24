import { redirect } from "next/navigation";
import { AdminPanel, type AdminOverview } from "@/components/admin/AdminPanel";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Admin" };

export default async function AdminPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login?next=/admin");

  try {
    const overview = await apiFetch<AdminOverview>("/admin/overview");
    return (
      <Container className="py-10">
        <PageHeader
          title="Admin"
          description="Configurá los lugares que la app mantiene al día, los criterios de revisión y quién puede entrar acá."
        />
        <AdminPanel initial={overview} />
      </Container>
    );
  } catch {
    redirect("/");
  }
}
