import { createServiceClient } from "../lib/supabase.js";
import { env } from "../config.js";
import { toOwnerProfile, type OwnerProfileDto } from "../lib/mappers.js";

const MAX_AVATAR_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function googleProfilePicture(metadata: Record<string, unknown> | undefined): string | null {
  const raw = metadata?.avatar_url ?? metadata?.picture;
  if (typeof raw !== "string" || !raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.hostname !== "googleusercontent.com" && !url.hostname.endsWith(".googleusercontent.com")) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function ownMediaUrl(userId: string, url: string): boolean {
  const prefix = `${env.SUPABASE_URL.replace(/\/$/, "")}/storage/v1/object/public/media/${userId}/`;
  return url.startsWith(prefix) && !url.includes("..");
}

function extensionFor(contentType: string): string {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  if (contentType === "image/gif") return "gif";
  return "jpg";
}

export async function importGoogleAvatar(
  userId: string,
  metadata: Record<string, unknown> | undefined,
): Promise<OwnerProfileDto | null> {
  const db = createServiceClient();
  const { data: profile, error } = await db.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile) return null;
  if (profile.avatar_url) return toOwnerProfile(profile);

  const picture = googleProfilePicture(metadata);
  if (!picture) return toOwnerProfile(profile);

  const response = await fetch(picture, { redirect: "follow" });
  if (!response.ok) return toOwnerProfile(profile);
  const finalUrl = new URL(response.url || picture);
  if (
    finalUrl.protocol !== "https:" ||
    (finalUrl.hostname !== "googleusercontent.com" && !finalUrl.hostname.endsWith(".googleusercontent.com"))
  ) {
    return toOwnerProfile(profile);
  }

  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!IMAGE_TYPES.has(contentType)) return toOwnerProfile(profile);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_AVATAR_BYTES) return toOwnerProfile(profile);

  const path = `${userId}/profile/${crypto.randomUUID()}.${extensionFor(contentType)}`;
  const uploaded = await db.storage.from("media").upload(path, bytes, {
    contentType,
    cacheControl: "3600",
    upsert: false,
  });
  if (uploaded.error) return toOwnerProfile(profile);

  const { data } = db.storage.from("media").getPublicUrl(path);
  const { data: updated, error: updateError } = await db
    .from("profiles")
    .update({ avatar_url: data.publicUrl, updated_at: new Date().toISOString() })
    .eq("id", userId)
    .is("avatar_url", null)
    .select("*")
    .maybeSingle();
  if (updateError) throw new Error(updateError.message);
  return toOwnerProfile(updated ?? profile);
}
