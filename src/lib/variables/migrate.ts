// Moving a project made with the Studio's story-data extension onto the
// engine's own variable features (engine acaab5c8). Before, the Studio wrote
// an extension into the project (Extensions/studio/story-data/) that
// published every variable under `ext.vars.<alias>.<field>`, filled in texts
// with variables under `ext.vars.tpl.t<hash>` and gave Story a
// `[notice.show text=…]`, and kept ranges and items in prismatix.json's
// settings. Now:
//
//   ranges            settings["studio.variables"] -> `[var 學力=3 min=0 max=10 clamp]`
//                     (clamp when the start is inside: the Studio kept [set] inside the range)
//   items             settings["studio.items"] -> the game catalog's catalogs.items, and
//                     `catalog=items` on the lists screens show as an inventory
//                     or that the Story adds a catalogued item to
//   notices           `[notice.show text="X" seconds=4]` -> `[notice X duration=4s]`
//   screens           `ext.vars.<alias>.<field>` -> `vars.<name>.<field>`; a meter's
//                     percent (0..100) -> the value with the range's ends; a text
//                     with variables -> the label's own `template`; TSX written again
//   the extension     removed, and its line in prismatix.json's extensions
//
// Pure: the caller reads the files and writes what comes back (one undo step).
// A project that is never opened keeps its extension and works as before.
//
// No React or app imports.

import {parseArgs, tokenize, decodeValue, encodeValue} from "../story/args.ts";
import {generateTsx} from "../screens/generate.ts";
import {record, walk, type JsonValue, type StudioDocument, type StudioNode} from "../screens/model.ts";
import {defaultCatalogue, declarationOptions, legacyItemsKey, legacyVariablesKey, readCatalogues, readLegacyItems, readLegacyRanges, withCatalogueIn} from "./meta.ts";
import {canonicalName} from "./names.ts";
import {legacyVariableRoot, parseVariablePath, variablePath} from "./paths.ts";

export const legacyDir = "Extensions/studio/story-data";
export const legacyManifest = `${legacyDir}/story-data.pxextension`;
export const legacyFiles = [legacyManifest, `${legacyDir}/main.ts`];

export interface MigrationInput {
  /** prismatix.json's text. */
  manifest: string;
  /** Project-relative path and text of each Story file. */
  stories: {path: string; text: string}[];
  /** Each Studio screen layout (`.studio.json`), project-relative, with its text. */
  screens: {path: string; text: string}[];
  /** The game catalog's text (null: none yet) and its project-relative path. */
  game: {path: string; text: string | null};
  /** Which of the extension's files exist. */
  legacy: string[];
}

export interface MigrationResult {
  /** Project-relative files to write (text) or remove (null). */
  files: {path: string; text: string | null}[];
  /** What moved, for the one line the author is told. */
  counts: {ranges: number; items: number; notices: number; screens: number};
}

/** Whether a project still uses the story-data extension (and so is migrated when it opens). */
export function needsMigration(manifest: unknown, legacy: readonly string[]): boolean {
  const extensions = record(manifest)?.extensions;
  const listed = Array.isArray(extensions) && extensions.includes(legacyManifest);
  const settings = record(record(manifest)?.settings);
  return listed || legacy.length > 0 || settings?.[legacyVariablesKey] !== undefined || settings?.[legacyItemsKey] !== undefined;
}

const varLine = /^(\s*)\[var\s+(.*)\]\s*$/u;
const noticeLine = /^(\s*)\[notice\.show(?:\s+(.*))?\]\s*$/u;

