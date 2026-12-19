import { createHash } from "node:crypto";
import { createServiceClient } from "../lib/supabase.js";
import { hashToken, opaqueToken } from "./tokens.js";
import { mcpResourceUrl } from "./urls.js";
import type { FastifyRequest } from "fastify";
import type { McpScope } from "./scopes.js";

const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const AUTH_REQUEST_TTL_MS = 10 * 60 * 1000;
const AUTH_CODE_TTL_MS = 5 * 60 * 1000;

export type McpIdentity = {
  tokenId: string;
  grantId: string;
  clientId: string;
  userId: string;
  scopes: string[];
  resource: string | null;
};

function pkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

export function isAllowedRedirectUri(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname)) {
      return true;
    }
    return url.protocol === "cursor:" || url.protocol === "claude:" || url.protocol === "vscode:";
  } catch {
    return false;
  }
}

function resourceMatches(resource: string | null | undefined, request?: FastifyRequest) {
  if (!resource) return true;
  const normalized = resource.replace(/\/$/, "");
  return normalized === mcpResourceUrl(request) || normalized === mcpResourceUrl();
}

export async function registerPublicClient(input: {
  clientName: string;
  redirectUris: string[];
}) {
  if (!input.redirectUris.length || input.redirectUris.some((uri) => !isAllowedRedirectUri(uri))) {
    throw new Error("redirect_uris contiene una URL no permitida");
  }
  const clientId = opaqueToken("mcp_client");
  const db = createServiceClient();
  const { data, error } = await db
    .from("mcp_oauth_clients")
    .insert({
      client_id: clientId,
      client_name: input.clientName.slice(0, 160),
      redirect_uris: [...new Set(input.redirectUris)],
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message ?? "No se pudo registrar el cliente");
  return {
    clientId: String(data.client_id),
    clientName: String(data.client_name),
    redirectUris: asStringArray(data.redirect_uris),
    grantTypes: asStringArray(data.grant_types),
    responseTypes: asStringArray(data.response_types),
    tokenEndpointAuthMethod: String(data.token_endpoint_auth_method),
  };
}

export async function createAuthorizationRequest(input: {
  clientId: string;
  redirectUri: string;
  state?: string;
  scopes: McpScope[];
  codeChallenge: string;
  resource?: string;
  request?: FastifyRequest;
}) {
  const db = createServiceClient();
  const { data: client } = await db
    .from("mcp_oauth_clients")
    .select("client_id, redirect_uris")
    .eq("client_id", input.clientId)
    .maybeSingle();
  if (!client || !asStringArray(client.redirect_uris).includes(input.redirectUri)) {
    throw new Error("Cliente o redirect_uri inválido");
  }
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(input.codeChallenge)) {
    throw new Error("code_challenge S256 inválido");
  }
  if (!resourceMatches(input.resource, input.request)) {
    throw new Error("resource no soportado");
  }
  const requestToken = opaqueToken("mcp_request");
  const { error } = await db.from("mcp_authorization_requests").insert({
    request_hash: hashToken(requestToken),
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    state: input.state ?? null,
    scopes: input.scopes,
    code_challenge: input.codeChallenge,
    resource: input.resource ?? null,
    expires_at: new Date(Date.now() + AUTH_REQUEST_TTL_MS).toISOString(),
  });
  if (error) throw new Error(error.message);
  return requestToken;
}

export async function getAuthorizationRequest(requestToken: string) {
  const db = createServiceClient();
  const { data: request, error } = await db
    .from("mcp_authorization_requests")
    .select("*, mcp_oauth_clients(client_name)")
    .eq("request_hash", hashToken(requestToken))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!request || request.used_at || new Date(String(request.expires_at)) <= new Date()) return null;
  const client = request.mcp_oauth_clients as { client_name?: string } | { client_name?: string }[] | null;
  const clientName = Array.isArray(client) ? client[0]?.client_name : client?.client_name;
  return {
    clientName: clientName || "Cliente MCP",
    scopes: asStringArray(request.scopes),
  };
}

