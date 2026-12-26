import { isLanUser } from "./lan.mjs";
import { backupOnChange } from "./backup.mjs";
import { analyzeCard, generateOutfit } from "./codex-card.mjs";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { digest, standardGeometry, targets } from "./standard-cards.mjs";
import { outfitInputs, listLooks, saveLook, selectLayers } from "./final-looks.mjs";

const API_ROOT = "/api/import/jobs";
const PARTS = new Set(["upperbody", "wholebody_up", "lowerbody", "accessories_up", "shoes"]);
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function json(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

async function body(req, limit = 25 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Файл слишком большой"), { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("Expected a JSON request body"), { status: 400 }); }
}

function decodeImage(input) {
  const raw = input.imageDataUrl || input.imageBase64;
  if (!raw || typeof raw !== "string") throw Object.assign(new Error("imageDataUrl or imageBase64 is required"), { status: 400 });
  const match = raw.match(/^data:([^;]+);base64,(.+)$/s);
  const mime = match?.[1] || input.mimeType || "image/png";
  const data = Buffer.from(match?.[2] || raw, "base64");
  if (!data.length) throw Object.assign(new Error("Image payload is empty"), { status: 400 });
  return { data, mime };
}

function normalizeMetadata(value = {}) {
  const metadata = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const color = typeof metadata.color === "string" && HEX_COLOR.test(metadata.color) ? metadata.color.toLowerCase() : "#d8d0c2";
  const secondaryColor = typeof metadata.secondaryColor === "string" && HEX_COLOR.test(metadata.secondaryColor) ? metadata.secondaryColor.toLowerCase() : null;
  return {
    name: typeof metadata.name === "string" ? metadata.name.trim().slice(0, 120) || "Новая вещь" : "Новая вещь",
    part: PARTS.has(metadata.part) ? metadata.part : "upperbody",
    color,
    secondaryColor,
    tags: Array.isArray(metadata.tags) ? metadata.tags.filter((tag) => typeof tag === "string").map((tag) => tag.trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 12) : [],
    unworn: metadata.unworn === true,
  };
}

async function atomicJson(file, value) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
  try {
    await rename(tmp, file);
  } catch (error) {
    if (!["EBUSY", "EXDEV", "EPERM"].includes(error.code)) {
      await rm(tmp, { force: true });
      throw error;
    }
    await copyFile(tmp, file);
    await rm(tmp, { force: true });
  }
}

