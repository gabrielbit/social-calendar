import assert from "node:assert/strict";
import test from "node:test";
import { deleteSummary, parseInline, parseMarkdown, safeHref, type DeleteCard } from "../agent-chat";

test("solo acepta rutas de la app y https", () => {
  assert.equal(safeHref("/e/abc"), "/e/abc");
  assert.equal(safeHref("https://entradas.test"), "https://entradas.test");
  for (const href of ["javascript:alert(1)", "//otro.test", "/\\otro.test", "http://otro.test", "data:text/html,x"]) {
    assert.equal(safeHref(href), null, href);
  }
});

test("un link inseguro queda como texto", () => {
  assert.deepEqual(parseInline("Ver [esto](javascript:x) y **ya**"), [
    { kind: "text", text: "Ver " },
    { kind: "text", text: "esto" },
    { kind: "text", text: " y " },
    { kind: "bold", text: "ya" },
  ]);
});

test("conserva el link dentro de una negrita", () => {
  assert.deepEqual(parseInline("**[Milonga](/e/1)**"), [{ kind: "link", text: "Milonga", href: "/e/1" }]);
});

test("separa párrafos y listas", () => {
  const blocks = parseMarkdown("Hola\ncómo va\n\n- uno\n- dos\n\nChau");
  assert.deepEqual(blocks.map((block) => [block.kind, block.items.length]), [["p", 2], ["ul", 2], ["p", 1]]);
});

test("dice qué pasa antes de borrar", () => {
  const card: DeleteCard = {
    kind: "delete", actionId: "1", title: "Clase", startsAt: "2027-01-01T00:00:00Z", allDay: false,
    timezone: "America/Argentina/Buenos_Aires", scope: "following", repeats: true, outcome: "cancelled", status: "pending",
  };
  assert.match(deleteSummary(card), /^Esta fecha y las siguientes\. Se cancela/);
  assert.match(deleteSummary({ ...card, repeats: false, outcome: "deleted" }), /^Se borra/);
});
