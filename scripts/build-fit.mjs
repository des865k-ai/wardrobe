import path from "node:path";
import { parseArgs } from "node:util";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { loadEnv } from "vite";
import { digest, photoLayers } from "./photo-fit.mjs";

const env = loadEnv("production", process.cwd(), "WARDROBE_");
const dataDir = path.resolve(env.WARDROBE_DATA_DIR || "data");
const { values: { manifest, write, refresh } } = parseArgs({
  options: { manifest: { type: "string" }, write: { type: "boolean" }, refresh: { type: "boolean" } },
});
if (manifest && (write || refresh)) throw new Error("Use --manifest separately from library updates.");
const library = manifest ? path.resolve(manifest) : path.join(dataDir, "library.json");
const original = await readFile(library, "utf8");
const input = JSON.parse(original);
const items = manifest ? input.items : input;
const adjustments = JSON.parse(await readFile(path.join(dataDir, "fit-adjustments.json"), "utf8").catch(error => {
  if (error.code !== "ENOENT") throw error;
  return "{}";
}));
const output = manifest ? path.join(path.dirname(library), "items") : path.join(dataDir, write ? "imported" : "fit-review");
await mkdir(output, { recursive: true });
const batches = new Map();
for (const item of items) {
  if (manifest) {
    if (item.status === "hold") continue;
    item.status = "hold";
    if (!/^[a-z0-9-]+$/.test(item.slug)) throw new Error("Invalid slug");
  } else if (!/^import-[a-f0-9-]{36}$/i.test(item.id)) continue;
  const adjustment = manifest ? item.adjustment || {} : adjustments[item.id] || {};
  const ref = item.sourceRefs?.[adjustment.view ?? 0];
  if (!ref?.startsWith("data/sources/") || ref.split("/").some(p => !p || /[\\:]/.test(p) || p === ".." || p === ".")) continue;
  if (!manifest && item.photoFit && !refresh) continue;
  if (!batches.has(ref)) batches.set(ref, []);
  batches.get(ref).push({ item, adjustment });
}

let added = 0;
for (const [ref, batch] of batches) {
  const source = await readFile(path.join(dataDir, ref.slice(5)));
  const parts = batch.map(({ item }) => item.part === "wholebody_up" ? "upperbody" : item.part);
  const exclusions = Object.fromEntries(batch.map(({ adjustment }, i) => [parts[i], adjustment.exclude]));
  const layers = await photoLayers(source, dataDir, parts, exclusions);
  for (const [i, { item, adjustment }] of batch.entries()) {
    const part = parts[i];
    const layer = layers.find(l => l.part === part);
    if (!layer || parts.indexOf(part) !== parts.lastIndexOf(part)) {
      console.warn("Needs separate review:", item.name);
      continue;
    }
    const filename = manifest ? `${item.slug}.png` : `${item.id}-fit-${digest(layer.bytes).slice(0, 16)}.png`;
    await writeFile(path.join(output, filename), layer.bytes);
    if (!manifest && item.standardFit?.source !== `/api/import/library/${filename}`) delete item.standardFit;
    item.photoFit = {
      ...(manifest ? { hash: digest(layer.bytes) } : { image: `/api/import/library/${filename}` }),
      source: ref,
      box: layer.box,
      placement: adjustment.placement || layer.placement,
    };
    if (manifest) {
      item.file = filename;
      item.status = "review";
    }
    console.log(item.name, filename);
    added++;
  }
}
if (manifest) {
  await writeFile(path.join(path.dirname(library), "photo-manifest.json"), JSON.stringify(input, null, 2) + "\n");
}
if (write && added) {
  if (original !== await readFile(library, "utf8")) throw new Error("Library changed during processing. Retry the command.");
  const temporary = library + "." + process.pid + ".tmp";
  await writeFile(temporary, JSON.stringify(items, null, 2) + "\n");
  await rename(temporary, library);
}
console.log(added, write ? "photo layers saved" : "layers for review in " + output);
