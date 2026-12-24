import assert from "node:assert/strict";
import { test } from "node:test";
import { adminAccessMessage } from "../admin-access";

test("explica que falta la migración del catálogo", () => {
  assert.equal(
    adminAccessMessage("Could not find the table 'public.admin_users' in the schema cache"),
    "Falta aplicar en la base la migración del catálogo y del admin.",
  );
});

test("explica que la cuenta no es admin", () => {
  assert.equal(adminAccessMessage("No tenés acceso al admin"), "Tu cuenta todavía no está en la lista de admins.");
});

test("deja pasar un mensaje ya claro", () => {
  assert.equal(
    adminAccessMessage("Falta aplicar en la base la migración del catálogo y del admin."),
    "Falta aplicar en la base la migración del catálogo y del admin.",
  );
});
