import assert from "node:assert/strict";
import { test } from "node:test";
import { groupSelection } from "../../components/social/group-selection";

const groups = [
  { id: "danza", name: "Danza", owner_id: "ana" },
  { id: "musica", name: "Música", owner_id: "nico" },
  { id: "teatro", name: "Teatro", owner_id: "ana" },
];
const contributions = [
  { group_id: "danza", added_by: "ana", name: "Ana" },
  { group_id: "musica", added_by: "ana", name: "Ana" },
];

test("seleccionar varios grupos solo envía cambios y no quita aportes ajenos", () => {
  const selection = groupSelection({ groups, contributions, userId: "nico" }, {
    danza: false, musica: false, teatro: true,
  });
  assert.deepEqual(selection.add, ["teatro"]);
  assert.deepEqual(selection.remove, ["musica"]);
  assert.deepEqual(selection.destinations.map((d) => [d.checked, d.locked]), [
    [true, true], [false, false], [true, false],
  ]);
  assert.equal(selection.destinations[0]?.contribution?.name, "Ana");
});

test("quien lo agregó puede retirarlo sin administrar y repetir la selección no duplica", () => {
  const state = { groups, contributions, userId: "ana" };
  assert.deepEqual(groupSelection(state, { musica: false }).remove, ["musica"]);
  assert.deepEqual(groupSelection(state, { danza: true, musica: true }).add, []);
  assert.deepEqual(groupSelection(state, {}).remove, []);
});

test("crear un grupo en el selector permite elegirlo; perder acceso descarta cambios pendientes", () => {
  const empty = { userId: "nico", groups: [], contributions: [] };
  assert.deepEqual(groupSelection(empty, {}).destinations, []);
  const edits = { teatro: true, musica: false };
  assert.deepEqual(groupSelection({ ...empty, groups }, edits).add, ["teatro"]);
  const refreshed = groupSelection({ ...empty, contributions }, edits);
  assert.deepEqual(refreshed.add, []);
  assert.deepEqual(refreshed.remove, []);
});
