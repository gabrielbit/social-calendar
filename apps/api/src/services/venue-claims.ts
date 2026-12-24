import { VenueClaimSchema, type VenueClaimInput } from "@agenda/domain";
import { isVenueOwner, isVenueVerified, type VenueRow } from "../lib/mappers.js";
import { missingVenueSchema } from "../lib/schema-compat.js";
import { createServiceClient } from "../lib/supabase.js";
import { requirePlace } from "./venues.js";

export type VenueClaimStatus = "pending" | "approved" | "rejected" | "cancelled";

export type VenueClaimDto = {
  id: string;
  status: VenueClaimStatus;
  role: string;
  contact: string;
  message: string | null;
  resolutionNote: string | null;
  createdAt: string;
};

export type PendingClaimDto = VenueClaimDto & {
  venue: { id: string; name: string; slug: string | null; address: string | null };
  claimant: { id: string; name: string; slug: string };
};

const CLAIM_COLUMNS = "id, status, role, contact, message, resolution_note, created_at";

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

function throwClaimError(error: { code?: string; message: string } | null): void {
  if (!error) return;
  if (missingVenueSchema(error)) {
    throw httpError(503, "Falta aplicar en la base la migración de reclamos de lugares.");
  }
  throw new Error(error.message);
}

function toClaimDto(row: Record<string, unknown>): VenueClaimDto {
  return {
    id: String(row.id),
    status: row.status as VenueClaimStatus,
    role: String(row.role),
    contact: String(row.contact),
    message: (row.message as string | null) ?? null,
    resolutionNote: (row.resolution_note as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

/** El dueño sin verificar también puede pedirlo: así consigue la marca de verificado. */
export function claimBlocker(row: VenueRow, userId: string): string | null {
  if (!isVenueVerified(row)) return null;
  return isVenueOwner(row, userId)
    ? "Este lugar ya está verificado a tu nombre"
    : "Este lugar ya tiene un dueño verificado";
}

export async function createVenueClaim(
  userId: string,
  venueRef: string,
  input: VenueClaimInput,
): Promise<VenueClaimDto> {
  const parsed = VenueClaimSchema.parse(input);
  const venue = await requirePlace(venueRef);
  const blocker = claimBlocker(venue, userId);
  if (blocker) throw httpError(409, blocker);

  const { data, error } = await createServiceClient()
    .from("venue_claims")
    .insert({
      venue_id: venue.id,
      claimant_id: userId,
      role: parsed.role,
      contact: parsed.contact,
      message: parsed.message || null,
    })
    .select(CLAIM_COLUMNS)
    .single();
  if (error?.code === "23505") throw httpError(409, "Ya tenés un pedido en revisión para este lugar");
  throwClaimError(error);
  return toClaimDto(data as Record<string, unknown>);
}

export async function myVenueClaim(userId: string, venueRef: string): Promise<VenueClaimDto | null> {
  const venue = await requirePlace(venueRef);
  const { data, error } = await createServiceClient()
    .from("venue_claims")
    .select(CLAIM_COLUMNS)
    .eq("venue_id", venue.id)
    .eq("claimant_id", userId)
    .neq("status", "cancelled")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error && missingVenueSchema(error)) return null;
  throwClaimError(error);
  return data ? toClaimDto(data as Record<string, unknown>) : null;
}

export async function cancelVenueClaim(userId: string, venueRef: string): Promise<void> {
  const venue = await requirePlace(venueRef);
  const { error } = await createServiceClient()
    .from("venue_claims")
    .update({ status: "cancelled", resolved_at: new Date().toISOString() })
    .eq("venue_id", venue.id)
    .eq("claimant_id", userId)
    .eq("status", "pending");
  throwClaimError(error);
}

export async function listPendingClaims(): Promise<PendingClaimDto[]> {
  const { data, error } = await createServiceClient()
    .from("venue_claims")
    .select(
      `${CLAIM_COLUMNS}, venue:venues!inner(id, name, slug, address), claimant:profiles!venue_claims_claimant_id_fkey!inner(id, display_name, slug)`,
    )
    .eq("status", "pending")
    .order("created_at")
    .limit(100);
  // El resto del admin tiene que abrir aunque falte esta migración.
  if (error && missingVenueSchema(error)) return [];
  throwClaimError(error);
  return ((data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => {
    const venue = row.venue as PendingClaimDto["venue"];
    const claimant = row.claimant as { id: string; display_name: string; slug: string };
    return {
      ...toClaimDto(row),
      venue,
      claimant: { id: claimant.id, name: claimant.display_name, slug: claimant.slug },
    };
  });
}

export async function resolveVenueClaim(
  claimId: string,
  adminId: string,
  approve: boolean,
  note?: string | null,
): Promise<void> {
  const { error } = await createServiceClient().rpc("resolve_venue_claim", {
    p_claim_id: claimId,
    p_admin_id: adminId,
    p_approve: approve,
    p_note: note || null,
  });
  if (error?.code === "P0002") throw httpError(404, error.message);
  if (error?.code === "55000") throw httpError(409, error.message);
  throwClaimError(error);
}
