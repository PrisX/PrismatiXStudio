// Keeps a project's story-data runtime (src/lib/variables/runtime.ts) in
// step with its Story: before a check, build or Play the bridge writes the
// extension again from the variables the Story declares, their ranges and the
// item catalogue in prismatix.json, and the templates its screens show. A
// project whose screens use none of it (only the engine's own vars.<name>
// paths, or no variable at all) and whose Story shows no notice is left alone; one that does gets the extension written and
// listed in prismatix.json's "extensions". Files are rewritten only when
// their text changes.

import {mkdir, readFile, readdir} from "node:fs/promises";
import path from "node:path";
import {writeAtomic} from "./atomic.ts";
import {readCatalogue, readVariableMeta} from "../src/lib/variables/meta.ts";
import {variableRoot} from "../src/lib/variables/paths.ts";
import {declaredVariables, noticeCommand, storyDataDir, storyDataManifest, storyDataManifestText, storyDataScript, storyDataScriptPath} from "../src/lib/variables/runtime.ts";

async function filesUnder(root: string, folder: string, test: (name: string) => boolean, depth = 4): Promise<string[]> {
  if (depth < 0) return [];
  let entries;
  try {
    entries = await readdir(path.join(root, folder), {withFileTypes: true});
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    const relative = `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      found.push(...await filesUnder(root, relative, test, depth - 1));
    } else if (test(entry.name)) found.push(relative);
  }
  return found;
}

const readText = (file: string) => readFile(file, "utf8").catch(() => null);

/** Every `editor.template` of a Studio layout's nodes. */
export function layoutTemplates(layout: unknown): string[] {
  const found: string[] = [];
  const visit = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const template = (node as {editor?: {template?: unknown}}).editor?.template;
      if (typeof template === "string" && template) found.push(template);
      visit((node as {children?: unknown}).children);
    }
  };
  visit((layout as {nodes?: unknown} | null)?.nodes);
  return found;
}

export interface StoryDataSync {
  /** Whether the project uses the runtime. */
  used: boolean;
  /** Project-relative files written. */
  written: string[];
  /** Used but not in prismatix.json's extensions yet, and left for the caller to add (`list: false`). */
  unlisted?: boolean;
}

/** Writes the runtime when the project uses it (or `force`); see the top of the file. */
export async function syncStoryData(root: string, options: {force?: boolean; list?: boolean} = {}): Promise<StoryDataSync> {
  const projectFile = path.join(root, "prismatix.json");
  const projectText = await readText(projectFile);
  if (projectText === null) return {used: false, written: []};
  let project: Record<string, unknown>;
  try {
    project = JSON.parse(projectText) as Record<string, unknown>;
  } catch {
    return {used: false, written: []};
  }
  const settings = (project.settings && typeof project.settings === "object" ? project.settings : {}) as Record<string, unknown>;
  const meta = readVariableMeta(settings);
  const items = readCatalogue(settings);
  const stories = await Promise.all((await filesUnder(root, "Story", (name) => name.endsWith(".pxstory"))).map((file) => readText(path.join(root, file))));
  const storyTexts = stories.filter((text): text is string => text !== null);
  const screens = await filesUnder(root, "Content/UI", (name) => name.endsWith(".studio.json") || name.endsWith(".tsx"));
  const templates: string[] = [];
  let screensUse = false;
  for (const file of screens) {
    const text = await readText(path.join(root, file));
    if (text === null) continue;
    if (text.includes(`${variableRoot}.`)) screensUse = true;
    if (file.endsWith(".studio.json")) {
      try {
        templates.push(...layoutTemplates(JSON.parse(text)));
      } catch {
        // A layout being written: its templates come with the next sync.
      }
    }
  }
  const extensions = Array.isArray(project.extensions) ? project.extensions.filter((item): item is string => typeof item === "string") : [];
  const listed = extensions.includes(storyDataManifest);
  // Ranges and the catalogue matter only to screens that show them; notices are the engine's (player.variableNotices).
  const used = options.force === true || listed || screensUse ||
    storyTexts.some((text) => text.includes(`[${noticeCommand} `) || text.includes(`[${noticeCommand}]`));
  if (!used) return {used: false, written: []};
  const written: string[] = [];
  const write = async (relative: string, text: string) => {
    const file = path.join(root, relative);
    if (await readText(file) === text) return;
    await writeAtomic(file, text);
    written.push(relative);
  };
  await mkdir(path.join(root, storyDataDir), {recursive: true});
  await write(storyDataManifest, storyDataManifestText());
  await write(storyDataScriptPath, storyDataScript({variables: declaredVariables(storyTexts), meta, items, templates}));
  if (!listed && options.list === false) return {used: true, written, unlisted: true};
  if (!listed) {
    const next = {...project, extensions: [...extensions, storyDataManifest]};
    await writeAtomic(projectFile, `${JSON.stringify(next, null, 2)}\n`);
    written.push("prismatix.json");
  }
  return {used: true, written};
}

/** CLI commands that compile the project, before which the runtime is brought up to date. */
const compiling = new Set(["validate", "build", "run", "dev", "release", "pack", "publish", "test", "ids"]);

export function compilesProject(args: readonly string[]): boolean {
  return args.length > 0 && compiling.has(args[0]!);
}

/** Brings the runtime up to date before a compiling command; never stops the command. */
export async function syncBeforeCommand(projectRoot: string | undefined, args: readonly string[]): Promise<void> {
  if (!projectRoot || !compilesProject(args)) return;
  await syncStoryData(projectRoot).catch((error: unknown) => {
    console.warn("story-data sync failed", error);
  });
}
