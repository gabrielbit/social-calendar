import { normalizeInstagramHandle } from "./contact.js";
import { slugify } from "./recurrence.js";

const AUTO_PROFILE_SLUG_RE = /^persona-[0-9a-f]{12}$/;

export function isAutoProfileSlug(slug: string | null | undefined): boolean {
  return Boolean(slug && AUTO_PROFILE_SLUG_RE.test(slug));
}

export function profileSlugFromHandle(value: string | null | undefined): string | null {
  if (!value) return null;
  const handle = normalizeInstagramHandle(value) ?? value.replace(/^@+/, "").trim();
  const slug = slugify(handle).slice(0, 64).replace(/-+$/g, "");
  return slug.length >= 2 ? slug : null;
}

export function suggestedProfileSlug(options: {
  instagram?: string | null;
  displayName?: string | null;
  currentSlug?: string | null;
}): string {
  if (options.currentSlug && !isAutoProfileSlug(options.currentSlug)) return options.currentSlug;
  return (
    profileSlugFromHandle(options.instagram) ??
    profileSlugFromHandle(options.displayName) ??
    ""
  );
}
