import test from "node:test";
import assert from "node:assert/strict";
import { lanHandler, isLanUser } from "../scripts/lan.mjs";

test("LAN requires credentials, current subnet, matching host and same-origin writes", () => {
  const pass = "abc1234567890123456";
  const auth = "Basic " + Buffer.from("wardrobe:" + pass).toString("base64");
  const host = "192.168.1.13:4173";
  const serve = lanHandler("192.168.1.13", 4173, pass, req => {
    assert.ok(isLanUser(req));
    assert.equal(req.headers.authorization, undefined);
    return 200;
  });
  function request(headers = {}, method = "GET", remoteAddress = "192.168.1.44") {
    const req = { url: "/api/import/wardrobe", method, socket: { remoteAddress }, headers: { host, ...headers } };
    let status;
    const res = { setHeader() {}, writeHead(code) { status = code; return this; }, end() {} };
    serve(req, res);
    return status || (isLanUser(req) ? 200 : 500);
  }
  assert.equal(request(), 401);
  assert.equal(request({ authorization: "Basic invalid" }), 401);
  assert.equal(request({ authorization: auth }), 200);
  assert.equal(request({ authorization: auth, host: "other" }), 403);
  assert.equal(request({ authorization: auth }, "GET", "192.168.2.3"), 403);
  assert.equal(request({ authorization: auth }, "POST"), 403);
  assert.equal(request({ authorization: auth, origin: "https://other" }, "DELETE"), 403);
  assert.equal(request({ authorization: auth, origin: "https://" + host }, "POST"), 200);
});
