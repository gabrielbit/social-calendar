import { describe, expect, it } from "vitest";
import { canManageEvent } from "../services/event-editor.js";

const author = "a0100000-0000-4000-8000-000000000001";
const admin = "a0100000-0000-4000-8000-000000000002";
const stranger = "a0100000-0000-4000-8000-000000000003";
const publisher = "a0100000-0000-4000-8000-000000000099";

describe("canManageEvent", () => {
  it("deja al autor editar su plan", () => {
    expect(canManageEvent({ actorId: author, authorId: author, admin: false, publisherId: publisher })).toBe(true);
  });

  it("deja a un admin editar el catálogo de Agenda Social", () => {
    expect(canManageEvent({ actorId: admin, authorId: publisher, admin: true, publisherId: publisher })).toBe(true);
  });

  it("no deja a un admin editar el plan de otra persona", () => {
    expect(canManageEvent({ actorId: admin, authorId: author, admin: true, publisherId: publisher })).toBe(false);
  });

  it("no deja a quien no es admin editar el catálogo", () => {
    expect(canManageEvent({ actorId: stranger, authorId: publisher, admin: false, publisherId: publisher })).toBe(false);
  });
});
