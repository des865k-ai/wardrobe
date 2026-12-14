import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { alignFrame, maskedPhoto, modelFile } from "../scripts/photo-fit.mjs";
import { wardrobeImportApi } from "../scripts/import-job-api.mjs";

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
  assert.deepEqual(await (await request("wardrobe")).json(), [{ ...imported, fitConcern: true }]);
  assert.equal((await request(route, "DELETE")).status, 200);
  assert.deepEqual(await (await request("wardrobe")).json(), []);
  assert.deepEqual(await readdir(path.join(root, "imported")), []);
});
