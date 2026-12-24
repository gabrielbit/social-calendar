import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  capaAnalytics,
  esNombreEvento,
  limpiarParams,
  nombreEvento,
  nombreGa4,
  origenDesdeUbicacion,
  track,
} from "../analytics";

beforeEach(() => {
  const dataLayer: Record<string, unknown>[] = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { dataLayer },
  });
});

test("el nombre indica origen, acción y objeto", () => {
  assert.equal(nombreEvento("muro", "filtro", "miAgenda"), "muro-filtro-miAgenda");
  assert.equal(nombreEvento("calendario", "crear", "evento"), "calendario-crear-evento");
  assert.equal(nombreGa4("calendario-crear-evento"), "calendario_crear_evento");
  assert.equal(esNombreEvento("muro-filtro-miAgenda"), true);
  assert.equal(esNombreEvento("filtro"), false);
  assert.equal(esNombreEvento("muro filtro plan"), false);
});

test("la ruta se clasifica por superficie", () => {
  assert.equal(origenDesdeUbicacion("/", "", false), "muro");
  assert.equal(origenDesdeUbicacion("/", "rango=hoy", false), "muro");
  assert.equal(origenDesdeUbicacion("/", "muro=1", false), "muro");
  assert.equal(origenDesdeUbicacion("/", "", true), "muro");
  assert.equal(origenDesdeUbicacion("/como-funciona", "", false), "inicio");
  assert.equal(origenDesdeUbicacion("/mi-agenda", "vista=mes", true), "calendario");
  assert.equal(origenDesdeUbicacion("/e/abc", "", false), "ficha");
  assert.equal(origenDesdeUbicacion("/a/ana/e/abc", "", false), "ficha");
  assert.equal(origenDesdeUbicacion("/a/ana", "", false), "perfil");
  assert.equal(origenDesdeUbicacion("/l/teatro", "", false), "lugar");
  assert.equal(origenDesdeUbicacion("/explorar", "q=tango", false), "explorar");
  assert.equal(origenDesdeUbicacion("/events/new", "", true), "publicar");
  assert.equal(origenDesdeUbicacion("/auth/login", "", false), "acceso");
  assert.equal(origenDesdeUbicacion("/notificaciones", "", true), "notificaciones");
});

test("las capas usan nombres legibles y no envían datos personales", () => {
  assert.equal(capaAnalytics("mine"), "miAgenda");
  assert.equal(capaAnalytics("going"), "voy");
  assert.equal(capaAnalytics("venues"), "lugares");
  assert.equal(capaAnalytics("grupo-secreto"), "grupo");
  assert.deepEqual(
    limpiarParams({
      valor: "hoy",
      email: "ana@example.com",
      titulo: "Clase",
      nota: "vamos",
      query: "tango",
      ocurrencia: "abc",
      enlace: "https://example.com",
    }),
    { valor: "hoy", ocurrencia: "abc" },
  );
});

test("track empuja el evento estructurado al dataLayer", () => {
  track("muro", "guardar", "plan", { ocurrencia: "occ-1", titulo: "No enviar" });
  const layer = globalThis.window?.dataLayer ?? [];
  assert.equal(layer.length, 1);
  assert.deepEqual(layer[0], {
    event: "muro-guardar-plan",
    nombre_evento: "muro-guardar-plan",
    nombre_ga4: "muro_guardar_plan",
    origen: "muro",
    accion: "guardar",
    objeto: "plan",
    ocurrencia: "occ-1",
  });
});
