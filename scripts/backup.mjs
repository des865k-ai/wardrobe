import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";

const folders = new Set(["imported", "model-references", "sources", "inbox", "finals"]);
const files = new Set(["library.json", "trouser-profile.json", "model-reference.png"]);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

async function optional(operation, fallback) {
  try { return await operation; }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    return fallback;
  }
}

async function inventory(root, relative = "") {
  const result = [];
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const name = path.posix.join(relative, entry.name);
    if (entry.isDirectory() && (relative || folders.has(name))) {
      result.push(...await inventory(root, name));
    } else if (entry.isFile() && (relative ? /\.(png|webp|jpe?g|json|sha256)$/i.test(name) : files.has(name))) {
      result.push(name);
    }
  }
  return result;
}

async function replace(file, bytes) {
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(tmp, bytes, { flag: "wx", flush: true });
    // A virtual drive can take a moment to expose the completed write.
    const expected = digest(bytes);
    for (const delay of [0, 250, 1000]) {
      if (delay) await sleep(delay);
      if (digest(await readFile(tmp)) === expected) {
        await rename(tmp, file);
        return;
      }
    }
    throw new Error("Backup verification failed: " + path.basename(file));
  } finally {
    await rm(tmp, { force: true });
  }
}

// Opt-in is local to this data directory, so a test catalog cannot replace a real backup.
export async function backup(dataDir) {
  const target = (await optional(readFile(path.join(dataDir, ".backup-path"), "utf8"), "")).trim();
  if (!target) return null;
  const outside = path.relative(dataDir, target);
  if (!path.isAbsolute(target) || !(outside.startsWith(".." + path.sep) || path.isAbsolute(outside))) {
    throw new Error("Invalid backup path");
  }
  // Never create a missing drive or redirect to another disk.
  if (!(await lstat(target)).isDirectory()) throw new Error("Backup folder unavailable");
  const index = path.join(target, "backup-index.json");
  const previous = JSON.parse(await optional(readFile(index, "utf8"), "{}"));
  const entries = {};
  let copied = 0;
  const names = (await inventory(dataDir)).sort();
  // Publish the catalog last, after the images it references.
  if (names.includes("library.json")) names.push(...names.splice(names.indexOf("library.json"), 1));
  for (const name of names) {
    const source = path.join(dataDir, name);
    const dest = path.join(target, name);
    const local = await lstat(source);
    if (!local.isFile()) throw new Error("Expected regular file");
    const saved = previous.entries?.[name];
    const existing = await optional(lstat(dest), null);
    if (existing && !existing.isFile()) throw new Error("Unexpected backup entry");
    if (saved && local.size === saved.size && local.mtimeMs === saved.modified &&
        existing?.size === local.size && existing.mtimeMs === saved.backupModified) {
      entries[name] = saved;
      continue;
    }
    const bytes = await readFile(source);
    if (name.endsWith(".json")) JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
    if ((await lstat(source)).mtimeMs !== local.mtimeMs) throw new Error("File changed during backup");
    const sha256 = digest(bytes);
    if (!existing || existing.size !== bytes.length || digest(await readFile(dest)) !== sha256) {
      await mkdir(path.dirname(dest), { recursive: true });
      await replace(dest, bytes);
      copied++;
    }
    entries[name] = { size: bytes.length, modified: local.mtimeMs, backupModified: (await lstat(dest)).mtimeMs, sha256 };
  }
  if (JSON.stringify(entries) !== JSON.stringify(previous.entries)) {
    await replace(index, JSON.stringify({ updated: new Date().toISOString(), entries }, null, 2));
  }
  return { copied, total: names.length };
}

// Coalesce rapid saves. No watcher, polling, separate process or scheduled task.
export function backupOnChange(dataDir) {
  let timer;
  let pending = Promise.resolve();
  return () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      pending = pending.then(() => backup(dataDir)).catch(error => {
        console.warn("Wardrobe backup deferred until next open or save:", error.message);
      });
    }, 1000);
  };
}
