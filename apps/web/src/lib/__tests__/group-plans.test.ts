import assert from "node:assert/strict";
import { test } from "node:test";
import { missingGroupScope } from "../group-plans";

test("reconoce que la base todavía no tiene el alcance de serie", () => {
  assert.equal(
    missingGroupScope({
      code: "PGRST202",
      message: "Could not find the function public.edit_group_plans(p_add, p_occurrence_id, p_remove, p_scope) in the schema cache",
      hint: "Perhaps you meant to call the function public.edit_group_plans(p_add, p_occurrence_id, p_remove)",
    }),
    true,
  );
});

test("no oculta otro error de la función de grupos", () => {
  assert.equal(missingGroupScope(null), false);
  assert.equal(
    missingGroupScope({
      code: "PGRST202",
      message: "Could not find the function public.edit_group_plans(p_foo) in the schema cache",
    }),
    false,
  );
  assert.equal(
    missingGroupScope({ code: "42501", message: "group_access_denied" }),
    false,
  );
});
