import test from "node:test";
import assert from "node:assert/strict";
import { mapDevice } from "../map-device";
import { venueSharePreview } from "../share-preview";
import { similarPlaces } from "../similar-places";
import { slugDraft, venueForm, venuePatch } from "../venue-form";
import type { VenueProfileRecord } from "../venue-queries";

const venue: VenueProfileRecord = {
  id: "1",
  slug: "el-faro",
  name: "El Faro",
  address: "Humahuaca 3500",
  city: "CABA",
  zone: "Abasto",
  avatar_url: null,
  cover_url: "https://x.supabase.co/a.jpg",
  bio: null,
  website_url: null,
  owner_id: "u",
  created_by: "u",
  google_place_id: "g1",
  venue_type: null,
  instagram_handle: "elfaro",
  whatsapp_phone: null,
  contact_email: null,
  verified_at: null,
  profile_ready: true,
};

test("editar un lugar envía solo lo que cambió", () => {
  const initial = venueForm(venue);
  assert.deepEqual(venuePatch(initial, initial), {});
  assert.deepEqual(
    venuePatch(initial, { ...initial, websiteUrl: "elfaro.com.ar", venueType: "teatro", coverUrl: null, zone: " " }),
    { websiteUrl: "https://elfaro.com.ar", venueType: "teatro", coverUrl: null, zone: null },
  );
});

test("la dirección nueva lleva su ficha de Google o borra la anterior", () => {
  const initial = venueForm(venue);
  assert.deepEqual(venuePatch(initial, { ...initial, address: "Corrientes 1" }), {
    address: "Corrientes 1",
    googlePlaceId: null,
  });
  assert.deepEqual(venuePatch(initial, { ...initial, googlePlaceId: "g2" }), {
    address: "Humahuaca 3500",
    googlePlaceId: "g2",
  });
});

test("los datos de contacto inválidos se avisan antes de enviar", () => {
  const initial = venueForm(venue);
  assert.throws(() => venuePatch(initial, { ...initial, name: " " }), /nombre/);
  assert.throws(() => venuePatch(initial, { ...initial, slug: "a" }), /enlace/);
  assert.throws(() => venuePatch(initial, { ...initial, websiteUrl: "javascript:alert(1)" }), /sitio web/);
  assert.throws(() => venuePatch(initial, { ...initial, email: "hola" }), /email/);
  assert.equal(venuePatch(initial, { ...initial, instagram: "" }).instagram, null);
});

test("el enlace se escribe en un formato válido", () => {
  assert.equal(slugDraft("Ñandú Café!"), "nandu-cafe-");
  assert.equal(slugDraft("  -El Faro"), "el-faro");
});

test("la vista previa del lugar no repite la dirección", () => {
  assert.equal(
    venueSharePreview({ ...venue, venue_type: "teatro", address: "Humahuaca 3500, Abasto, CABA" }).description,
    "Próximos eventos en El Faro · Teatro · Humahuaca 3500, Abasto, CABA",
  );
});

test("detecta el teléfono para ofrecer sus mapas", () => {
  assert.equal(mapDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), "ios");
  assert.equal(mapDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), "ios");
  assert.equal(mapDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), "other");
  assert.equal(mapDevice("Mozilla/5.0 (Linux; Android 15; Pixel 9)"), "android");
});

test("avisa fichas que parecen el mismo lugar", () => {
  const places = [
    { venueId: "a", name: "Ciudad Cultural Konex", address: "Sarmiento 3131, CABA" },
    { venueId: "b", name: "Konex", address: null },
    { venueId: "c", name: "Teatro Coliseo", address: "Marcelo T. de Alvear 1125" },
    { venueId: "d", name: "Teatro Colón", address: "Cerrito 628" },
    { venueId: "e", name: "Patio trasero", address: "Sarmiento 3131" },
  ];
  const found = similarPlaces(places);
  assert.equal(found.get("a")?.venueId, "b");
  assert.equal(found.get("b")?.venueId, "a");
  assert.equal(found.get("e")?.venueId, "a");
  assert.equal(found.has("c"), false);
  assert.equal(found.has("d"), false);
});
