import { canEditOwnedOrCatalog } from "@/lib/event-edit";
import { readIsAdmin } from "@/lib/venue-queries";

export async function canEditEvent(
  userId: string | null | undefined,
  event: { author_id: string; author?: { id?: string; slug?: string | null } | null },
): Promise<boolean> {
  if (!userId) return false;
  if (userId === event.author_id || userId === event.author?.id) return true;
  if (
    !canEditOwnedOrCatalog({
      userId,
      authorId: event.author_id,
      authorSlug: event.author?.slug,
      admin: true,
    })
  ) {
    return false;
  }
  return readIsAdmin(userId);
}
