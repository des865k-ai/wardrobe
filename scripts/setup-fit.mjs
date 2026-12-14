import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnv } from "vite";
import { digest, modelFile, modelHash } from "./photo-fit.mjs";

const env = loadEnv("production", process.cwd(), "WARDROBE_");
const target = modelFile(path.resolve(env.WARDROBE_DATA_DIR || "data"));
const url = "https://huggingface.co/Xenova/segformer_b2_clothes/resolve/cb6ac44e641faa309f29561c1afe08d87ef52631/onnx/model.onnx";
const response = await fetch(url);
if (!response.ok) throw new Error(`Model download failed (HTTP ${response.status})`);
const bytes = Buffer.from(await response.arrayBuffer());
if (digest(bytes) !== modelHash) throw new Error("Unexpected clothes model checksum");
await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, bytes);
console.log("Local clothing segmentation is ready.");
