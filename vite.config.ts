import {execSync} from "node:child_process";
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

// The build id About shows: PRISMATIX_BUILD_ID when CI sets one, else the
// commit (with "+" when the working tree had changes), else "dev".
function buildId(): string {
  if (process.env.PRISMATIX_BUILD_ID) return process.env.PRISMATIX_BUILD_ID;
  try {
    const commit = execSync("git rev-parse --short=10 HEAD", {cwd: import.meta.dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]}).trim();
    const dirty = execSync("git status --porcelain --untracked-files=no", {cwd: import.meta.dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]}).trim() !== "";
    return `${commit}${dirty ? "+" : ""}`;
  } catch {
    return "dev";
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {__STUDIO_VERSION__: JSON.stringify(studioVersion), __STUDIO_BUILD__: JSON.stringify(buildId())},
  resolve: {alias: {"@": path.resolve(import.meta.dirname, "./src")}},
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    proxy: {"/bridge": {target: `http://127.0.0.1:${bridgePort}`, changeOrigin: false}},
    // Tests, their fixtures and the bridge are not part of the page: a change there (a test run, a
    // scanner touching a fixture) must never reach the dev page's watcher.
    watch: {ignored: ["**/src-tauri/**", "**/tests/**", "**/bridge/**"]},
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {target: "es2022", chunkSizeWarningLimit: 4000},
});
