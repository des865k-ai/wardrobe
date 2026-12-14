import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import sharp from "sharp";
import { standardGeometry } from "../scripts/standard-cards.mjs";
import { finalInputs } from "../scripts/final-looks.mjs";
import path from "node:path";
import { alignFrame, maskedPhoto, modelFile } from "../scripts/photo-fit.mjs";
import { buildGarmentPrompt, wardrobeImportApi } from "../scripts/import-job-api.mjs";

test("masked areas have no hidden RGB, visible fabric is byte-identical", async () => {
  const rgb = Buffer.from([0,1,2, 105,90,87, 0,1,2, 44,45,46, 0,1,2]);
  const result = maskedPhoto(rgb, [0,255,0,255,0], 5, 1);
  assert.deepEqual(result.box, { left: 1, top: 0, width: 3, height: 1 });
  assert.deepEqual([...await result.image.raw().toBuffer()], [105,90,87,255, 0,0,0,0, 44,45,46,255]);
  assert.equal(maskedPhoto(rgb, [0,0,0,0,0], 5, 1), null);
});

test("items in the same photograph retain their relative size and offsets", () => {
  const layers = [
    { part: "upperbody", box: { left: 10, top: 5, width: 100, height: 150 } },
    { part: "lowerbody", box: { left: 35, top: 130, width: 70, height: 200 } },
    { part: "shoes", box: { left: 20, top: 327, width: 84, height: 60 } },
  ];
  alignFrame(layers);
  assert.deepEqual(layers.map(l => l.placement), [[200,108,300], [220,358,400], [204,752,120]]);
});

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "wardrobe-test-"));
  const plugin = wardrobeImportApi({ env: { WARDROBE_DATA_DIR: root, OPENAI_API_BASE_URL: "http://127.0.0.1:1" } });
  await plugin.configResolved({ root });
  const server = createServer();
  plugin.configurePreviewServer({ middlewares: { use: handler => server.on("request", handler) } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.close();
    await rm(root, { recursive: true, force: true });
  });
  const request = (route, method = "GET", value) => fetch(`http://127.0.0.1:${server.address().port}/api/import/${route}`, {
    method, body: JSON.stringify(value),
  });
  return { request, root };
}

test("missing model never causes an implicit cloud upload", async t => {
  const { request } = await fixture(t);
  assert.equal((await request("jobs", "POST", { imageBase64: "AAAA" })).status, 503);
  assert.deepEqual(await (await request("jobs")).json(), []);
});

test("local photo review, archive, fit feedback and deletion", { skip: !process.env.WARDROBE_TEST_PHOTO }, async t => {
  const { request, root } = await fixture(t);
  await mkdir(path.dirname(modelFile(root)));
  await copyFile(modelFile("data"), modelFile(root));
  const source = await readFile(process.env.WARDROBE_TEST_PHOTO);
  const response = await request("jobs", "POST", { imageBase64: source.toString("base64") });
  assert.equal(response.status, 202);
  const { jobs } = await response.json();
  assert.ok(jobs.length > 0);
  const [job, ...others] = jobs;
  assert.equal(job.stages.garment.status, "review");
  assert.equal(job.stages.modeled.status, "skipped");
  assert.equal(job.internal, undefined);
  assert.equal((await request("assets/" + job.id + "/source.bin")).status, 404);
  assert.equal((await request("jobs/" + job.id + "/stages/garment/regenerate", "POST")).status, 409);
  for (const other of others) await request("jobs/" + other.id + "/stages/garment/reject", "POST");
  const { imported } = await (await request("jobs/" + job.id + "/stages/garment/approve", "POST")).json();
  assert.equal(imported.image, imported.photoFit.image);
  assert.equal(imported.modeledImage, null);
  assert.deepEqual(await readFile(path.join(root, imported.sourceRefs[0].slice(5))), source);
  assert.deepEqual(await readdir(path.join(root, "jobs")), []);
  const route = "wardrobe/" + imported.id;
  assert.equal((await request(route + "/fit-concern", "PATCH", {fitConcern: "yes"})).status, 400);
  assert.equal((await request(route + "/fit-concern", "PATCH", {fitConcern: true})).status, 200);
  assert.equal((await request(route + "/fit-concern", "PATCH", {fitConcern: true, unworn: "yes"})).status, 400);
  assert.equal((await request(route + "/fit-concern", "PATCH", {fitConcern: true, unworn: true})).status, 200);
  assert.deepEqual(await (await request("wardrobe")).json(), [{ ...imported, fitConcern: true, unworn: true }]);
  assert.equal((await request(route, "DELETE")).status, 200);
  assert.deepEqual(await (await request("wardrobe")).json(), []);
  assert.deepEqual(await readdir(path.join(root, "imported")), []);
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
    part, unworn: part === "shoes", name: part, id: part, photoFit: { image: "/api/import/library/" + part + ".png" },
    standardFit: { image: "/api/import/library/illustration.png" },
  }));
  await writeFile(path.join(root, "library.json"), JSON.stringify(layers));
  const png = await sharp({ create: { width: 24, height: 36, channels: 3, background: "white" } }).png().toBuffer();
  const input = { mode: "codex", garmentIds: layers.map(item => item.id), imageBase64: png.toString("base64") };
  for (const ids of [[], ["upperbody"], ["upperbody", "upperbody"], ["upperbody", "lowerbody", "unknown"]]) {
    assert.equal((await request("finals", "POST", { ...input, garmentIds: ids })).status, 400);
  }
  assert.equal((await request("finals", "POST", { ...input, mode: "studio" })).status, 503);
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
  assert.match(buildGarmentPrompt({ part: "upperbody", unworn: true }), /Drape around/);
  assert.doesNotMatch(buildGarmentPrompt({ part: "upperbody" }), /Drape around/);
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
  const { digest } = await import("../scripts/photo-fit.mjs");
  await writeFile(path.join(folder, "fitting-front.sha256"), digest(image));
  assert.deepEqual(Buffer.from(await (await request("fitting-front")).arrayBuffer()), image);
  assert.equal((await request("fitting-side")).status, 404);
  await writeFile(path.join(folder, "front.png"), "changed");
  assert.equal((await request("fitting-front")).status, 404);
});