export function wardrobeImportApi(options = {}) {
  let scheduleBackup;
  let profilePaths;
  let jobsDir;
  let importedFile;
  let libraryAssetDir;
  const setting = (name, fallback = "") => options.env?.[name] || process.env[name] || fallback;

  async function fittingFront() {
    const dir = path.join(profilePaths.dataDir, "model-references");
    try {
      const approved = await readFile(path.join(dir, "fitting-front.sha256"), "utf8");
      const photo = await readFile(path.join(dir, "front.png"));
      return digest(photo) === approved.trim() ? photo : null;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  async function loadImported() {
    try { return JSON.parse(await readFile(importedFile, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
  }

  const running = new Set();
  const failures = new Map();

  function checkLaunch(req) {
    const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress)
      && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host)
      && (!req.headers.origin || req.headers.origin === "http://" + req.headers.host);
    if (req.headers["x-wardrobe"] !== "analyze" || (!local && !isLanUser(req))) {
      throw Object.assign(new Error("Для запуска Codex войдите в Wardrobe"), { status: 403 });
    }
    if (running.size) throw Object.assign(new Error("Дождитесь завершения текущей генерации"), { status: 409 });
  }

  async function renderOutfit(id, dir, inputs) {
    running.add(id);
    failures.delete(id);
    try {
      const bytes = await (options.generateOutfit || generateOutfit)(inputs);
      const image = await sharp(bytes).png().toBuffer();
      await writeFile(path.join(dir, "result.tmp"), image);
      await rename(path.join(dir, "result.tmp"), path.join(dir, "result.png"));
      scheduleBackup();
    } catch (error) {
      failures.set(id, error.code ? "Не удалось сохранить образ" : error.message);
    } finally {
      running.delete(id);
    }
  }

  async function generate(id, dir, reference) {
    running.add(id);
    failures.delete(id);
    try {
      const { metadata, bytes } = await (options.analyze || analyzeCard)(dir, reference);
      await writeFile(path.join(dir, "card.tmp"), bytes);
      await atomicJson(path.join(dir, "item.json"), normalizeMetadata(metadata));
      await rename(path.join(dir, "card.tmp"), path.join(dir, "card.png"));
      scheduleBackup();
    } catch (error) {
      failures.set(id, error.code ? "Ошибка записи карточки" : error.message);
    } finally {
      running.delete(id);
    }
  }

  async function review(id) {
    const dir = path.join(jobsDir, id);
    const job = { id, running: running.has(id), error: failures.get(id), original: API_ROOT + "/" + id + "/original.png" };
    const info = await stat(path.join(dir, "original.png"));
    job.createdAt = info.birthtimeMs;
    try {
      const metadata = JSON.parse(await readFile(path.join(dir, "item.json"), "utf8"));
      if (!metadata?.name?.trim() || !PARTS.has(metadata.part)) throw new Error();
      const card = await stat(path.join(dir, "card.png"));
      job.card = API_ROOT + "/" + id + "/card.png?v=" + card.mtimeMs;
      job.metadata = normalizeMetadata(metadata);
    } catch (error) {
      if (error.code !== "ENOENT") job.error = "Описание повреждено. Повторите анализ.";
    }
    return job;
  }

  async function approve(id, version) {
    const job = await review(id);
    if (!job.card || job.card !== version) throw Object.assign(new Error("Обновите предпросмотр"), { status: 409 });
    const bytes = await readFile(path.join(jobsDir, id, "card.png"));
    const { part } = job.metadata;
    const geometry = await standardGeometry(bytes, targets[part], part).catch(() => null);
    if (!geometry) throw Object.assign(new Error("Нужна карточка PNG с прозрачным фоном"), { status: 422 });
    const filename = "import-" + id + "-standard-" + digest(bytes).slice(0, 16) + ".png";
    const image = "/api/import/library/" + filename;
    const item = {
      id: "import-" + id, ...job.metadata, image, thumbnail: image,
      standardFit: { image, ...geometry },
      sourceRefs: ["data/sources/codex/" + id + "/original.png"],
    };
    const records = await loadImported();
    if (records.some(record => record.id === item.id)) throw Object.assign(new Error("Уже добавлено"), { status: 409 });
    await writeFile(path.join(libraryAssetDir, filename), bytes);
    await atomicJson(importedFile, [...records, item]);
    await rename(path.join(jobsDir, id), path.join(profilePaths.dataDir, "sources", "codex", id));
    failures.delete(id);
    return item;
  }

  async function handler(req, res, next) {
    const url = new URL(req.url, "http://localhost");
    if (!url.pathname.startsWith("/api/import/")) return next();
    try {
      if (url.pathname === "/api/import/wardrobe" && req.method === "GET") {
        scheduleBackup();
        return json(res, 200, await loadImported());
      }
      if (url.pathname === "/api/import/config" && req.method === "GET") {
        const front = await fittingFront();
        return json(res, 200, { fittingFrontHash: front && digest(front) });
      }
      if (url.pathname === "/api/import/fitting-front" && req.method === "GET") {
        const photo = await fittingFront();
        if (!photo) return json(res, 404, { error: "No fitting photo" });
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Content-Type", "image/png");
        return res.end(photo);
      }
      const { dataDir } = profilePaths;
      if (url.pathname === "/api/import/finals") {
        if (req.method === "GET") {
          const looks = await listLooks(dataDir);
          return json(res, 200, looks.map(look => ({
            ...look, running: running.has(look.id), error: failures.get(look.id),
          })));
        }
        if (req.method === "POST") {
          const input = await body(req, 8 * 1024 * 1024);
          if (input.mode !== "codex") return json(res, 400, { error: "Выберите Codex" });
          const layers = selectLayers(input.garmentIds, await loadImported());
          const look = await saveLook(dataDir, layers, decodeImage(input).data, "codex");
          return json(res, 201, { id: look.id });
        }
      }
      const launch = url.pathname.match(/^\/api\/import\/finals\/([a-f0-9-]{36})\/generate$/i);
      if (launch && req.method === "POST") {
        checkLaunch(req);
        const id = launch[1];
        const dir = path.join(dataDir, "finals", id);
        const look = JSON.parse(await readFile(path.join(dir, "look.json"), "utf8"));
        if (await stat(path.join(dir, "result.png")).then(() => true, () => false)) {
          return json(res, 409, { error: "Этот образ уже готов. Создайте новый вариант из примерки." });
        }
        const layers = selectLayers(look.garmentIds, await loadImported());
        const image = await readFile(path.join(dir, "mannequin.png"));
        const inputs = await outfitInputs(dataDir, layers, image, await fittingFront());
        void renderOutfit(id, dir, inputs);
        return json(res, 202, { running: true });
      }
      const render = url.pathname.match(/^\/api\/import\/finals\/([a-f0-9-]{36})\/(result|mannequin)\.png$/i);
      if (render && req.method === "GET") {
        const data = await readFile(path.join(dataDir, "finals", render[1], render[2] + ".png"));
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "private, no-store");
        return res.end(data);
      }
      const concern = url.pathname.match(/^\/api\/import\/wardrobe\/(import-[a-f0-9-]{36})\/fit-concern$/i);
      if (concern && req.method === "PATCH") {
        const { fitConcern, unworn, details } = await body(req, 8192);
        if (unworn !== undefined && typeof unworn !== "boolean") return json(res, 400, { error: "Expected unworn boolean" });
        if (typeof fitConcern !== "boolean") return json(res, 400, { error: "Expected fitConcern boolean" });
        const records = await loadImported();
        const item = records.find(record => record.id === concern[1]);
        if (!item) return json(res, 404, { error: "Imported wardrobe item not found" });
        if (details) Object.assign(item, normalizeMetadata(details));
        item.fitConcern = fitConcern;
        if (unworn !== undefined) item.unworn = unworn;
        await atomicJson(importedFile, records);
        return json(res, 200, { fitConcern, unworn: item.unworn });
      }
      const wardrobeDeleteMatch = url.pathname.match(/^\/api\/import\/wardrobe\/(import-[a-f0-9-]{36})$/i);
      if (wardrobeDeleteMatch && req.method === "DELETE") {
        const id = wardrobeDeleteMatch[1];
        const records = await loadImported();
        const existing = records.find(record => record.id === id);
        const portraitName = path.basename(existing?.standardFit?.portrait?.image || "");
        const standardName = path.basename(existing?.standardFit?.image || "");
        const next = records.filter((record) => record.id !== id);
        if (next.length === records.length) return json(res, 404, { error: "Imported wardrobe item not found" });
        await atomicJson(importedFile, next);
        await Promise.all([
          rm(path.join(libraryAssetDir, `${id}-garment.png`), { force: true }),
          rm(path.join(libraryAssetDir, `${id}-modeled.png`), { force: true }),
          ...(portraitName.startsWith(id + "-portrait-") ? [rm(path.join(libraryAssetDir, portraitName), { force: true })] : []),
          ...(standardName.startsWith(id + "-standard-") ? [rm(path.join(libraryAssetDir, standardName), { force: true })] : []),
        ]);
        return json(res, 200, { deleted: true, id });
      }
      const libraryAssetMatch = url.pathname.match(/^\/api\/import\/library\/([\w.-]+)$/i);
      if (libraryAssetMatch && req.method === "GET") {
        const file = path.join(libraryAssetDir, path.basename(libraryAssetMatch[1]));
        await stat(file);
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", isLanUser(req) ? "private, no-store" : "public, max-age=31536000, immutable");
        return res.end(await readFile(file));
      }
      if (url.pathname === API_ROOT && req.method === "POST") {
        const input = await body(req);
        if (input.mode && input.mode !== "codex") return json(res, 400, { error: "Доступен только Codex" });
        const photo = sharp(decodeImage(input).data, { limitInputPixels: 50000000 });
        const info = await photo.metadata().catch(() => ({}));
        if (!["jpeg", "png", "webp"].includes(info.format)) return json(res, 400, { error: "Выберите JPG, PNG или WebP" });
        const id = randomUUID();
        const dir = path.join(jobsDir, id);
        const original = await photo.rotate().png().toBuffer();
        await mkdir(dir);
        await writeFile(path.join(dir, "original.png"), original);
        return json(res, 201, await review(id));
      }
      if (url.pathname === API_ROOT && req.method === "GET") {
        const ids = (await readdir(jobsDir)).filter(id => /^[a-f0-9-]{36}$/i.test(id));
        const jobs = await Promise.all(ids.map(id => review(id).catch(error => {
          if (error.code !== "ENOENT") throw error;
        })));
        return json(res, 200, jobs.filter(Boolean).sort((a, b) => b.createdAt - a.createdAt));
      }
      const match = url.pathname.match(/^\/api\/import\/jobs\/([a-f0-9-]{36})(?:\/(original\.png|card\.png|analyze|approve))?$/i);
      if (match) {
        const [, id, action] = match;
        const dir = path.join(jobsDir, id);
        if (action?.endsWith(".png") && req.method === "GET") {
          const bytes = await readFile(path.join(dir, action));
          res.setHeader("Content-Type", "image/png");
          res.setHeader("Cache-Control", "private, no-store");
          return res.end(bytes);
        }
        if (running.has(id)) return json(res, 409, { error: "Анализ уже идёт" });
        if (action === "analyze" && req.method === "POST") {
          checkLaunch(req);
          await stat(path.join(dir, "original.png"));
          const front = await fittingFront();
          void generate(id, dir, front && path.join(dataDir, "model-references", "front.png"));
          return json(res, 202, { running: true });
        }
        if (action === "approve" && req.method === "POST") {
          const input = await body(req, 1024);
          return json(res, 201, await approve(id, input.card));
        }
        if (!action && req.method === "DELETE") {
          failures.delete(id);
          await rm(dir, { recursive: true, force: true });
          return json(res, 200, { deleted: true });
        }
      }
      return json(res, 404, { error: "Не найдено" });
    } catch (error) {
      if (error.code === "ENOENT") return json(res, 404, { error: "Файл не найден" });
      return json(res, error.status || 500, { error: error.status ? error.message : "Ошибка локального хранилища" });
    }
  }

  // Serialize catalog mutations, including simultaneous approvals from different tabs.
  let pending = Promise.resolve();
  function mount(server) {
    server.middlewares.use((req, res, next) => {
      if (req.method === "GET" || !req.url.startsWith("/api/import/")) return handler(req, res, next);
      pending = pending.then(async () => {
        await handler(req, res, next);
        if ([200, 201].includes(res.statusCode)) scheduleBackup();
      }).catch(next);
    });
  }

  return {
    name: "wardrobe-local-library",
    apply: "serve",
    async configResolved(config) {
      const dataDir = path.resolve(config.root, setting("WARDROBE_DATA_DIR", path.join(os.homedir(), "WardrobeData")));
      profilePaths = { dataDir };
      scheduleBackup = backupOnChange(dataDir);
      jobsDir = path.join(dataDir, "inbox");
      importedFile = path.join(dataDir, "library.json");
      libraryAssetDir = path.join(dataDir, "imported");
      for (const dir of [jobsDir, libraryAssetDir, path.join(dataDir, "sources", "codex")]) {
        await mkdir(dir, { recursive: true });
      }
    },
    configureServer: mount,
    configurePreviewServer: mount,
  };
}
