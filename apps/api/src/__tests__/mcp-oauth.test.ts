import { describe, expect, it } from "vitest";
import { isAllowedRedirectUri } from "../oauth/service.js";
import { parseScopes } from "../oauth/scopes.js";
import { requiredScopeForTool } from "../mcp/tools.js";
import { toOffsetDateTime } from "../mcp/dates.js";

describe("OAuth MCP", () => {
  it("solo admite HTTPS, localhost y callbacks de apps", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:3000/callback")).toBe(true);
    expect(isAllowedRedirectUri("cursor://oauth/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://example.com/callback")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
  });

  it("rechaza scopes desconocidos y no duplica", () => {
    expect(parseScopes("events:read events:read people:write")).toEqual(["events:read", "people:write"]);
    expect(() => parseScopes("events:read admin:all")).toThrow(/no soportados/);
  });

  it("cada tool exige su scope", () => {
    expect(requiredScopeForTool("list_events")).toBe("events:read");
    expect(requiredScopeForTool("create_event")).toBe("events:write");
    expect(requiredScopeForTool("prepare_event_image_upload")).toBe("events:write");
    expect(requiredScopeForTool("get_event_image_upload")).toBe("events:write");
    expect(requiredScopeForTool("upload_event_image")).toBe("events:write");
    expect(requiredScopeForTool("search_people")).toBe("people:read");
    expect(requiredScopeForTool("follow_person")).toBe("people:write");
  });

  it("acepta fechas locales de Buenos Aires", () => {
    expect(toOffsetDateTime("2026-12-20T21:00:00")).toBe("2026-12-20T21:00:00-03:00");
    expect(toOffsetDateTime("2026-12-20T21:00:00-03:00")).toBe("2026-12-21T00:00:00.000Z");
  });
});
