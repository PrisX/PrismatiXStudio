// Bundles the parts of the official MCP TypeScript SDK the bridge uses
// (bridge/mcp-sdk.ts) into bridge/vendor/mcp-sdk.mjs: the desktop app ships
// the bridge's .ts files without node_modules. Run by `pnpm build`; the
// bundle is not committed (.gitignore). Rolldown comes with Vite.
//   node scripts/bundle-mcp-sdk.mjs [--quiet]

import {mkdirSync, rmSync, statSync, writeFileSync} from "node:fs";
import {createRequire} from "node:module";
import path from "node:path";
import {pathToFileURL} from "node:url";

const studio = path.resolve(import.meta.dirname, "..");
const quiet = process.argv.includes("--quiet");
const vendor = path.join(studio, "bridge", "vendor");
const entry = path.join(vendor, ".entry.mjs");
const output = path.join(vendor, "mcp-sdk.mjs");
mkdirSync(vendor, {recursive: true});
writeFileSync(entry, [
  "export {McpServer, createMcpHandler, fromJsonSchema} from \"@modelcontextprotocol/server\";",
  "export {serveStdio, StdioServerTransport} from \"@modelcontextprotocol/server/stdio\";",
  "",
].join("\n"));
// Rolldown is Vite's own bundler: found through Vite, not a dependency of its own.
const fromVite = createRequire(createRequire(path.join(studio, "package.json")).resolve("vite/package.json"));
const {build} = await import(pathToFileURL(fromVite.resolve("rolldown")).href);
await build({
  input: entry,
  cwd: studio,
  platform: "node",
  logLevel: quiet ? "silent" : "warn",
  output: {file: output, format: "esm", minify: false, codeSplitting: false},
});
rmSync(entry, {force: true});
if (!quiet) console.log(`bridge/vendor/mcp-sdk.mjs: ${Math.round(statSync(output).size / 1024)} KB`);
