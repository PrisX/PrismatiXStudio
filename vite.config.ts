import {readFileSync} from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import {defineConfig} from "vite";

// The bridge (bridge/server.ts) owns the file system, the SDK and the CLI.
// In a browser dev session Vite proxies to it; in Tauri the shell starts it.
const bridgePort = Number(process.env.PRISMATIX_BRIDGE_PORT ?? 47621);
// Extensions name the Studio versions their Studio side supports.
const studioVersion = (JSON.parse(readFileSync(path.resolve(import.meta.dirname, "package.json"), "utf8")) as {version: string}).version;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {__STUDIO_VERSION__: JSON.stringify(studioVersion)},
  resolve: {alias: {"@": path.resolve(import.meta.dirname, "./src")}},
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    proxy: {"/bridge": {target: `http://127.0.0.1:${bridgePort}`, changeOrigin: false}},
    watch: {ignored: ["**/src-tauri/**"]},
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {target: "es2022", chunkSizeWarningLimit: 4000},
});
