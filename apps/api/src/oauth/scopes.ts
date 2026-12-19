export const MCP_SCOPES = [
  "events:read",
  "events:write",
  "people:read",
  "people:write",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export const MCP_DEFAULT_SCOPES: McpScope[] = [...MCP_SCOPES];

export const MCP_SCOPE_LABELS: Record<McpScope, string> = {
  "events:read": "Leer tus planes y los de tu red",
  "events:write": "Crear y editar planes, y subir imágenes",
  "people:read": "Buscar personas y ver a quién seguís",
  "people:write": "Seguir o dejar de seguir perfiles",
};

export function parseScopes(value: unknown): McpScope[] {
  const requested = String(value || "")
    .split(/\s+/)
    .filter(Boolean);
  const scopes = requested.length ? requested : MCP_DEFAULT_SCOPES;
  const invalid = scopes.filter((scope) => !MCP_SCOPES.includes(scope as McpScope));
  if (invalid.length) throw new Error(`Scopes no soportados: ${invalid.join(", ")}`);
  return [...new Set(scopes)] as McpScope[];
}