export async function approveAuthorizationRequest(requestToken: string, userId: string) {
  const db = createServiceClient();
  const requestHash = hashToken(requestToken);
  const { data: request, error } = await db
    .from("mcp_authorization_requests")
    .select("*")
    .eq("request_hash", requestHash)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!request || request.used_at || new Date(String(request.expires_at)) <= new Date()) {
    throw new Error("El pedido de autorización venció o ya fue usado");
  }

  const { data: claimed, error: claimError } = await db
    .from("mcp_authorization_requests")
    .update({ used_at: new Date().toISOString(), user_id: userId })
    .eq("id", request.id)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id")
    .maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) throw new Error("El pedido de autorización ya fue usado");

  const code = opaqueToken("mcp_code");
  const { error: codeError } = await db.from("mcp_authorization_codes").insert({
    code_hash: hashToken(code),
    client_id: request.client_id,
    user_id: userId,
    redirect_uri: request.redirect_uri,
    scopes: request.scopes,
    code_challenge: request.code_challenge,
    resource: request.resource,
    expires_at: new Date(Date.now() + AUTH_CODE_TTL_MS).toISOString(),
  });
  if (codeError) throw new Error(codeError.message);

  const redirect = new URL(String(request.redirect_uri));
  redirect.searchParams.set("code", code);
  if (request.state) redirect.searchParams.set("state", String(request.state));
  return redirect.toString();
}

export async function rejectAuthorizationRequest(requestToken: string, userId: string) {
  const db = createServiceClient();
  const { data: request, error } = await db
    .from("mcp_authorization_requests")
    .select("*")
    .eq("request_hash", hashToken(requestToken))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!request || request.used_at || new Date(String(request.expires_at)) <= new Date()) {
    throw new Error("El pedido de autorización venció o ya fue usado");
  }
  await db
    .from("mcp_authorization_requests")
    .update({ used_at: new Date().toISOString(), user_id: userId })
    .eq("id", request.id);
  const redirect = new URL(String(request.redirect_uri));
  redirect.searchParams.set("error", "access_denied");
  if (request.state) redirect.searchParams.set("state", String(request.state));
  return redirect.toString();
}

async function issueTokens(grantId: string, resource: string | null) {
  const accessToken = opaqueToken("mcp_access");
  const refreshToken = opaqueToken("mcp_refresh");
  const accessExpiresAt = new Date(Date.now() + ACCESS_TTL_MS);
  const refreshExpiresAt = new Date(Date.now() + REFRESH_TTL_MS);
  const db = createServiceClient();
  const { error } = await db.from("mcp_oauth_tokens").insert({
    grant_id: grantId,
    access_token_hash: hashToken(accessToken),
    refresh_token_hash: hashToken(refreshToken),
    access_expires_at: accessExpiresAt.toISOString(),
    refresh_expires_at: refreshExpiresAt.toISOString(),
    resource,
  });
  if (error) throw new Error(error.message);
  return {
    access_token: accessToken,
    token_type: "Bearer" as const,
    expires_in: Math.floor(ACCESS_TTL_MS / 1000),
    refresh_token: refreshToken,
  };
}

