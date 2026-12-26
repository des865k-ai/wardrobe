import os from "node:os";
import path from "node:path";
import { loadEnv } from "vite";
import { loadModelProfile } from "./model-profile.mjs";

const root = process.cwd();
const env = loadEnv("production", root, "WARDROBE_");
try {
  const profile = await loadModelProfile({
    dataDir: path.resolve(root, env.WARDROBE_DATA_DIR || path.join(os.homedir(), "WardrobeData")),
    legacyFile: path.resolve(root, env.WARDROBE_MODEL_REFERENCE || "data/model-reference.png"),
  });
  if (!profile.references.length) throw new Error("Add a reference to model-references/ or supply model-reference.png.");
  console.log(JSON.stringify(profile, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
