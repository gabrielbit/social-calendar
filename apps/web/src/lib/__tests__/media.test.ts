import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { mediaAtWidth, parseMediaWidth, profileMediaUrl } from "../profile-media";
import { resizeImage } from "../resize-image";

const noise = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 40 } } });

test("sólo acepta los anchos de la lista", () => {
  assert.equal(parseMediaWidth("480"), 480);
  for (const value of [null, "", "481", "99999", "480px"]) assert.equal(parseMediaWidth(value), null);
});

test("pide el ancho sólo para imágenes propias", () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.supabase.co";
  const own = "https://x.supabase.co/storage/v1/object/public/media/u/events/a.jpg";
  assert.equal(profileMediaUrl(own, 480), "/media/u/events/a.jpg?w=480");
  assert.equal(profileMediaUrl(own), "/media/u/events/a.jpg");
  assert.equal(profileMediaUrl("https://images.unsplash.com/a?x=1", 480), "https://images.unsplash.com/a?x=1");
  assert.equal(mediaAtWidth("/media/u/a.jpg?w=1280", 160), "/media/u/a.jpg?w=160");
});

test("achica, conserva la proporción y respeta la orientación de la foto", async () => {
  const photo = await noise(1600, 1200).jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer();
  const small = await resizeImage(photo, "image/jpeg", 480);
  assert.ok(small && small.byteLength < photo.byteLength);
  const meta = await sharp(small).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["webp", 480, 640]);
});

test("ante un GIF o un archivo roto se sirve el original", async () => {
  assert.equal(await resizeImage(new Uint8Array([1, 2, 3]), "image/jpeg", 480), null);
  assert.equal(await resizeImage(await noise(600, 600).gif().toBuffer(), "image/gif", 160), null);
});
