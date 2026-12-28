import { createServiceClient } from "../lib/supabase.js";
import { env } from "../config.js";
import { checkRateLimit } from "../services/moderation.js";
import { hashToken, opaqueToken } from "../oauth/tokens.js";
import { readEventImageBytes, uploadEventImage } from "./media.js";

const UPLOAD_TTL_MS = 15 * 60 * 1000;
const TOKEN_PATTERN = /^mcp_img_[a-f0-9]{64}$/;

export type ImageUploadStatus = "pending" | "uploaded" | "expired";

function httpError(message: string, statusCode: number) {
  return Object.assign(new Error(message), { statusCode });
}

function uploadPageUrl(token: string) {
  return `${env.APP_URL.replace(/\/$/, "")}/mcp/imagen/${token}`;
}

function isExpired(expiresAt: string) {
  return new Date(expiresAt).getTime() <= Date.now();
}

async function loadByToken(token: string) {
  if (!TOKEN_PATTERN.test(token)) throw httpError("Ese enlace de subida no es válido", 404);
  const db = createServiceClient();
  const { data, error } = await db
    .from("mcp_image_uploads")
    .select("id, user_id, status, cover_image_url, expires_at")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw httpError("Ese enlace de subida no es válido", 404);
  return data;
}

async function loadById(userId: string, uploadId: string) {
  const db = createServiceClient();
  const { data, error } = await db
    .from("mcp_image_uploads")
    .select("id, user_id, status, cover_image_url, expires_at")
    .eq("id", uploadId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("No encontré esa subida de imagen");
  return data;
}

export async function prepareEventImageUpload(userId: string) {
  await checkRateLimit(userId, "mcp_image_upload");
  const token = opaqueToken("mcp_img");
  const expiresAt = new Date(Date.now() + UPLOAD_TTL_MS).toISOString();
  const db = createServiceClient();
  const { data, error } = await db
    .from("mcp_image_uploads")
    .insert({
      user_id: userId,
      token_hash: hashToken(token),
      status: "pending",
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "No se pudo crear el enlace de subida");
  return {
    uploadId: String(data.id),
    uploadUrl: uploadPageUrl(token),
    expiresAt,
    message:
      "Pedile a la persona que abra uploadUrl y suba la imagen. Después consultá get_event_image_upload con uploadId. No pegues la imagen en base64.",
  };
}

export async function getEventImageUpload(userId: string, uploadId: string) {
  const row = await loadById(userId, uploadId);
  if (row.status === "uploaded" && row.cover_image_url) {
    return {
      uploadId: String(row.id),
      status: "uploaded" as const,
      coverImageUrl: String(row.cover_image_url),
    };
  }
  if (isExpired(String(row.expires_at))) {
    return {
      uploadId: String(row.id),
      status: "expired" as const,
      message: "El enlace venció. Creá otro con prepare_event_image_upload.",
    };
  }
  return {
    uploadId: String(row.id),
    status: "pending" as const,
    message: "La persona todavía no subió la imagen. Esperá a que abra el enlace y la cargue.",
  };
}

export async function coverImageUrlForUpload(userId: string, uploadId: string) {
  const result = await getEventImageUpload(userId, uploadId);
  if (result.status !== "uploaded" || !result.coverImageUrl) {
    throw new Error(result.message || "La imagen todavía no está lista");
  }
  return result.coverImageUrl;
}

export async function publicImageUploadStatus(token: string) {
  const row = await loadByToken(token);
  const status: ImageUploadStatus =
    row.status === "uploaded" ? "uploaded" : isExpired(String(row.expires_at)) ? "expired" : "pending";
  return {
    status,
    expiresAt: row.expires_at,
  };
}

export async function storeImageUpload(token: string, body: Buffer) {
  const row = await loadByToken(token);
  if (row.status === "uploaded") throw httpError("Esa imagen ya se subió", 409);
  if (isExpired(String(row.expires_at))) throw httpError("El enlace de subida venció", 410);
  const image = readEventImageBytes(body);
  const coverImageUrl = await uploadEventImage(String(row.user_id), image.buffer, image.mime);
  const db = createServiceClient();
  const { data, error } = await db
    .from("mcp_image_uploads")
    .update({
      status: "uploaded",
      cover_image_url: coverImageUrl,
      uploaded_at: new Date().toISOString(),
    })
    .eq("id", row.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw httpError("Esa imagen ya se subió", 409);
  return { status: "uploaded" as const };
}
