import test from "node:test";
import assert from "node:assert/strict";
import { canEditOwnedOrCatalog, isCatalogPublisher } from "../event-edit";

test("el autor puede editar su plan", () => {
  assert.equal(
    canEditOwnedOrCatalog({ userId: "gabi", authorId: "gabi", authorSlug: "gabimarin", admin: false }),
    true,
  );
});

test("un admin puede editar un plan de Agenda Social", () => {
  assert.equal(
    canEditOwnedOrCatalog({
      userId: "gabi",
      authorId: "publisher",
      authorSlug: "agenda-social",
      admin: true,
    }),
    true,
  );
});

test("un admin no edita el plan de otra persona", () => {
  assert.equal(
    canEditOwnedOrCatalog({ userId: "gabi", authorId: "ana", authorSlug: "ana", admin: true }),
    false,
  );
});

test("reconoce al publicador del catálogo", () => {
  assert.equal(isCatalogPublisher({ slug: "agenda-social" }), true);
  assert.equal(isCatalogPublisher({ slug: "gabimarin" }), false);
});
