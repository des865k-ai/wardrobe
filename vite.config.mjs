import path from "node:path";
import os from "node:os";
import { wardrobeLan } from "./scripts/lan.mjs";
import { defineConfig, loadEnv } from "vite";
import { wardrobeImportApi } from "./scripts/import-job-api.mjs";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "WARDROBE_");
  const host = "127.0.0.1";
  const dataDir = path.resolve(env.WARDROBE_DATA_DIR || path.join(os.homedir(), "WardrobeData"));
  return {
    esbuild: { jsx: "automatic" },
    optimizeDeps: {
      include: ["react", "react-dom/client"],
    },
    server: {
      host,
      fs: {
        deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/model-references/**", "measurements.json", "model-reference.png", "**/data/**"],
      },
      allowedHosts: ["terminal.local"],
      warmup: {
        clientFiles: ["./src/main.jsx"],
      },
    },
    preview: {
      host,
      port: 4173,
      strictPort: true,
      allowedHosts: ["localhost"],
    },
    plugins: [wardrobeImportApi({ env }), wardrobeLan(dataDir)],
  };
});
