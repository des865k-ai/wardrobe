import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const stylingPrompt = `Style the outfit for its occasion, proportions and fabrics. Respect explicit instructions and keep the source styling for a strict fit check. Otherwise choose zero, one or two small reversible changes only when they improve the overall look. For a casual woven shirt, consider rolling both long sleeves neatly to just below the elbows or opening one real collar button. For tailored trousers, consider a full tuck to show the waistband. With relaxed jeans, consider a small front tuck or leave the hem out. Only tuck a sufficiently long, flexible top. Never invent closures, roll short sleeves or tuck outerwear. Show realistic folded fabric, cuff thickness and natural fullness at the waist. Keep the original cut, body shape, fabric and all unrelated wrinkles. Never use styling to hide a visible or reported fit problem.`;

export function fitDirection(item) {
  if (!item.unworn) return "Preserve the photographed fit, pulling, bunching and uneven hems.";
  const shape = item.part === "shoes"
    ? "Fill both shoes with the reference feet from heel to toe. Seat heels fully, expand collapsed uppers over the instep, support tongues against the ankles, tension laces naturally and plant soles on the floor. No empty openings, visible insoles or flattened toe boxes."
    : "Drape around the reference body in its pose, with realistic depth, gravity, seam tension and ease. Preserve the original cut, length and intended looseness.";
  return "Unworn source. Infer worn volume from the reference proportions. Ignore storage folds and empty cavities. " + shape + " Never resize or tailor the item. Preserve wear and reported fit problems.";
}

const root = "/api/import/finals";
const validId = /^[a-f0-9-]{36}$/i;
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };

export function selectLayers(ids, catalog) {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 3) fail("Выберите верх и низ.");
  const layers = ids.map(id => catalog.find(item => item.id === id));
  const [top, bottom, shoes] = layers;
  if (!["upperbody", "wholebody_up"].includes(top?.part) || bottom?.part !== "lowerbody"
      || (ids.length === 3 && shoes?.part !== "shoes") || layers.some(item => !(item.standardFit || item.photoFit)?.image)) {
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
    fitInstructions: layers.map(item => ({ id: item.id, unworn: !!item.unworn, direction: fitDirection(item) })),
    sources: layers.map(item => path.basename((item.standardFit || item.photoFit).image)),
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

export async function outfitInputs(dataDir, layers, image, front) {
  const profile = front ? {
    references: [{ role: "front", data: front }],
    prompt: "Image 1 is the approved front reference. Preserve face, age, build and body volume. Ignore its clothing.",
  } : {
    references: [],
    prompt: "There is no identity reference. Use a neutral adult studio model with natural proportions.",
  };
  return finalInputs(profile, dataDir, layers, image);
}

export async function finalInputs(profile, dataDir, layers, image) {
  const images = [];
  for (const { file, role, data } of profile.references) {
    images.push({ data: data || await readFile(file), name: role + ".png" });
  }
  images.push({ data: image, name: "mannequin.png" });
  const prompt = [
    profile.prompt,
    `Image ${images.length} is a layout guide for the final outfit, including placement, layering, and original hem lengths before styling. Show the fully dressed reference person in this pose. If supplied, use the front reference for identity and keep the natural proportions.`,
    "Use the following garment images as the authority for material, color, details and fit where worn. Missing pixels are occlusions. Complete just the missing areas.",
  ];
  for (const layer of layers) {
    const name = path.basename((layer.standardFit || layer.photoFit).image);
    if (!/^[a-z0-9-]+\.png$/i.test(name)) fail("Не найдена вырезка вещи.");
    images.push({ data: await readFile(path.join(dataDir, "imported", name)), name });
    prompt.push(`Image ${images.length}: ${layer.name}. ${fitDirection(layer)} ${(layer.tags || []).join(", ")}. ${layer.fitConcern ? "Wearer confirms poor fit." : ""}`);
  }
  prompt.push(stylingPrompt);
  prompt.push("One realistic full-length 2:3 front-view fitting photograph, warm neutral studio backdrop, diffuse daylight. Show entire head and both shoes. For worn sources keep all visible tension, creases, bunching and stacking at ankles. Do not smooth, slim, tailor, redesign or improve fit. No extra items or text.");
  return { images, prompt: prompt.join("\n") };
}
