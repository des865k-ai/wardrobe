import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnv } from "vite";
import sharp from "sharp";
import { digest } from "./photo-fit.mjs";

// The visible part of a transparent layer must sit on the same 400 x 900
// mannequin irrespective of the padding supplied by the image model.
export function standardPlacement(box, frame, [center, y, height]) {
  const scale = height / box.height;
  return [
    center + (frame.width / 2 - box.left - box.width / 2) * scale,
    y - box.top * scale,
    frame.height * scale,
  ].map(Math.round);
}

export async function standardGeometry(bytes, target) {
  const img = sharp(bytes);
  const { format, width, height, hasAlpha } = await img.metadata();
  if (format !== "png" || !hasAlpha) throw new Error("Expected transparent PNG");
  const mask = await img.extractChannel("alpha").raw().toBuffer();
  let left = width, right = -1, top = height, bottom = -1, count = 0;
  for (let p = 0; p < mask.length; p++) {
    if (mask[p] < 128) continue;
    const x = p % width, y = Math.floor(p / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    count++;
  }
  if (count < mask.length * .05 || count > mask.length * .95) throw new Error("Check garment transparency");
  const bounds = { left, top, width: right - left + 1, height: bottom - top + 1 };
  const box = { width, height };
  return { box, bounds, placement: standardPlacement(bounds, box, target) };
}

export async function installCards(dataDir, manifest) {
  const library = path.join(dataDir, "library.json");
  const original = await readFile(library, "utf8");
  const items = JSON.parse(original);
  const writes = [];
  for (const [id, entry] of Object.entries(manifest)) {
    const item = items.find(record => record.id === id);
    if (!/^import-[a-f0-9-]{36}$/i.test(id) || !item?.photoFit) throw new Error("Missing original photo layer: " + id);
    const bytes = await readFile(entry.file);
    const name = id + "-standard-" + digest(bytes).slice(0, 16) + ".png";
    const defaults = { upperbody: [200, 116, 334], wholebody_up: [200, 116, 344], lowerbody: [200, 354, 454], shoes: [200, 785, 88] };
    const geometry = await standardGeometry(bytes, entry.target || defaults[item.part]);
    item.standardFit = {
      ...geometry,
      image: "/api/import/library/" + name,
      source: item.photoFit.image,
    };
    writes.push({ file: path.join(dataDir, "imported", name), bytes });
    console.log(item.name, geometry.placement, Math.round(geometry.bounds.width * geometry.placement[2] / geometry.box.height));
  }
  if (!writes.length) throw new Error("No cards to install");
  for (const { file, bytes } of writes) await writeFile(file, bytes);
  if (original !== await readFile(library, "utf8")) throw new Error("Library changed. Retry the import.");
  const tmp = library + "." + process.pid + ".tmp";
  await writeFile(tmp, JSON.stringify(items, null, 2) + "\n");
  await rename(tmp, library);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const env = loadEnv("production", process.cwd(), "WARDROBE_");
  const manifest = JSON.parse(await readFile(process.argv[2], "utf8"));
  await installCards(path.resolve(env.WARDROBE_DATA_DIR || "data"), manifest);
}