export async function exchangeAuthorizationCode(input: {
  clientId: string;
  code: string;
  verifier: string;
  redirectUri: string;
  resource?: string;
}) {
  const db = createServiceClient();
  const { data: authCode, error } = await db
    .from("mcp_authorization_codes")
    .select("*")
    .eq("code_hash", hashToken(input.code))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (
    !authCode ||
    authCode.used_at ||
    new Date(String(authCode.expires_at)) <= new Date() ||
    authCode.client_id !== input.clientId ||
    authCode.redirect_uri !== input.redirectUri ||
    pkceChallenge(input.verifier) !== authCode.code_challenge ||
    (authCode.resource && input.resource !== authCode.resource)
  ) {
    throw new Error("Authorization code inválido");
  }

  const { data: claimed, error: claimError } = await db
    .from("mcp_authorization_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("id", authCode.id)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id")
    .maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) throw new Error("Authorization code ya utilizado");

  const { data: existing } = await db
    .from("mcp_oauth_grants")
    .select("id")
    .eq("client_id", authCode.client_id)
    .eq("user_id", authCode.user_id)
    .maybeSingle();

  let grantId = existing?.id as string | undefined;
  if (grantId) {
    const { error: updateError } = await db
      .from("mcp_oauth_grants")
      .update({
        scopes: authCode.scopes,
        revoked_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", grantId);
    if (updateError) throw new Error(updateError.message);
  } else {
    const { data: created, error: insertError } = await db
      .from("mcp_oauth_grants")
      .insert({
        client_id: authCode.client_id,
        user_id: authCode.user_id,
        scopes: authCode.scopes,
      })
      .select("id")
      .single();
    if (insertError || !created) throw new Error(insertError?.message ?? "No se pudo crear el grant");
    grantId = String(created.id);
  }

  return {
    ...(await issueTokens(grantId, authCode.resource ? String(authCode.resource) : null)),
    scope: asStringArray(authCode.scopes).join(" "),
  };
}

export async function exchangeRefreshToken(input: {
  clientId: string;
  refreshToken: string;
  scopes?: McpScope[];
  resource?: string;
}) {
  const db = createServiceClient();
  const { data: token, error } = await db
    .from("mcp_oauth_tokens")
    .select("*, mcp_oauth_grants(*)")
    .eq("refresh_token_hash", hashToken(input.refreshToken))
    .maybeSingle();
  if (error) throw new Error(error.message);
  const grant = token?.mcp_oauth_grants as
    | { id: string; client_id: string; scopes: string[]; revoked_at: string | null }
    | { id: string; client_id: string; scopes: string[]; revoked_at: string | null }[]
    | null;
  const grantRow = Array.isArray(grant) ? grant[0] : grant;
  if (
    !token ||
    !grantRow ||
    token.revoked_at ||
    grantRow.revoked_at ||
    !token.refresh_expires_at ||
    new Date(String(token.refresh_expires_at)) <= new Date() ||
    grantRow.client_id !== input.clientId ||
    (token.resource && input.resource !== token.resource)
  ) {
    throw new Error("Refresh token inválido");
  }
  const currentScopes = asStringArray(grantRow.scopes) as McpScope[];
  const scopes = input.scopes?.length ? input.scopes : currentScopes;
  if (scopes.some((scope) => !currentScopes.includes(scope))) {
    throw new Error("No se pueden ampliar scopes al refrescar");
  }

  const { data: rotated, error: rotateError } = await db
    .from("mcp_oauth_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", token.id)
    .is("revoked_at", null)
    .gt("refresh_expires_at", new Date().toISOString())
    .select("id")
    .maybeSingle();
  if (rotateError) throw new Error(rotateError.message);
  if (!rotated) throw new Error("Refresh token ya utilizado");

  await db
    .from("mcp_oauth_grants")
    .update({ scopes, updated_at: new Date().toISOString() })
    .eq("id", grantRow.id);

  return {
    ...(await issueTokens(String(grantRow.id), token.resource ? String(token.resource) : null)),
    scope: scopes.join(" "),
  };
}

export async function verifyMcpAccessToken(rawToken: string): Promise<McpIdentity | null> {
  const db = createServiceClient();
  const { data: token } = await db
    .from("mcp_oauth_tokens")
    .select("*, mcp_oauth_grants(*)")
    .eq("access_token_hash", hashToken(rawToken))
    .maybeSingle();
  const grant = token?.mcp_oauth_grants as
    | { id: string; client_id: string; user_id: string; scopes: string[]; revoked_at: string | null }
    | { id: string; client_id: string; user_id: string; scopes: string[]; revoked_at: string | null }[]
    | null;
  const grantRow = Array.isArray(grant) ? grant[0] : grant;
  if (
    !token ||
    !grantRow ||
    token.revoked_at ||
    new Date(String(token.access_expires_at)) <= new Date() ||
    grantRow.revoked_at
  ) {
    return null;
  }
  return {
    tokenId: String(token.id),
    grantId: String(grantRow.id),
    clientId: String(grantRow.client_id),
    userId: String(grantRow.user_id),
    scopes: asStringArray(grantRow.scopes),
    resource: token.resource ? String(token.resource) : null,
  };
}

export async function revokeMcpToken(rawToken: string, clientId?: string) {
  const db = createServiceClient();
  const hash = hashToken(rawToken);
  const { data: token } = await db
    .from("mcp_oauth_tokens")
    .select("id, mcp_oauth_grants(client_id)")
    .or(`access_token_hash.eq.${hash},refresh_token_hash.eq.${hash}`)
    .maybeSingle();
  const grant = token?.mcp_oauth_grants as { client_id?: string } | { client_id?: string }[] | null;
  const grantClient = Array.isArray(grant) ? grant[0]?.client_id : grant?.client_id;
  if (!token || (clientId && grantClient !== clientId)) return;
  await db.from("mcp_oauth_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", token.id);
}

export async function listMcpConnections(userId: string) {
  const db = createServiceClient();
  const { data, error } = await db
    .from("mcp_oauth_grants")
    .select("id, scopes, updated_at, mcp_oauth_clients(client_name)")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((grant) => {
    const client = grant.mcp_oauth_clients as { client_name?: string } | { client_name?: string }[] | null;
    const clientName = Array.isArray(client) ? client[0]?.client_name : client?.client_name;
    return {
      id: String(grant.id),
      clientName: clientName || "Cliente MCP",
      scopes: asStringArray(grant.scopes),
      updatedAt: String(grant.updated_at),
    };
  });
}

export async function revokeMcpGrant(grantId: string, userId: string) {
  const db = createServiceClient();
  const now = new Date().toISOString();
  const { error } = await db
    .from("mcp_oauth_grants")
    .update({ revoked_at: now, updated_at: now })
    .eq("id", grantId)
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  await db.from("mcp_oauth_tokens").update({ revoked_at: now }).eq("grant_id", grantId).is("revoked_at", null);
}
