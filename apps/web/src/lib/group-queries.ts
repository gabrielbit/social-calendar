import "server-only";
import { createClient } from "@/lib/supabase/server";
import { relationships } from "@/lib/profile-queries";
import { UUID } from "@/lib/auth-return";
import type { GroupPageData } from "@/lib/group";

export type { GroupMember, GroupPageData } from "@/lib/group";

export async function readGroupPage(groupId: string, userId: string): Promise<GroupPageData | null> {
  if (!UUID.test(groupId)) return null;
  const db = await createClient();
  const { data: group, error: groupError } = await db
    .from("plan_groups")
    .select("id, name, owner_id")
    .eq("id", groupId)
    .maybeSingle();
  if (groupError) throw groupError;
  if (!group) return null;

  const { data: roster, error: rosterError } = await db
    .from("group_roster")
    .select("user_id, is_me, display_name, slug")
    .eq("group_id", groupId)
    .order("joined_at");
  if (rosterError) throw rosterError;
  if (!roster?.some((member) => member.is_me)) return null;

  const ids = roster.map((member) => member.user_id);
  const [{ data: profiles, error: profileError }, followState] = await Promise.all([
    db.from("profiles_public").select("id, avatar_url, is_private").in("id", ids),
    relationships(userId, ids),
  ]);
  if (profileError) throw profileError;
  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));

  return {
    id: group.id,
    name: group.name,
    owner_id: group.owner_id,
    members: roster.map((member) => {
      const profile = profileById.get(member.user_id);
      return {
        user_id: member.user_id,
        display_name: member.display_name,
        slug: member.slug,
        avatar_url: profile?.avatar_url ?? null,
        is_private: Boolean(profile?.is_private),
        is_me: member.is_me,
        is_admin: member.user_id === group.owner_id,
        following: followState.following.has(member.user_id),
        pending: followState.pending.has(member.user_id),
      };
    }),
  };
}
