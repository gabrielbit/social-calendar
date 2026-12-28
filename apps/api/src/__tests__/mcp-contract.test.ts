import { describe, expect, it } from "vitest";
import { MCP_TOOLS } from "../mcp/tools.js";

const EVENT_FIELDS =
  "startsAt endsAt allDay timezone locationLabel locationMode onlineUrl description visibility rrule coverImageUrl imageUrl imageBase64 imageMimeType isFree priceLabel siteUrl ticketsUrl image uploadId";

/** Hay clientes conectados con estos nombres: sumar está bien, sacar o renombrar los rompe. */
const CONTRACT: Record<string, { params: string; required: string }> = {
  get_my_profile: { params: "", required: "" },
  list_events: { params: "query from to mine limit", required: "" },
  get_event: { params: "eventId occurrenceId", required: "" },
  upload_event_image: { params: "image imageUrl uploadId imageBase64 imageMimeType", required: "" },
  prepare_event_image_upload: { params: "", required: "" },
  get_event_image_upload: { params: "uploadId", required: "uploadId" },
  create_event: { params: `title ${EVENT_FIELDS} independent`, required: "title startsAt" },
  update_event: { params: `eventId title ${EVENT_FIELDS} editorialStatus`, required: "eventId" },
  search_people: { params: "query", required: "query" },
  list_following: { params: "", required: "" },
  follow_person: { params: "profileId slug", required: "" },
  unfollow_person: { params: "profileId slug", required: "" },
};

const words = (value: string) => value.split(" ").filter(Boolean);

describe("contrato del MCP", () => {
  it.each(Object.entries(CONTRACT))("conserva %s", (name, { params, required }) => {
    const tool = MCP_TOOLS.find((item) => item.name === name);
    expect(tool).toBeDefined();
    const schema = tool?.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
    expect(Object.keys(schema.properties ?? {})).toEqual(expect.arrayContaining(words(params)));
    expect([...(schema.required ?? [])].sort()).toEqual(words(required).sort());
  });
});
