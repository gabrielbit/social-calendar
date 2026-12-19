import { redirect } from "next/navigation";
import { AgentGuide } from "@/components/mcp/AgentGuide";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Llevá la agenda a tu agente",
};

export default async function AgentsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login?next=/agentes");

  return (
    <Container className="py-10 sm:py-14">
      <div className="mx-auto max-w-2xl">
        <PageHeader
          title="Llevá la agenda a tu agente"
          description="Conectá Claude, ChatGPT u otro cliente para leer, crear y editar planes desde el chat."
        />
        <AgentGuide />
      </div>
    </Container>
  );
}
