import { phoneLogin } from "../scripts/phone-login.mjs";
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

test("only same-origin loopback requests can issue a QR code", () => {
  const phone = phoneLogin();
  const local = "127.0.0.1:4173";
  const origin = "https://192.168.1.13:4173";
  function issue(remoteAddress, source) {
    const req = { method: "POST", url: "/api/phone/new", socket: { remoteAddress },
      headers: { host: local, origin: source, "x-wardrobe": "phone" } };
    let status;
    phone.local(req, {
      setHeader() {},
      writeHead(code) { status = code; return this; },
      end(data) { if (data) assert.match(JSON.parse(data).image, /^data:image\/gif;base64,/); },
    }, origin);
    return status;
  }
  assert.equal(issue("192.168.1.14", "http://" + local), 403);
  assert.equal(issue("127.0.0.1", origin), 403);
  assert.equal(issue("127.0.0.1", "http://" + local), 200);
});