function numberText(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

/** A `[notice …]` line for an old `[notice.show text=… seconds=…]`. */
export function noticeFrom(args: string): string | null {
  const parsed = parseArgs(tokenize(args).tokens);
  const textArg = parsed.find((arg) => arg.name === "text") ?? parsed.find((arg) => arg.name === undefined);
  if (!textArg) return null;
  const text = decodeValue(textArg.raw);
  const seconds = Number(decodeValue(parsed.find((arg) => arg.name === "seconds")?.raw ?? ""));
  const plain = text.trim() !== "" && !/[\]="'\\[]/u.test(text) && !/^\s|\s$|\s\s/u.test(text);
  const words = plain ? text : encodeValue(text);
  return `[notice ${words}${Number.isFinite(seconds) && seconds > 0 ? ` duration=${numberText(Math.min(60, seconds))}s` : ""}]`;
}

/** The Story with ranges, catalogues and notices moved onto the engine's own syntax. */
export function migrateStory(text: string, ranges: Record<string, {min?: number; max?: number; clamp?: boolean}>, catalogued: ReadonlySet<string>): {text: string; ranges: number; notices: number} {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  let rangeCount = 0;
  let noticeCount = 0;
  const lines = text.split(/\r?\n/u).map((line) => {
    const notice = noticeLine.exec(line);
    if (notice) {
      const next = noticeFrom(notice[2] ?? "");
      if (next === null) return line;
      noticeCount += 1;
      return `${notice[1]}${next}`;
    }
    const declaration = varLine.exec(line);
    if (!declaration) return line;
    const args = parseArgs(tokenize(declaration[2]!).tokens);
    const pair = args.find((arg) => arg.name !== undefined && !declarationOptions.has(arg.name));
    if (!pair) return line;
    const name = canonicalName(pair.name!);
    const extra: string[] = [];
    const range = ranges[name];
    const has = (option: string) => args.some((arg) => arg.name === option || (option === "clamp" && arg.name === undefined && arg.raw === "clamp"));
    if (range && !has("min") && !has("max")) {
      const start = Number(decodeValue(pair.raw));
      if (Number.isFinite(start)) {
        if (range.min !== undefined) extra.push(`min=${numberText(range.min)}`);
        if (range.max !== undefined) extra.push(`max=${numberText(range.max)}`);
        const inside = (range.min === undefined || start >= range.min) && (range.max === undefined || start <= range.max) && range.min !== undefined && range.max !== undefined && range.min <= range.max;
        if (inside && range.clamp !== false && !has("clamp")) extra.push("clamp");
        if (extra.length > 0) rangeCount += 1;
      }
    }
    if (catalogued.has(name) && !has("catalog") && pair.raw.trim().startsWith("[")) extra.push(`catalog=${defaultCatalogue}`);
    if (extra.length === 0) return line;
    return `${declaration[1]}[var ${declaration[2]!.trim()} ${extra.join(" ")}]`;
  });
  return {text: lines.join(newline), ranges: rangeCount, notices: noticeCount};
}

/** The lists whose items a screen shows, and those the Story adds a catalogued item to. */
function cataloguedLists(stories: readonly string[], screens: readonly StudioDocument[], itemIds: ReadonlySet<string>): Set<string> {
  const found = new Set<string>();
  for (const doc of screens) walk(doc.nodes, (node) => {
    const items = record(node.props.items)?.path;
    const parsed = typeof items === "string" ? parseVariablePath(items) : null;
    if (parsed?.field === "items") found.add(canonicalName(parsed.name));
    if (typeof node.editor?.list === "string") found.add(canonicalName(node.editor.list));
  });
  for (const text of stories) for (const raw of text.split(/\r?\n/u)) {
    const match = /^\s*\[list\.add\s+(.*)\]\s*$/u.exec(raw);
    if (!match) continue;
    const words = parseArgs(tokenize(match[1]!).tokens).filter((arg) => arg.name === undefined).map((arg) => decodeValue(arg.raw));
    if (words.length >= 2 && itemIds.has(words.slice(1).join(" "))) found.add(canonicalName(words[0]!));
  }
  return found;
}

/** The variables a screen shows on a meter (the old extension's percent on a ProgressBar's value). */
function meterVariables(screens: readonly StudioDocument[]): Set<string> {
  const found = new Set<string>();
  for (const doc of screens) walk(doc.nodes, (node) => {
    const value = record(node.props.bind)?.value;
    const path = typeof value === "string" ? value : typeof record(value)?.path === "string" ? record(value)!.path as string : undefined;
    const parsed = path ? parseVariablePath(path) : null;
    if (parsed?.legacy && parsed.field === "percent") found.add(canonicalName(parsed.name));
  });
  return found;
}

/** One binding path moved to the engine's (unchanged when it is not the extension's). */
function movedPath(path: string): string {
  const negated = path.startsWith("!");
  const parsed = parseVariablePath(negated ? path.slice(1) : path);
  if (!parsed?.legacy) return path;
  return `${negated ? "!" : ""}${variablePath(parsed.name, parsed.field)}`;
}

/** A screen layout moved onto the engine's paths; null when nothing in it changes. */
export function migrateScreen(doc: StudioDocument): StudioDocument | null {
  let changed = false;
  const visit = (node: StudioNode): StudioNode => {
    const props = {...node.props};
    const bind = {...(record(props.bind) ?? {})} as Record<string, JsonValue>;
    let touched = false;
    for (const [key, value] of Object.entries(bind)) {
      const path = typeof value === "string" ? value : typeof record(value)?.path === "string" ? record(value)!.path as string : undefined;
      if (!path || !path.startsWith(`${legacyVariableRoot}.`) && !path.startsWith(`!${legacyVariableRoot}.`)) continue;
      touched = true;
      // A text with variables: the label's own template from now on.
      if (path.startsWith(`${legacyVariableRoot}.tpl.`) && key === "text") {
        delete bind[key];
        if (typeof node.editor?.template === "string") props.template = node.editor.template;
        continue;
      }
      const parsed = parseVariablePath(path.replace(/^!/u, ""));
      if (parsed?.field === "percent") {
        const name = canonicalName(parsed.name);
        if (key === "value") {
          // A meter: the value across its range's ends (variable-pieces.ts meterProps); every meter's variable gets a range below.
          bind.value = variablePath(name, "value");
          bind.minimum = variablePath(name, "minimum");
          bind.maximum = variablePath(name, "maximum");
        } else bind[key] = {path: variablePath(name, "percent"), format: {decimals: 0, scale: 100}};
        continue;
      }
      bind[key] = typeof value === "string" ? movedPath(value) : {...record(value)!, path: movedPath(path)} as JsonValue;
    }
    if (touched) props.bind = Object.keys(bind).length > 0 ? bind : undefined as unknown as JsonValue;
    if (props.bind === undefined) delete props.bind;
    for (const key of ["visibleWhen", "enabledWhen"]) {
      const value = props[key];
      if (typeof value === "string" && movedPath(value) !== value) {
        props[key] = movedPath(value);
        touched = true;
      }
    }
    const items = record(props.items);
    if (items && typeof items.path === "string" && movedPath(items.path) !== items.path) {
      props.items = {...items, path: movedPath(items.path)};
      touched = true;
    }
    const editor = node.editor ? {...node.editor} : undefined;
    if (editor?.template !== undefined && typeof props.template === "string") {
      delete editor.template;
      touched = true;
    }
    const children = node.children.map(visit);
    if (children.some((child, index) => child !== node.children[index])) touched = true;
    if (!touched) return node;
    changed = true;
    const next: StudioNode = {...node, props, children};
    if (editor && Object.keys(editor).length > 0) next.editor = editor;
    else delete next.editor;
    return next;
  };
  const nodes = doc.nodes.map(visit);
  return changed ? {...doc, nodes} : null;
}

/** Everything a project needs to leave the story-data extension behind. */
export function migrateProject(input: MigrationInput): MigrationResult {
  const files: MigrationResult["files"] = [];
  const counts = {ranges: 0, items: 0, notices: 0, screens: 0};
  const manifest = JSON.parse(input.manifest) as Record<string, unknown>;
  const settings = {...(record(manifest.settings) ?? {})};
  const ranges = readLegacyRanges(settings);
  const items = readLegacyItems(settings);
  const screens = input.screens.flatMap((screen) => {
    try {
      return [{path: screen.path, doc: JSON.parse(screen.text) as StudioDocument}];
    } catch {
      return [];
    }
  });
  const itemIds = new Set(items.map((item) => item.id));
  const catalogued = items.length > 0 ? cataloguedLists(input.stories.map((story) => story.text), screens.map((screen) => screen.doc), itemIds) : new Set<string>();

  // Story: ranges and catalogues on [var], notices. A meter's number with no range had 0 to 100 (not kept inside it).
  const storyRanges: Record<string, {min?: number; max?: number; clamp?: boolean}> = {...ranges};
  for (const name of meterVariables(screens.map((screen) => screen.doc))) storyRanges[name] ??= {min: 0, max: 100, clamp: false};
  for (const story of input.stories) {
    const moved = migrateStory(story.text, storyRanges, catalogued);
    counts.ranges += moved.ranges;
    counts.notices += moved.notices;
    if (moved.text !== story.text) files.push({path: story.path, text: moved.text});
  }

  // Screens: the engine's paths, and their TSX written again.
  for (const screen of screens) {
    const moved = migrateScreen(screen.doc);
    if (!moved) continue;
    counts.screens += 1;
    files.push({path: screen.path, text: `${JSON.stringify(moved, null, 2)}\n`});
    const tsx = screen.path.replace(/\.studio\.json$/u, ".tsx");
    files.push({path: tsx, text: generateTsx(moved, screen.path.split("/").pop()!).text});
  }

  // Items: the game catalog's catalogue (records already there win).
  if (items.length > 0) {
    let game: unknown = null;
    try {
      game = input.game.text ? JSON.parse(input.game.text) as unknown : null;
    } catch {
      game = null;
    }
    const existing = readCatalogues(game)[defaultCatalogue] ?? [];
    const merged = [...existing, ...items.filter((item) => !existing.some((entry) => entry.id === item.id))];
    counts.items = merged.length - existing.length;
    files.push({path: input.game.path, text: `${JSON.stringify(withCatalogueIn(game, defaultCatalogue, merged), null, 2)}\n`});
    if (typeof manifest.gameCatalog !== "string") manifest.gameCatalog = input.game.path;
  }

  // prismatix.json: the extension's line and the old settings go.
  delete settings[legacyVariablesKey];
  delete settings[legacyItemsKey];
  const next: Record<string, unknown> = {...manifest, settings};
  if (Array.isArray(manifest.extensions)) {
    const extensions = manifest.extensions.filter((item) => item !== legacyManifest);
    if (extensions.length > 0) next.extensions = extensions;
    else delete next.extensions;
  }
  const manifestText = `${JSON.stringify(next, null, 2)}\n`;
  if (manifestText !== input.manifest) files.push({path: "prismatix.json", text: manifestText});
  for (const file of input.legacy) files.push({path: file, text: null});
  return {files, counts};
}
