import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = "/api/import/finals";
const validId = /^[a-f0-9-]{36}$/i;
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };

export function selectLayers(ids, catalog) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 3) fail("Выберите верх и низ.");
  const layers = ids.map(id => catalog.find(item => item.id === id));
  const [top, bottom, shoes] = layers;
  if (!["upperbody", "wholebody_up"].includes(top?.part) || bottom?.part !== "lowerbody"
      || (ids.length === 3 && shoes?.part !== "shoes") || layers.some(item => !item.photoFit?.image)) {
    fail("Проверьте состав комплекта.");
  }
  return layers;
}

export async function saveLook(dataDir, layers, png, mode) {
  const id = randomUUID();
  const dir = path.join(dataDir, "finals", id);
  const layout = sharp(png, { limitInputPixels: 5000000 });
  const { format, width, height } = await layout.metadata().catch(() => ({}));
  if (format !== "png" || width > height) fail("Некорректный снимок манекена.");
  const image = await layout.png().toBuffer();
  const record = {
    id, createdAt: new Date().toISOString(), mode,
    garmentIds: layers.map(item => item.id),
    names: layers.map(item => item.name),
    sources: layers.map(item => path.basename(item.photoFit.image)),
  };
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "mannequin.png"), image);
  await writeFile(path.join(dir, "look.json"), JSON.stringify(record, null, 2) + "\n");
  return { id, dir, image };
}

export async function listLooks(dataDir) {
  const dir = path.join(dataDir, "finals");
  const ids = await readdir(dir).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return [];
  });
  const looks = await Promise.all(ids.filter(id => validId.test(id)).map(async id => {
    const file = path.join(dir, id, "look.json");
    const raw = await readFile(file, "utf8").catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!raw) return;
    const { garmentIds, createdAt, names } = JSON.parse(raw);
    const ready = await stat(path.join(dir, id, "result.png")).then(info => info.size > 0, () => false);
    return { id, garmentIds, names, createdAt, preview: `${root}/${id}/mannequin.png`, result: ready ? `${root}/${id}/result.png` : null };
  }));
  return looks.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function finalInputs(profile, dataDir, layers, image) {
  const images = [];
  for (const { file, role } of profile.references) {
    images.push({ data: await readFile(file), name: role + ".png" });
  }
  images.push({ data: image, name: "mannequin.png" });
  const prompt = [
    profile.prompt,
    `Image ${images.length} is a layout guide for the final outfit, including placement, layering, and hem lengths. Show the fully dressed reference person in this pose. Use the front reference for identity and keep the natural proportions.`,
    "Use the following original garment photos as the authority for material, color, details and actual fit. Missing pixels are occlusions. Complete just the missing areas.",
  ];
  for (const layer of layers) {
    const name = path.basename(layer.photoFit.image);
    if (!/^[a-z0-9-]+\.png$/i.test(name)) fail("Не найдена вырезка вещи.");
    images.push({ data: await readFile(path.join(dataDir, "imported", name)), name });
    prompt.push(`Image ${images.length}: ${layer.name}. ${(layer.tags || []).join(", ")}. ${layer.fitConcern ? "Wearer confirms poor fit." : ""}`);
  }
  prompt.push("One realistic full-length 2:3 front-view fitting photograph, warm neutral studio backdrop, diffuse daylight. Show entire head and both shoes. Keep all visible tension, creases, bunching and stacking at ankles. Do not smooth, slim, tailor, tuck, redesign or improve fit. No extra items or text.");
  return { images, prompt: prompt.join("\n") };
}
