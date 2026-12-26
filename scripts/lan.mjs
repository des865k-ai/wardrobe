import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";

const authenticated = new WeakSet();
export const isLanUser = req => authenticated.has(req);

export function lanHandler(address, port, password, serve) {
  if (!isIPv4(address) || !/^192\.168\./.test(address) || !/^[a-zA-Z0-9_-]{16,}$/.test(password)) {
    throw new Error("Invalid Wardrobe LAN settings");
  }
  const subnet = new BlockList();
  subnet.addSubnet(address, 24, "ipv4");
  const host = address + ":" + port;
  const expected = Buffer.from("Basic " + Buffer.from("wardrobe:" + password).toString("base64"));
  return (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    const ip = req.socket.remoteAddress;
    const origin = "https://" + host;
    if (!isIPv4(ip) || !subnet.check(ip, "ipv4") || req.headers.host !== host ||
        !req.url.startsWith("/") || req.url.startsWith("//") ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (req.headers["sec-fetch-site"] === "cross-site") ||
        (!["GET", "HEAD"].includes(req.method) && req.headers.origin !== origin)) {
      res.writeHead(403).end();
      return;
    }
    const supplied = Buffer.from(req.headers.authorization || "");
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Wardrobe"' }).end();
      return;
    }
    delete req.headers.authorization;
    authenticated.add(req);
    serve(req, res);
  };
}

// Only attach to production preview, never expose Vite's development server.
export function wardrobeLan(dataDir) {
  return {
    name: "wardrobe-lan",
    configurePreviewServer(server) {
      server.httpServer.once("listening", () => {
        const { address, port } = server.httpServer.address();
        if (address !== "127.0.0.1" || port !== 4173) return;
        const dir = path.join(dataDir, "lan");
        const warn = error => console.warn("Wardrobe LAN unavailable:", error.code || error.message);
        try {
          const ip = readFileSync(path.join(dir, "address.txt"), "utf8").trim();
          const password = readFileSync(path.join(dir, "password.txt"), "utf8").trim();
          const pfx = readFileSync(path.join(dir, "server.pfx"));
          const lan = createServer({ pfx, passphrase: password, minVersion: "TLSv1.2" },
            lanHandler(ip, port, password, server.middlewares));
          lan.on("error", warn);
          server.httpServer.once("close", () => lan.close());
          lan.listen(port, ip, () => console.log("Wardrobe LAN: https://" + ip + ":" + port));
        } catch (error) {
          if (error.code !== "ENOENT") warn(error);
        }
      });
    },
  };
}
