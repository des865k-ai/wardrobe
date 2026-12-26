import test from "node:test";
import assert from "node:assert/strict";
import { adapt, constrainSpan } from "../src/fit-contour.mjs";

test("tight fabric compresses the visible body without enlarging it for loose or displaced layers", () => {
  assert.deepEqual(constrainSpan([100, 200], [120, 180]), [122, 178]);
  assert.deepEqual(constrainSpan([100, 200], [90, 210]), [100, 200]);
  assert.deepEqual(constrainSpan([100, 200], [195, 250]), [100, 200]);
});

test("curved waistband preserves abdomen, inseam hides the base, hands and feet are unchanged", () => {
  const pixels = new Uint8ClampedArray(800 * 1800 * 4).fill(255);
  const mask = new Uint8ClampedArray(pixels.length);
  const index = (x, y) => (y * 2 * 800 + x * 2) * 4;
  for (let y = 375; y <= 865; y += .5) {
    pixels.fill(100, index(80, y), index(107, y));
    pixels.fill(100, index(120, y), index(290, y));
    if (y < 415 || y > 810) continue;
    mask.fill(255, index(130, y), index(280, y));
    if (y < 426 || y > 525) mask.fill(0, index(190, y), index(218, y));
  }
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  adapt(pixels, mask, true);
  assert.equal(pixels[index(200, 417)], 100);
  assert.equal(pixels[index(200, 545)], 255);
  assert.equal(pixels[index(125, 470)], 255);
  assert.equal(pixels[index(90, 470)], 100);
  assert.equal(pixels[index(125, 850)], 100);
});
