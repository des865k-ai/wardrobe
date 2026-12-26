import { randomBytes } from "node:crypto";
import qrcode from "qrcode-generator";

const lifetime = 120_000;
const sessionSeconds = 7 * 24 * 60 * 60;
const cookie = "__Host-Wardrobe=";
const secret = () => randomBytes(24).toString("base64url");

const landing = `<!doctype html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Вход в Wardrobe</title>
<style>body{margin:12vh auto;padding:24px;max-width:420px;background:#fcfcfa;color:#254e3c;font:18px/1.5 system-ui}</style>
<h1>Wardrobe</h1><p>Выполняется вход…</p>
<script>
const code = location.hash.slice(1);
history.replaceState(null, "", "/pair");
fetch("/pair", { method: "POST", headers: { "X-Wardrobe-Code": code } })
  .then(response => {
    if (!response.ok) throw Error();
    location.replace("/");
  }).catch(() => {
    document.querySelector("p").textContent = "Вход не выполнен. Откройте новый QR-код на компьютере и отсканируйте его ещё раз.";
  });
</script></html>`;

export function phoneLogin(now = Date.now) {
  const sessions = new Map();
  let ticket;
  function issue(origin) {
    ticket = { code: secret(), id: secret(), expires: now() + lifetime };
    const qr = qrcode(0, "M");
    qr.addData(origin + "/pair#" + ticket.code);
    qr.make();
    return { image: qr.createDataURL(7, 28), id: ticket.id, expires: ticket.expires };
  }

  function redeem(code) {
    if (!ticket || !code || ticket.code !== code || ticket.expires <= now()) return null;
    ticket.code = null;
    const token = secret();
    for (const [key, expiry] of sessions) if (expiry <= now()) sessions.delete(key);
    if (sessions.size >= 12) sessions.delete(sessions.keys().next().value);
    sessions.set(token, now() + sessionSeconds * 1000);
    return cookie + token + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + sessionSeconds;
  }

  function authorized(header = "") {
    const value = header.split(/;\s*/).find(item => item.startsWith(cookie));
    return !!value && sessions.get(value.slice(cookie.length)) > now();
  }

  function local(req, res, origin) {
    res.setHeader("Cache-Control", "no-store");
    const host = req.headers.host;
    if (req.socket.remoteAddress !== "127.0.0.1" || !["127.0.0.1:4173", "localhost:4173"].includes(host) ||
        req.method !== "POST" || req.headers.origin !== "http://" + host ||
        req.headers["x-wardrobe"] !== "phone") {
      return res.writeHead(403).end();
    }
    if (!origin) return res.writeHead(503).end();
    const action = req.url.split("/").at(-1);
    const id = req.headers["x-ticket"];
    let result;
    if (action === "new") result = issue(origin);
    else if (action === "revoke") {
      sessions.clear();
      ticket = null;
      result = { state: "revoked" };
    } else {
      if (action === "cancel" && ticket?.id === id) ticket = null;
      result = { state: !ticket || ticket.id !== id || ticket.expires <= now() ? "expired" :
        ticket.code ? "waiting" : "connected" };
    }
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
  }

  function pair(req, res) {
    if (req.method === "GET") {
      res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'");
      return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(landing);
    }
    const session = req.method === "POST" && redeem(req.headers["x-wardrobe-code"]);
    if (!session) return res.writeHead(403).end();
    res.writeHead(204, { "Set-Cookie": session }).end();
  }

  return { local, pair, authorized };
}
