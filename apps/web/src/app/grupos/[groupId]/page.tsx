import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { GroupMembers } from "@/components/social/GroupMembers";
import { Container } from "@/components/layout/Container";
import { PageHeader } from "@/components/layout/PageHeader";
import { readGroupPage } from "@/lib/group-queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Integrantes del grupo",
  robots: { index: false, follow: false },
};

type Props = { params: Promise<{ groupId: string }> };

export default async function GroupMembersPage({ params }: Props) {
  const { groupId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/auth/login?next=/grupos/${groupId}`);

  const group = await readGroupPage(groupId, user.id);
  if (!group) notFound();

  return (
    <Container className="py-10 sm:py-14">
      <div className="mx-auto max-w-2xl">
        <p className="mb-4 text-sm">
          <Link href="/mi-agenda" className="text-accent hover:underline">
            ← Volver al calendario
          </Link>
        </p>
        <PageHeader
          title={group.name}
          description="Estas personas forman parte del grupo. Seguirlas es aparte: no cambia la membresía ni lo que cada uno suma."
        />
        <div className="mb-6 flex flex-wrap gap-2">
          <Link href={`/mi-agenda?vista=lista&grupo=${group.id}`} className="btn-secondary">
            Ver planes del grupo
          </Link>
        </div>
        <section aria-labelledby="integrantes">
          <h2 id="integrantes" className="mb-2 text-lg font-medium">
            Integrantes ({group.members.length})
          </h2>
          <GroupMembers members={group.members} />
        </section>
      </div>
    </Container>
  );
}
