import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { InferenceSession, Tensor } from "onnxruntime-node";

export const modelHash = "12aee5578c95cd43706062d9a37e7359b320c147c92c437681c730a580716ef4";
export const modelFile = dataDir => path.join(dataDir, "models", "clothes.onnx");
export const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const sessions = new Map();

async function loadSession(file) {
  const bytes = await readFile(file);
  if (digest(bytes) !== modelHash) throw new Error("Invalid clothes model. Run npm run fit:setup.");
  return InferenceSession.create(bytes, { intraOpNumThreads: 4 });
}

// SegFormer B2 clothes, ImageNet RGB normalization and CHW layout.
async function segment(photo, file) {
  const side = 512;
  const rgb = await sharp(photo).resize(side, side, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const pixels = new Float32Array(side * side * 3);
  for (let c = 0; c < 3; c++) {
    const mean = [0.485, 0.456, 0.406][c], std = [0.229, 0.224, 0.225][c];
    for (let i = 0; i < side * side; i++) pixels[c * side * side + i] = (rgb[i * 3 + c] / 255 - mean) / std;
  }
  if (!sessions.has(file)) sessions.set(file, loadSession(file).catch(error => {
    sessions.delete(file);
    throw error;
  }));
  const session = await sessions.get(file);
  const { logits } = await session.run({ pixel_values: new Tensor("float32", pixels, [1, 3, side, side]) });
  return logits;
}

const groups = [
  { part: "upperbody", name: "Верх", labels: [4, 7] },
  { part: "lowerbody", name: "Низ", labels: [5, 6] },
  { part: "shoes", name: "Обувь", labels: [9, 10] },
];

// Keep the dominant contiguous region, or the two shoes. Ignore detached
// background detections such as shoes on the floor behind the wearer.
function components(mask, width, count) {
  const seen = new Uint8Array(mask.length);
  const regions = [];
  for (let i = 0; i < mask.length; i++) {
    if (seen[i] || mask[i] < 128) continue;
    const region = [i];
    seen[i] = 1;
    for (const p of region) {
      for (const next of [p - width, p + width, p - 1, p + 1]) {
        if (mask[next] >= 128 && !seen[next] && Math.abs(next % width - p % width) <= 1) {
          seen[next] = 1;
          region.push(next);
        }
      }
    }
    regions.push(region);
  }
  regions.sort((a, b) => b.length - a.length);
  const kept = regions.slice(0, count).filter(r => r.length >= regions[0].length * 0.12);
  if (!kept.length) return false;
  const retain = new Uint8Array(mask.length);
  for (const region of kept) for (const p of region) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) retain[p + dy * width + dx] = 1;
  }
  for (let i = 0; i < mask.length; i++) if (!retain[i]) mask[i] = 0;
  return true;
}

function clothingMask({ data, dims: [, classes, height, width] }, labels, count) {
  const area = height * width;
  const mask = Buffer.alloc(area);
  for (let i = 0; i < area; i++) {
    let item = -Infinity, other = -Infinity;
    for (let c = 0; c < classes; c++) {
      const v = data[c * area + i];
      if (labels.includes(c)) item = Math.max(item, v);
      else other = Math.max(other, v);
    }
    mask[i] = Math.max(0, Math.min(255, Math.round(128 + (item - other) * 28)));
  }
  if (!components(mask, width, count)) return null;
  return sharp(mask, { raw: { width, height, channels: 1 } });
}

export function maskedPhoto(rgb, alpha, width, height) {
  const rgba = Buffer.alloc(width * height * 4);
  let left = width, top = height, right = -1, bottom = -1, area = 0;
  const colors = [0, 0, 0];
  for (let p = 0; p < width * height; p++) {
    // Zero RGB outside the mask too, so no hidden source pixels are served.
    if (alpha[p] < 132) continue;
    const x = p % width, y = Math.floor(p / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    for (let c = 0; c < 3; c++) {
      rgba[4 * p + c] = rgb[3 * p + c];
      colors[c] += rgb[3 * p + c];
    }
    rgba[4 * p + 3] = Math.min(255, (alpha[p] - 131) * 16);
    area++;
  }
  if (area < width * height * 0.003) return null;
  const box = { left, top, width: right - left + 1, height: bottom - top + 1 };
  const color = "#" + colors.map(sum => Math.round(sum / area).toString(16).padStart(2, "0")).join("");
  const image = sharp(rgba, { raw: { width, height, channels: 4 } }).extract(box);
  return { image, box, color };
}

// Use a single similarity transform for garments from one frame. The top
// and the floor/ankle line anchor the crop to the 400 x 900 mannequin.
export function alignFrame(layers) {
  const top = layers.find(layer => layer.part === "upperbody")?.box;
  const bottom = layers.find(layer => layer.part === "lowerbody")?.box;
  const shoes = layers.find(layer => layer.part === "shoes")?.box;
  if (!top || !bottom || bottom.top <= top.top) return;
  const floor = shoes && shoes.top > bottom.top ? shoes : bottom;
  const scale = ((floor === shoes ? 872 : 805) - 108) / (floor.top + floor.height - top.top);
  const mid = top.left + top.width / 2;
  for (const { box } of layers) if (box.width * scale > 400) return;
  for (const layer of layers) {
    const { left, top: y, width, height } = layer.box;
    layer.placement = [200 + (left + width / 2 - mid) * scale, 108 + (y - top.top) * scale, height * scale].map(Math.round);
  }
}

export async function photoLayers(source, dataDir, parts, exclusions = {}) {
  const { data: rgb, info: { width, height } } = await sharp(source).rotate().toColorspace("srgb")
    .removeAlpha().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const photo = await sharp(rgb, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const logits = await segment(photo, modelFile(dataDir));
  const layers = [];
  for (const { part, labels, name } of groups) {
    if (parts && !parts.includes(part)) continue;
    const mask = clothingMask(logits, labels, part === "shoes" ? 2 : 1);
    if (!mask) continue;
    const alpha = await mask.resize(width, height, { fit: "fill", kernel: "linear" }).greyscale().raw().toBuffer();
    // Optional exclusions use normalized coordinates in the upright source.
    for (const polygon of exclusions[part] || []) {
      const points = polygon.map(([x, y]) => [Number(x) * width, Number(y) * height].join(",")).join(" ");
      const hole = await sharp(Buffer.from(`<svg width="${width}" height="${height}"><polygon points="${points}"/></svg>`)).extractChannel("alpha").raw().toBuffer();
      for (let i = 0; i < alpha.length; i++) if (hole[i]) alpha[i] = 0;
    }
    const layer = maskedPhoto(rgb, alpha, width, height);
    if (!layer) continue;
    const { box, image, color } = layer;
    layers.push({ part, name, color, box, bytes: await image.png().toBuffer() });
  }
  alignFrame(layers);
  return layers;
}
