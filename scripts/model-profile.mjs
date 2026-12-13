import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const views = {
  face: "portrait for facial identity, hair and skin detail",
  front: "full-length front view for shoulder width, silhouette and leg proportions",
  side: "side view for posture and body depth",
  back: "rear view for shoulder line, back and hip shape",
};

const measurementLabels = {
  heightCm: "height",
  chestCm: "chest circumference",
  waistCm: "waist circumference",
  hipsCm: "hip circumference",
  shoulderWidthCm: "shoulder width",
  inseamCm: "inside leg length (crotch to floor)",
};

async function optionalFile(operation, fallback) {
  try {
    return await operation;
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw new Error("Cannot read the local model profile. Check file permissions.");
  }
}

async function readMeasurements(dataDir) {
  const file = path.join(dataDir, "measurements.json");
  const text = await optionalFile(readFile(file, "utf8"), null);
  if (text === null) return [];
  let values;
  try {
    values = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Invalid JSON in measurements.json.");
  }
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new Error("Expected an object in measurements.json.");
  }
  const measurements = [];
  for (const [key, value] of Object.entries(values)) {
    if (!Object.hasOwn(measurementLabels, key)) {
      throw new Error("Unknown field in measurements.json. Check the field names in README.md.");
    }
    if (value === null) continue;
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`Set ${key} in measurements.json to a positive number in cm or null.`);
    }
    measurements.push(`${measurementLabels[key]} ${value} cm`);
  }
  return measurements;
}

export async function loadModelProfile({ dataDir, legacyFile }) {
  const folder = path.join(dataDir, "model-references");
  const files = await optionalFile(readdir(folder, { withFileTypes: true }), []);
  const references = [];
  for (const [role, description] of Object.entries(views)) {
    const matches = files.filter(file => {
      const { name, ext } = path.parse(file.name);
      return file.isFile() && name.toLowerCase() === role && /^\.(png|jpe?g|webp)$/i.test(ext);
    });
    if (matches.length > 1) throw new Error(`Keep only one ${role} photo in model-references/.`);
    if (matches.length) references.push({ role, description, file: path.join(folder, matches[0].name) });
  }
  if (!references.length && (await optionalFile(stat(legacyFile), null))?.isFile()) {
    references.push({ role: "model", description: "identity and body proportions", file: legacyFile });
  }
  for (const { file, role } of references) {
    try {
      // Buffer input keeps libvips from holding an open file handle on Windows.
      await sharp(await readFile(file)).metadata();
    } catch {
      throw new Error(`Cannot read the ${role} reference. Check the image file.`);
    }
  }
  const measurements = await readMeasurements(dataDir);
  const prompt = references.map(({ description }, index) => `Image ${index + 1}: ${description}.`);
  prompt.push("All person references show the same individual. Preserve their face, age, build and natural body volume. Ignore clothing in these photos. Do not slim, elongate or reshape the person.");
  if (measurements.length) {
    prompt.push(`Use these body measurements as proportion and drape guides: ${measurements.join(", ")}. Never render the numbers, labels or measuring lines.`);
  }
  return { references, prompt: prompt.join("\n") };
}
