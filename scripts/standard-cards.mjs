import { portraitTrousers } from "./portrait-trousers.mjs";
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnv } from "vite";
import sharp from "sharp";
import os from "node:os";
import { createHash } from "node:crypto";

export const digest = bytes => createHash("sha256").update(bytes).digest("hex");
export const targets = {
  upperbody: [200, 116, 334], wholebody_up: [200, 116, 344],
  lowerbody: [200, 354, 454], shoes: [200, 785, 88], accessories_up: [200, 160, 110],
};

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

export async function standardGeometry(bytes, target, part) {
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
  const geometry = { box, bounds, placement: standardPlacement(bounds, box, target) };
  if (part === "shoes") {
    // Keep separate source rectangles so changing trousers cannot shift the feet.
    const mid = Math.floor(width / 2);
    const feet = [0, 1].map(() => ({ x: width, y: height, right: -1, bottom: -1 }));
    for (let p = 0; p < mask.length; p++) {
      if (mask[p] < 128) continue;
      const x = p % width, y = Math.floor(p / width);
      const foot = feet[Number(x >= mid)];
      foot.x = Math.min(foot.x, x);
      foot.y = Math.min(foot.y, y);
      foot.right = Math.max(foot.right, x);
      foot.bottom = Math.max(foot.bottom, y);
    }
    if (feet[1].x - feet[0].right > 1 && feet.every(f => f.right > f.x && f.bottom > f.y)) {
      geometry.feet = feet.map(({ x, y, right, bottom }) =>
        [x, y, right - x + 1, bottom - y + 1]);
    }
  }
  return geometry;
}

export async function installCards(dataDir, manifest) {
  const library = path.join(dataDir, "library.json");
  const original = await readFile(library, "utf8");
  const items = JSON.parse(original);
  const writes = [];
  const calibration = await readFile(path.join(dataDir, "trouser-profile.json"), "utf8").then(JSON.parse).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const approved = calibration && await readFile(path.join(dataDir, "model-references/fitting-front.sha256"), "utf8")
    .then(value => value.trim()).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });

  for (const [id, entry] of Object.entries(manifest)) {
    const item = items.find(record => record.id === id);
    if (!/^import-[a-f0-9-]{36}$/i.test(id) || !item) throw new Error("Missing original photo layer: " + id);
    const bytes = await readFile(entry.file);
    const name = id + "-standard-" + digest(bytes).slice(0, 16) + ".png";
    const geometry = await standardGeometry(bytes, entry.target || targets[item.part], item.part);
    item.standardFit = {
      ...geometry,
      image: "/api/import/library/" + name,
      source: item.photoFit?.image,
    };
    if (item.part === "lowerbody" && geometry.bounds.height > geometry.bounds.width * 1.6 && approved && calibration.front === approved) {
      const settings = calibration.items?.[id] || {};
      const fitted = settings.preserveSilhouette
        ? { bytes, box: geometry.box, placement: standardPlacement(geometry.bounds, geometry.box,
            [calibration.center, settings.waist ?? calibration.waist,
              (settings.hem ?? calibration.hem) - (settings.waist ?? calibration.waist)]) }
        : await portraitTrousers(bytes, geometry.bounds, calibration, settings);
      if (fitted) {
        const portraitName = id + "-portrait-" + digest(fitted.bytes).slice(0, 16) + ".png";
        item.standardFit.portrait = { front: approved, image: "/api/import/library/" + portraitName,
          box: fitted.box, placement: fitted.placement };
        writes.push({ file: path.join(dataDir, "imported", portraitName), bytes: fitted.bytes });
      }
    }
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
  await installCards(path.resolve(env.WARDROBE_DATA_DIR || path.join(os.homedir(), "WardrobeData")), manifest);
}
