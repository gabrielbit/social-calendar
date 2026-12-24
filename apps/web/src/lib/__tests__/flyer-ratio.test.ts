import assert from "node:assert/strict";
import { test } from "node:test";
import { flyerGoesBeside } from "../flyer-ratio";

const ratio = (width: number, height: number) => height / width;

test("el detalle pone al costado las imágenes más altas que anchas, aunque sea por poco", () => {
  assert.equal(flyerGoesBeside(ratio(1080, 1920)), true);
  assert.equal(flyerGoesBeside(ratio(1080, 1350)), true);
  assert.equal(flyerGoesBeside(ratio(1080, 1120)), true);
});

test("el detalle pone al costado las imágenes cuadradas", () => {
  assert.equal(flyerGoesBeside(ratio(1000, 1000)), true);
});

test("el detalle pone arriba las imágenes más anchas que altas y los eventos sin imagen", () => {
  assert.equal(flyerGoesBeside(ratio(1600, 900)), false);
  assert.equal(flyerGoesBeside(ratio(1120, 1080)), false);
  assert.equal(flyerGoesBeside(null), false);
});
