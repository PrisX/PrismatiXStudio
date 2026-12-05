// Gives bridge tests a settings file of their own (never the real
// ~/.prismatix-studio/settings.json), and a way to trust a temporary project
// so its own CLI is used (bridge/methods.ts locateCli). Import it before any
// bridge module: the settings folder is read when bridge/methods.ts loads.

import {mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";

export const settingsDir = mkdtempSync(path.join(tmpdir(), "studio-test-settings-"));
process.env.PRISMATIX_STUDIO_SETTINGS_DIR = settingsDir;
const file = path.join(settingsDir, "settings.json");

function read(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The author trusted `root`: its own CLI runs (or the Studio's engine, `engine: "bundled"`). */
export function trustProject(root: string, engine: "project" | "bundled" = "project") {
  mkdirSync(settingsDir, {recursive: true});
  const settings = read();
  const entries = Array.isArray(settings.projectTrust) ? settings.projectTrust : [];
  // Keyed as bridge/trust.ts keys it: the folder's real path and its identity on disk.
  const realRoot = realpathSync.native(root).replaceAll("\\", "/");
  const info = statSync(realRoot, {bigint: true});
  const entry = {root: root.replaceAll("\\", "/"), realRoot, id: `${info.birthtimeMs}:${info.ino}`, engine, at: Date.now()};
  writeFileSync(file, JSON.stringify({...settings, projectTrust: [entry, ...entries]}));
}
