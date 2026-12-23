import { beforeEach, describe, expect, it, vi } from "vitest";

type QueryResult = { data: unknown; error: { code?: string; message: string } | null };

const missingKind = {
  data: null,
  error: { code: "42703", message: "column venues.kind does not exist" },
};

const calls: Array<{ table: string; op: string; payload?: unknown; filters: Array<[string, unknown]> }> = [];
let queue: QueryResult[] = [];

function nextResult(): QueryResult {
  const result = queue.shift();
  if (!result) throw new Error("unexpected supabase query");
  return result;
}

function builder(table: string) {
  const filters: Array<[string, unknown]> = [];
  let op = "select";
  let payload: unknown;
  const query = {
    select() {
      return query;
    },
    insert(value: unknown) {
      op = "insert";
      payload = value;
      return query;
    },
    eq(column: string, value: unknown) {
      filters.push([column, value]);
      return query;
    },
    ilike() {
      return query;
    },
    order() {
      return query;
    },
    limit() {
      return query;
    },
    maybeSingle: async () => {
      calls.push({ table, op, payload, filters: [...filters] });
      return nextResult();
    },
    single: async () => {
      calls.push({ table, op, payload, filters: [...filters] });
      return nextResult();
    },
    then(resolve: (value: QueryResult) => unknown, reject?: (reason: unknown) => unknown) {
      calls.push({ table, op, payload, filters: [...filters] });
      return Promise.resolve(nextResult()).then(resolve, reject);
    },
  };
  return query;
}

vi.mock("../lib/supabase.js", () => ({
  createServiceClient: () => ({
    from: (table: string) => builder(table),
  }),
  createUserClient: () => ({
    from: (table: string) => builder(table),
  }),
}));

const { createVenue, findOrCreateAddressVenue, searchVenues } = await import("../services/venues.js");

const userId = "a0100000-0000-4000-8000-000000000001";

beforeEach(() => {
  calls.length = 0;
  queue = [];
});

describe("lugares sin la migración de kind", () => {
  it("reusa una dirección existente sin filtrar por kind", async () => {
    queue = [
      missingKind,
      { data: { id: "venue-legacy" }, error: null },
    ];

    await expect(findOrCreateAddressVenue(userId, "CC Mares, Palermo")).resolves.toBe("venue-legacy");
    expect(calls[0]?.filters.some(([column]) => column === "kind")).toBe(true);
    expect(calls[1]?.filters).toEqual([
      ["created_by", userId],
      ["address", "CC Mares, Palermo"],
    ]);
  });

  it("crea la dirección con las columnas históricas si kind no existe", async () => {
    queue = [
      missingKind,
      { data: null, error: null },
      { data: { id: "venue-new" }, error: null },
    ];

    await expect(findOrCreateAddressVenue(userId, "CC Mares")).resolves.toBe("venue-new");
    expect(calls[2]?.op).toBe("insert");
    expect(calls[2]?.payload).toEqual({
      name: "CC Mares",
      address: "CC Mares",
      created_by: userId,
    });
  });

  it("busca las direcciones propias cuando no hay lugares públicos", async () => {
    queue = [
      missingKind,
      {
        data: [
          {
            id: "venue-1",
            name: "CC Mares",
            address: "CC Mares",
            city: null,
            zone: null,
            country: "AR",
            created_by: userId,
            owner_id: null,
            kind: null,
            slug: null,
            avatar_url: null,
            cover_url: null,
            bio: null,
            website_url: null,
            google_place_id: null,
          },
        ],
        error: null,
      },
      { data: [], error: null },
    ];

    const venues = await searchVenues(userId, { q: "CC" });
    expect(venues).toHaveLength(1);
    expect(venues[0]).toMatchObject({ id: "venue-1", kind: "address", name: "CC Mares" });
    expect(calls.slice(1).every((call) => call.filters.every(([column]) => column !== "kind"))).toBe(true);
  });

  it("sigue escribiendo kind y owner_id cuando la migración ya está aplicada", async () => {
    queue = [
      { data: null, error: null },
      { data: { id: "venue-modern" }, error: null },
    ];

    await expect(findOrCreateAddressVenue(userId, "Bebop Club")).resolves.toBe("venue-modern");
    expect(calls[1]?.payload).toEqual({
      name: "Bebop Club",
      address: "Bebop Club",
      kind: "address",
      created_by: userId,
      owner_id: userId,
    });
  });

  it("guarda un alta de lugar como dirección histórica si falta el esquema nuevo", async () => {
    queue = [
      missingKind,
      {
        data: {
          id: "venue-created",
          name: "CC Mares",
          address: "Costa Rica 5000",
          city: null,
          zone: null,
          country: "AR",
          created_by: userId,
        },
        error: null,
      },
    ];

    const result = await createVenue(userId, {
      name: "CC Mares",
      address: "Costa Rica 5000",
    });
    expect(result.created).toBe(true);
    expect(result.venue).toMatchObject({ id: "venue-created", kind: "address", name: "CC Mares" });
    expect(calls[1]?.payload).toMatchObject({
      name: "CC Mares",
      address: "Costa Rica 5000",
      created_by: userId,
    });
    expect(calls[1]?.payload).not.toHaveProperty("kind");
  });
});
