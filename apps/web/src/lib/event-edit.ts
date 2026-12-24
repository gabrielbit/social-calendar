import { PLATFORM_PUBLISHER_SLUG } from "@agenda/domain";

export function isCatalogPublisher(author: { slug?: string | null } | null | undefined): boolean {
  return author?.slug === PLATFORM_PUBLISHER_SLUG;
}

/** El autor edita lo suyo. Un admin edita los planes publicados como Agenda Social. */
export function canEditOwnedOrCatalog(opts: {
  userId: string | null | undefined;
  authorId: string;
  authorSlug?: string | null;
  admin: boolean;
}): boolean {
  if (!opts.userId) return false;
  if (opts.userId === opts.authorId) return true;
  return opts.admin && opts.authorSlug === PLATFORM_PUBLISHER_SLUG;
}
