import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import sharp from "sharp";
import { standardGeometry } from "../scripts/standard-cards.mjs";
import { finalInputs } from "../scripts/final-looks.mjs";
import path from "node:path";
import { wardrobeImportApi } from "../scripts/import-job-api.mjs";

async function fixture(t, analyze, generateOutfit) {
  const root = await mkdtemp(path.join(os.tmpdir(), "wardrobe-test-"));
  const plugin = wardrobeImportApi({ analyze, generateOutfit, env: { WARDROBE_DATA_DIR: root } });
  await plugin.configResolved({ root });
  const server = createServer();
  plugin.configurePreviewServer({ middlewares: { use: handler => server.on("request", handler) } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.close();
    await rm(root, { recursive: true, force: true });
  });
  const request = (route, method = "GET", value, headers) => fetch(`http://127.0.0.1:${server.address().port}/api/import/${route}`, {
    method, headers, body: JSON.stringify(value),
  });
  return { request, root };
}

test("Codex inbox requires approval, preserves the original and rejects opaque cards", async t => {
  const { request, root } = await fixture(t);
  const img = sharp({ create: { width: 40, height: 80, channels: 4, background: "navy" } });
  const original = await img.png().toBuffer();
  const input = { imageBase64: original.toString("base64") };
  assert.equal((await request("jobs", "POST", { ...input, mode: "studio" })).status, 400);
  const { id } = await (await request("jobs", "POST", input)).json();
  const dir = path.join(root, "inbox", id);
  const approve = card => request("jobs/" + id + "/approve", "POST", { card });
  const current = async () => (await (await request("jobs")).json())[0].card;
  assert.equal((await approve()).status, 409);
  await writeFile(path.join(dir, "item.json"), JSON.stringify({ name: "Топ", part: "upperbody" }));
  await writeFile(path.join(dir, "card.png"), original);
  assert.equal((await approve(await current())).status, 422);
  const png = await img.extend({ left: 10, right: 10, top: 5, bottom: 5, background: "#00000000" }).png().toBuffer();
  await writeFile(path.join(dir, "card.png"), png);
  assert.deepEqual(await (await request("wardrobe")).json(), []);
  assert.equal((await approve(await current())).status, 201);
  const [item] = await (await request("wardrobe")).json();
  assert.equal(item.name, "Топ");
  const drive = await mkdtemp(path.join(os.tmpdir(), "wardrobe-copy-"));
  t.after(() => rm(drive, { recursive: true, force: true }));
  await writeFile(path.join(root, ".backup-path"), drive);
  const updated = await request("wardrobe/" + item.id + "/fit-concern", "PATCH", {
    details: { name: "Синий топ", part: "upperbody", color: "#012345" }, unworn: true, fitConcern: false,
  });
  assert.equal(updated.status, 200);
  const index = path.join(drive, "backup-index.json");
  for (let i = 0; i < 80; i++) {
    if (await readFile(index).catch(() => null)) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(JSON.parse(await readFile(path.join(drive, "library.json")))[0].name, "Синий топ");
  assert.ok(JSON.parse(await readFile(index)).entries["sources/codex/" + id + "/original.png"]);
  assert.ok(item.standardFit.placement);
  assert.deepEqual(await readFile(path.join(root, "sources", "codex", id, "original.png")), original);
  assert.deepEqual(await (await request("jobs")).json(), []);
  assert.equal((await request("wardrobe/" + item.id, "DELETE")).status, 200);
  assert.deepEqual(await (await request("wardrobe")).json(), []);
});

test("shoe cards locate each foot independently and skip joined silhouettes", async () => {
  const pair = async x => sharp(Buffer.from(
    '<svg width="100" height="40"><rect x="8" y="5" width="42" height="30"/>' +
    '<rect x="' + x + '" y="7" width="30" height="27"/></svg>'
  )).png().toBuffer();
  const target = [200, 801, 70];
  assert.deepEqual((await standardGeometry(await pair(60), target, "shoes")).feet,
    [[8, 5, 42, 30], [60, 7, 30, 27]]);
  assert.equal((await standardGeometry(await pair(50), target, "shoes")).feet, undefined);
});

test("standard placement removes transparent padding without distorting proportions", async () => {
  const bytes = await sharp({ create: { width: 40, height: 80, channels: 4, background: "navy" } })
    .extend({ left: 20, right: 40, top: 10, bottom: 30, background: "#00000000" }).png().toBuffer();
  const { placement, bounds } = await standardGeometry(bytes, [200, 350, 400]);
  assert.deepEqual(bounds, { left: 20, top: 10, width: 40, height: 80 });
  assert.deepEqual(placement, [250, 300, 600]);
  await assert.rejects(standardGeometry(await sharp(bytes).flatten().png().toBuffer(), [0,0,10]), /transparent/);
});

test("finals accept a complete outfit, save the layout locally and expose only the two images", async t => {
  const { request, root } = await fixture(t);
  const layers = ["upperbody", "lowerbody", "shoes"].map(part => ({
    part, unworn: part === "shoes", name: part, id: part, standardFit: { image: "/api/import/library/" + part + ".png" },
  }));
  await writeFile(path.join(root, "library.json"), JSON.stringify(layers));
  const png = await sharp({ create: { width: 24, height: 36, channels: 3, background: "white" } }).png().toBuffer();
  const input = { mode: "codex", garmentIds: layers.map(item => item.id), imageBase64: png.toString("base64") };
  for (const ids of [[], ["upperbody"], ["upperbody", "upperbody"], ["upperbody", "lowerbody", "unknown"]]) {
    assert.equal((await request("finals", "POST", { ...input, garmentIds: ids })).status, 400);
  }
  assert.equal((await request("finals", "POST", { ...input, mode: "studio" })).status, 400);
  const saved = await request("finals", "POST", input);
  assert.equal(saved.status, 201);
  const { id } = await saved.json();
  const savedLook = JSON.parse(await readFile(path.join(root, "finals", id, "look.json")));
  assert.deepEqual(savedLook.fitInstructions.map(i => i.unworn), [false, false, true]);
  const [look] = await (await request("finals")).json();
  assert.equal(look.result, null);
  assert.equal(look.id, id);
  assert.equal((await request("finals/" + id + "/look.json")).status, 404);
  assert.equal((await request("finals/" + id + "/mannequin.png")).status, 200);
  await writeFile(path.join(root, "finals", id, "result.png"), png);
  const [complete] = await (await request("finals")).json();
  assert.ok(complete.result.endsWith("/result.png"));
  assert.equal((await request("finals/" + id + "/result.png")).status, 200);
  for (const layer of layers) await writeFile(path.join(root, "imported", layer.id + ".png"), layer.id);
  const built = await finalInputs({ references: [], prompt: "profile" }, root, layers, png);
  assert.match(built.prompt, /Fill both shoes/);
  assert.match(built.prompt, /Preserve the photographed fit/);
  assert.match(built.prompt, /rolling both long sleeves/);
  assert.match(built.prompt, /opening one real collar button/);
  assert.match(built.prompt, /full tuck/);
  assert.match(built.prompt, /Never use styling to hide/);
  assert.doesNotMatch(built.prompt, /tailor, tuck/);
  assert.deepEqual(built.images.map(file => file.name), ["mannequin.png", "upperbody.png", "lowerbody.png", "shoes.png"]);
  assert.deepEqual(built.images.slice(1).map(file => file.data.toString()), input.garmentIds);
});

test("only a matching front profile is served as the fitting base", async t => {
  const { request, root } = await fixture(t);
  const folder = path.join(root, "model-references");
  await mkdir(folder);
  const image = await sharp({ create: { width: 2, height: 3, channels: 3, background: "grey" } }).png().toBuffer();
  await writeFile(path.join(folder, "front.png"), image);
  assert.equal((await request("fitting-front")).status, 404);
  const { digest } = await import("../scripts/standard-cards.mjs");
  await writeFile(path.join(folder, "fitting-front.sha256"), digest(image));
  assert.deepEqual(Buffer.from(await (await request("fitting-front")).arrayBuffer()), image);
  assert.equal((await request("fitting-side")).status, 404);
  await writeFile(path.join(folder, "front.png"), "changed");
  assert.equal((await request("fitting-front")).status, 404);
});

test("analysis is explicit, sends only the approved reference and blocks duplicate starts", async t => {
  let finish;
  let calls = 0;
  const { request, root } = await fixture(t, async (dir, front) => {
    calls++;
    assert.equal(front, null);
    const bytes = await readFile(path.join(dir, "original.png"));
    await new Promise(resolve => { finish = resolve; });
    return { bytes, metadata: { name: "Топ", part: "upperbody" } };
  });
  const png = await sharp({ create: { width: 40, height: 80, channels: 4, background: "navy" } })
    .extend({ top: 10, bottom: 10, left: 10, right: 10, background: "#00000000" }).png().toBuffer();
  await mkdir(path.join(root, "model-references"));
  await writeFile(path.join(root, "model-references", "front.png"), png);
  const { id } = await (await request("jobs", "POST", { imageBase64: png.toString("base64") })).json();
  const route = "jobs/" + id + "/analyze";
  assert.equal((await request(route, "POST")).status, 403);
  assert.equal(calls, 0);
  const start = () => request(route, "POST", {}, { "x-wardrobe": "analyze" });
  assert.equal((await start()).status, 202);
  assert.equal((await start()).status, 409);
  assert.equal((await request("jobs/" + id, "DELETE")).status, 409);
  assert.equal(calls, 1);
  finish();
  for (let i = 0; i < 100; i++) {
    const [job] = await (await request("jobs")).json();
    if (!job.running) {
      assert.equal(job.metadata.name, "Топ");
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail("Analysis timed out");
});

test("saved looks require a local launch, support retry and preserve the finished image", async t => {
  const png = await sharp({ create: { width: 24, height: 36, channels: 3, background: "white" } }).png().toBuffer();
  const calls = [];
  const { request, root } = await fixture(t, null, async inputs => {
    calls.push(inputs);
    if (calls.length === 1) throw new Error("Retry test");
    return png;
  });
  const layers = ["upperbody", "lowerbody"].map(part => ({
    id: part, name: part, part, standardFit: { image: "/api/import/library/" + part + ".png" },
  }));
  for (const layer of layers) await writeFile(path.join(root, "imported", layer.part + ".png"), png);
  await writeFile(path.join(root, "library.json"), JSON.stringify(layers));
  const folder = path.join(root, "model-references");
  await mkdir(folder);
  await writeFile(path.join(folder, "front.png"), png);
  const { id } = await (await request("finals", "POST", {
    mode: "codex", garmentIds: layers.map(layer => layer.id), imageBase64: png.toString("base64"),
  })).json();
  const route = "finals/" + id + "/generate";
  const launch = () => request(route, "POST", {}, { "x-wardrobe": "analyze" });
  assert.equal((await request(route, "POST")).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await launch()).status, 202);
  const status = async () => (await (await request("finals")).json())[0];
  assert.equal((await status()).error, "Retry test");
  assert.deepEqual(calls[0].images.map(image => image.name), ["mannequin.png", "upperbody.png", "lowerbody.png"]);
  const { digest } = await import("../scripts/standard-cards.mjs");
  await writeFile(path.join(folder, "fitting-front.sha256"), digest(png));
  assert.equal((await launch()).status, 202);
  for (let i = 0; i < 100 && (await status()).running; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.deepEqual(calls[1].images[0].data, png);
  assert.equal(calls[1].images[0].name, "front.png");
  assert.ok((await status()).result);
  assert.equal((await status()).error, undefined);
  assert.equal((await launch()).status, 409);
});
