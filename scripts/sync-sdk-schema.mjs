// Copies what the Studio takes from the Authoring SDK into the repo. Run it
// after updating the engine:
//   - src/lib/story/sdk-schema.generated.json: the typed Story command schema;
//   - src/lib/story/sdk/: the browser-safe Story syntax module
//     (@prisx/prismatix-authoring-sdk/story-syntax), its built JavaScript and type
//     declarations, which the Studio's Story model is built on; and the
//     binary Runtime IR and source map codec (runtime-binary), which the
//     engine view reads compiled games with; and the diagnostic hint
//     catalogue (diagnostic-hints), so the Studio can tell an engine's
//     fallback hint from one written for the line and keep made-up names
//     out of what it shows; and the staging modules (story-staging,
//     story-music, story-macro-types): positions, transitions, music tracks
//     and typed macro parameters; where the Player puts characters
//     (story-stage-placement), the loop points it plays (audio-loop-points)
//     and the corrected line a hint shows (story-line-hint), all browser-safe;
//     and the names the stock Player knows without a game declaring them
//     (player-builtins: input actions and routes; player-actions: UI actions);
//     and story-labels, the words the SDK gives commands, arguments and
//     values in other languages (`labels`), made here from the schema;
//     and preview-compatibility, which WASM Preview draws which project
//     (checkPreviewContract, the engine-line rule); and story-debug-protocol,
//     the Story debugger's requests, messages and watch expressions; and
//     ui-slots, the stock screens' slots and their names in the editor
//     languages, and extension-data-options, a data field chosen from
//     another file's records (optionsFrom); and
//     runtime-api, the extension script API (ctx members, events) from the
//     engine's runtime-sdk/src/index.ts;
//   - public/rules/: the rule images every Player carries for wipes
//     (Resources/Rules, CC0), shown as thumbnails in the transition picker;
//   - bridge/sdk-preview-compatibility.ts, bridge/sdk-version-range.ts: the
//     same rule for the bridge, from the SDK's TypeScript sources.
//
//   node scripts/sync-sdk-schema.mjs [--engine <PrismatiXEngine root>] [--check]
//   (pnpm sync:sdk)
//
// The engine is found at --engine, PRISMATIX_ENGINE_ROOT, or the sibling
// ../PrismatiXEngine checkout; its SDK must be built
// (pnpm --filter @prisx/prismatix-authoring-sdk run build). --check exits 1 when a
// copy in the repo is out of date instead of writing it.

import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";

const studioRoot = path.resolve(import.meta.dirname, "..");
const output = path.join(studioRoot, "src", "lib", "story", "sdk-schema.generated.json");
const syntaxOutput = path.join(studioRoot, "src", "lib", "story", "sdk");
const argv = process.argv.slice(2);
const option = (name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};

const candidates = [option("engine"), process.env.PRISMATIX_ENGINE_ROOT,
  path.resolve(studioRoot, "..", "PrismatiXEngine")].filter(Boolean);
const engineRoot = candidates.find((candidate) =>
  existsSync(path.join(candidate, "packages", "authoring-sdk", "package.json")));
if (engineRoot === undefined) {
  console.error(`PrismatiXEngine not found (looked in ${candidates.join(", ")}); pass --engine <path>.`);
  process.exit(1);
}
const sdkRoot = path.join(engineRoot, "packages", "authoring-sdk");
const entry = path.join(sdkRoot, "dist", "src", "index.js");
if (!existsSync(entry)) {
  console.error(`The Authoring SDK is not built: run pnpm --filter @prisx/prismatix-authoring-sdk run build in ${engineRoot}.`);
  process.exit(1);
}

const sdk = await import(pathToFileURL(entry).href);
if (typeof sdk.storyCommandSchema !== "function") {
  console.error("This Authoring SDK has no storyCommandSchema; update PrismatiXEngine.");
  process.exit(1);
}
const {version} = JSON.parse(readFileSync(path.join(sdkRoot, "package.json"), "utf8"));

/**
 * The engine this copy comes from, as the Studio's version check
 * (bridge/engine-identity.ts, src/lib/engine-match.ts) compares it: the
 * engine commit, a fingerprint of the SDK modules (the same files and the
 * same hash as engineIdentity's), and the compiled-story format it writes.
 */
const fingerprintFiles = ["story-syntax.js", "runtime-binary.js", "diagnostic-hints.js", "story-staging.js", "story-music.js",
  "story-macro-types.js", "story-stage-placement.js", "audio-loop-points.js", "story-line-hint.js", "story-command-schema.js",
  "player-builtins.js", "player-actions.js"];
function engineOf() {
  const dist = path.join(sdkRoot, "dist", "src");
  const hash = createHash("sha256");
  for (const file of fingerprintFiles) {
    const source = readFileSync(path.join(dist, file), "utf8").replace(/\r\n/gu, "\n").replace(/\n\/\/# sourceMappingURL=.*\n?$/u, "\n");
    hash.update(`${file}\n`).update(source);
  }
  let commit = null;
  try {
    commit = execFileSync("git", ["-C", engineRoot, "rev-parse", "HEAD"], {encoding: "utf8"}).trim();
  } catch {
    // Not a git checkout: the version and the fingerprint still tell.
  }
  const format = /export const runtimeBinaryFormatRevision = (\d+);/u.exec(readFileSync(path.join(dist, "runtime-binary.js"), "utf8"));
  return {version, commit, fingerprint: hash.digest("hex"), contentFormat: format ? Number(format[1]) : null};
}

const generated = {
  $comment: "Generated by scripts/sync-sdk-schema.mjs from @prisx/prismatix-authoring-sdk storyCommandSchema(). Do not edit.",
  sdkVersion: version,
  engine: engineOf(),
  families: sdk.storyCommandFamilies,
  easeNames: sdk.storyEaseNames,
  actorEaseAliases: sdk.storyActorEaseAliases,
  characterPositions: sdk.storyCharacterPositions,
  actorActions: sdk.storyActorActions,
  assetCategories: sdk.storyAssetCategories,
  transitionStyles: sdk.storyTransitionStyles,
  builtinRules: sdk.storyBuiltinRules,
  positionFractions: sdk.storyPositionFractions,
  macroParameterTypes: sdk.storyMacroParameterTypes,
  commands: sdk.storyCommandSchema(),
};

/** The modules the Studio vendors; each comes with every file it imports. */
const vendoredEntries = ["story-syntax.js", "runtime-binary.js", "diagnostic-hints.js",
  "story-staging.js", "story-music.js", "story-macro-types.js", "story-stage-placement.js",
  "audio-loop-points.js", "story-line-hint.js", "player-builtins.js", "player-actions.js", "preview-compatibility.js",
  "story-debug-protocol.js", "ui-slots.js", "extension-data-options.js"];

/** The built-in rule images, copied as they are (Resources/Rules in the engine). */
const rulesSource = path.join(engineRoot, "Resources", "Rules");
const rulesOutput = path.join(studioRoot, "public", "rules");
const ruleFiles = () => (sdk.storyBuiltinRules ?? []).map((name) => [`${name}.png`, path.join(rulesSource, `${name}.png`)])
  .filter(([, source]) => existsSync(source));

/**
 * A declaration file's type-only imports of SDK files that are not vendored
 * (runtime-binary.d.ts takes its documents' types from types.js, the whole
 * SDK's types), replaced by the declarations they name, copied from there.
 */
function inlineTypeImports(declaration, dist, vendored) {
  return declaration.replace(/^import type \{([^}]+)\} from "\.\/([^"]+\.js)";\n/gmu, (line, names, file) => {
    if (vendored.has(file)) return line;
    const source = readFileSync(path.join(dist, file.replace(/\.js$/u, ".d.ts")), "utf8").replace(/\r\n/gu, "\n");
    // A type alias ends at its first ";" that is not inside one of its braces.
    const declared = (name) => new RegExp(`^export (?:interface ${name} \\{[\\s\\S]*?^\\}|type ${name}\\b(?:[^;]|;(?=\\n[ \\t}]))*;)$`, "mu").exec(source)?.[0];
    const blocks = new Map();
    const pending = names.split(",").map((name) => name.trim()).filter(Boolean);
    while (pending.length > 0) {
      const name = pending.shift();
      if (blocks.has(name)) continue;
      const block = declared(name);
      if (block === undefined) throw new Error(`${file} declares no ${name}`);
      blocks.set(name, block);
      // The SDK's own types it refers to.
      for (const match of block.matchAll(/\b([A-Z][A-Za-z0-9]*)\b/gu))
        if (match[1] !== name && !blocks.has(match[1]) && declared(match[1]) !== undefined) pending.push(match[1]);
    }
    return `${[...blocks.values()].reverse().join("\n")}\n`;
  });
}

/** The vendored modules and every file they import, as they go into src/lib/story/sdk/. */
function syntaxFiles(sdkDirectory = sdkRoot, sdkVersion = version) {
  const dist = path.join(sdkDirectory, "dist", "src");
  if (!vendoredEntries.every((file) => existsSync(path.join(dist, file)))) return undefined;
  const header = (file) => `// Generated by scripts/sync-sdk-schema.mjs from @prisx/prismatix-authoring-sdk ${sdkVersion}` +
    ` (dist/src/${file}). Do not edit.\n`;
  const strip = (text) => text.replace(/\n\/\/# sourceMappingURL=.*\n?$/u, "\n");
  const files = new Map();
  const declarations = [];
  const pending = [...vendoredEntries];
  while (pending.length > 0) {
    const file = pending.pop();
    if (files.has(file)) continue;
    const source = readFileSync(path.join(dist, file), "utf8").replace(/\r\n/gu, "\n");
    for (const match of source.matchAll(/from "\.\/([^"]+\.js)"/gu)) pending.push(match[1]);
    files.set(file, header(file) + strip(source));
    const declaration = file.replace(/\.js$/u, ".d.ts");
    declarations.push([declaration, strip(readFileSync(path.join(dist, declaration), "utf8").replace(/\r\n/gu, "\n"))]);
  }
  const vendored = new Set(files.keys());
  for (const [declaration, text] of declarations) files.set(declaration, header(declaration) + inlineTypeImports(text, dist, vendored));
  return files;
}

const text = `${JSON.stringify(generated, null, 2)}\n`;
const syntax = syntaxFiles();
if (syntax === undefined) {
  console.error(`This Authoring SDK lacks one of ${vendoredEntries.join(", ")}; update PrismatiXEngine.`);
  process.exit(1);
}
// The engine this copy comes from, for the Studio's version check (src/lib/engine-match.ts).
const identityHeader = `// Generated by scripts/sync-sdk-schema.mjs from @prisx/prismatix-authoring-sdk ${version} (the engine it came from). Do not edit.\n`;
syntax.set("engine-identity.js", `${identityHeader}export const builtForEngine = ${JSON.stringify(generated.engine, null, 2)};\n`);
syntax.set("engine-identity.d.ts", `${identityHeader}export declare const builtForEngine: {\n` +
  "  readonly version: string;\n  readonly commit: string | null;\n  readonly fingerprint: string;\n  readonly contentFormat: number | null;\n};\n");
// The words the SDK gives commands, arguments and values in four languages (`labels`): the names the
// Story editor shows; its own table (src/lib/i18n/messages/story.ts) keeps a word only where these have none.
const labelsOf = (item) => (item && typeof item === "object" && item.labels && typeof item.labels === "object" ? item.labels : undefined);
const valueLabelsOf = (kind) => (kind?.type === "enum" && kind.labels && typeof kind.labels === "object" ? kind.labels : undefined);
function labelEntries(parameters) {
  const entries = {};
  for (const parameter of parameters) {
    const label = labelsOf(parameter);
    const values = valueLabelsOf(parameter.kind);
    if (label || values) entries[parameter.name] = {...(label ? {label} : {}), ...(values ? {values} : {})};
  }
  return entries;
}
const commandLabels = {};
for (const command of generated.commands) {
  const label = labelsOf(command);
  const params = labelEntries(command.parameters ?? []);
  if (label || Object.keys(params).length > 0) commandLabels[command.name] = {...(label ? {label} : {}), ...(Object.keys(params).length > 0 ? {params} : {})};
}
const lineOptionLabels = labelEntries((sdk.storyLineOptions ?? []).map((option) => ({...option, kind: option.kind})));
const labelsHeader = `// Generated by scripts/sync-sdk-schema.mjs from @prisx/prismatix-authoring-sdk ${version} (storyCommandSchema() and storyLineOptions labels). Do not edit.\n`;
syntax.set("story-labels.js", `${labelsHeader}export const storyCommandLabels = ${JSON.stringify(commandLabels, null, 2)};\n` +
  `export const storyLineOptionLabels = ${JSON.stringify(lineOptionLabels, null, 2)};\n`);
syntax.set("story-labels.d.ts", `${labelsHeader}export type StoryLabels = Readonly<Record<string, string>>;\n` +
  "export interface StoryParameterLabels {\n  readonly label?: StoryLabels;\n  readonly values?: Readonly<Record<string, StoryLabels>>;\n}\n" +
  "export interface StoryCommandLabels {\n  readonly label?: StoryLabels;\n  readonly params?: Readonly<Record<string, StoryParameterLabels>>;\n}\n" +
  "export declare const storyCommandLabels: Readonly<Record<string, StoryCommandLabels>>;\n" +
  "export declare const storyLineOptionLabels: Readonly<Record<string, StoryParameterLabels>>;\n");
/**
 * The item fields of the Player's lists the engine's build accepts in a
 * screen (validatePlayerUiContract: PXBUILD1102 for any other): each field
 * the Studio offers is tried in a one-node screen, so a field the Player
 * publishes before the build knows it (saveLoad.slots' isQuick, isAuto and
 * groupLabel at engine 4957698a) is not offered, and the preset looks use it
 * once a newer engine accepts it.
 */
const itemFieldCandidates = {
  "saveLoad.slots": ["key", "number", "argument", "image", "occupied", "title", "subtitle", "comment", "pending", "enabled",
    "date", "chapter", "line", "speaker", "group", "isQuick", "isAuto", "groupLabel"],
  "gallery.items": ["key", "title", "image", "enabled", "locked"],
  "backlog.entries": ["key", "speaker", "text", "voice", "choice"],
  "dialogue.choices": ["key", "text", "rect", "enabled", "disabled", "reason"],
};
const acceptedItemFields = {};
for (const [list, fields] of Object.entries(itemFieldCandidates)) {
  acceptedItemFields[list] = typeof sdk.validatePlayerUiContract !== "function" ? fields : fields.filter((field) => {
    const screen = {nodes: [{id: "list", itemSource: {path: list}}, {id: "field", parentId: "list", bindings: {text: {path: `item.${field}`}}}]};
    const found = sdk.validatePlayerUiContract({uiEntryPoints: {probe: "probe.pxui"}}, new Map([["probe.pxui", screen]]));
    return !found.some((item) => item.code === "PXBUILD1102");
  });
}
const itemFieldsHeader = `// Generated by scripts/sync-sdk-schema.mjs from @prisx/prismatix-authoring-sdk ${version} (validatePlayerUiContract). Do not edit.\n`;
syntax.set("player-item-fields.js", `${itemFieldsHeader}/** The item fields of the Player's lists a screen may bind (the build refuses others, PXBUILD1102). */\n` +
  `export const playerItemFields = ${JSON.stringify(acceptedItemFields, null, 2)};\n`);
syntax.set("player-item-fields.d.ts", `${itemFieldsHeader}export declare const playerItemFields: Readonly<Record<string, readonly string[]>>;\n`);

/**
 * The extension script API (runtime-sdk/src/index.ts): every member of
 * PrismatiXContext (`ctx.ui.notify(...)`) with its signature and the first
 * paragraph of its documentation, and every event of EngineEventMap
 * (`ctx.events.on("state.restored", ...)`). The extension editor's
 * completions, hover help and snippets read it, so a new engine API shows
 * up after sync:sdk.
 */
function runtimeApi() {
  const file = path.join(engineRoot, "runtime-sdk", "src", "index.ts");
  if (!existsSync(file)) return {members: [], events: []};
  const lines = readFileSync(file, "utf8").replace(/\r\n/gu, "\n").split("\n");
  const firstParagraph = (doc) => doc.split(/\n\s*\n/u)[0].replace(/\s+/gu, " ").trim();
  const docOf = (block) => firstParagraph(block.map((line) => line.replace(/^\s*\/\*\*\s?|\s*\*\/\s*$|^\s*\*\s?/gu, "")).join("\n"));
  const body = (start) => {
    const opened = lines.findIndex((line) => line.startsWith(start));
    if (opened < 0) return [];
    const result = [];
    for (let index = opened + 1; index < lines.length && lines[index] !== "}"; index += 1) result.push(lines[index]);
    return result;
  };
  const members = [];
  let doc = [];
  let inDoc = false;
  let group = null;
  let pending = null;
  for (const line of body("export interface PrismatiXContext {")) {
    const trimmed = line.trim();
    if (pending) {
      pending.text += ` ${trimmed}`;
      if (/;\s*$/u.test(trimmed)) {
        members.push({...pending.member, signature: pending.text.replace(/;\s*$/u, "").replace(/\s+/gu, " ").replace(/\(\s+/gu, "(").replace(/,\s*\)/gu, ")")});
        pending = null;
      }
      continue;
    }
    if (trimmed.startsWith("/**")) {
      inDoc = !trimmed.endsWith("*/");
      doc = [trimmed];
      continue;
    }
    if (inDoc) {
      doc.push(trimmed);
      if (trimmed.endsWith("*/")) inDoc = false;
      continue;
    }
    const opening = /^ {2}readonly (\w+): \{$/u.exec(line);
    if (opening) {
      group = opening[1];
      members.push({path: `ctx.${group}`, kind: "group", signature: "", doc: docOf(doc)});
      doc = [];
      continue;
    }
    if (/^ {2}\};?$/u.test(line)) {
      group = null;
      continue;
    }
    const plain = /^ {2}readonly (\w+): ([^;]+);$/u.exec(line);
    if (plain && !group) {
      members.push({path: `ctx.${plain[1]}`, kind: "value", signature: `${plain[1]}: ${plain[2]}`, doc: docOf(doc)});
      doc = [];
      continue;
    }
    const method = /^ {4}(\w+)(?:<[^(]*>)?\(/u.exec(line);
    if (method && group) {
      const member = {path: `ctx.${group}.${method[1]}`, kind: "method", doc: docOf(doc)};
      doc = [];
      if (/;\s*$/u.test(trimmed)) members.push({...member, signature: trimmed.replace(/;\s*$/u, "")});
      else pending = {member, text: trimmed};
      continue;
    }
    doc = [];
  }
  const events = [];
  doc = [];
  inDoc = false;
  for (const line of body("export interface EngineEventMap {")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("/**")) {
      inDoc = !trimmed.endsWith("*/");
      doc = [trimmed];
      continue;
    }
    if (inDoc) {
      doc.push(trimmed);
      if (trimmed.endsWith("*/")) inDoc = false;
      continue;
    }
    const event = /^ {2}"([^"]+)": (.+);$/u.exec(line);
    if (event) events.push({name: event[1], payload: event[2], doc: docOf(doc)});
    doc = [];
  }
  return {members, events};
}
const api = runtimeApi();
const apiHeader = `// Generated by scripts/sync-sdk-schema.mjs from the engine's runtime-sdk/src/index.ts (PrismatiXContext, EngineEventMap). Do not edit.\n`;
syntax.set("runtime-api.js", `${apiHeader}/** The extension script API: ctx members with their signatures and documentation, and the engine's events. */\n` +
  `export const runtimeApi = ${JSON.stringify(api, null, 2)};\n`);
syntax.set("runtime-api.d.ts", `${apiHeader}export interface RuntimeApiMember {path: string; kind: "group" | "value" | "method"; signature: string; doc: string}\n` +
  `export interface RuntimeApiEvent {name: string; payload: string; doc: string}\n` +
  `export declare const runtimeApi: {readonly members: readonly RuntimeApiMember[]; readonly events: readonly RuntimeApiEvent[]};\n`);

/**
 * The bridge's copy of the WASM Preview's version rule (bridge/ ships as
 * TypeScript files of its own, without src/): the SDK's TypeScript sources
 * of previewCompatibility() and checkPreviewContract(), and the SemVer
 * functions they use.
 */
const bridgeOutput = path.join(studioRoot, "bridge");
function bridgeFiles() {
  const source = (file) => readFileSync(path.join(sdkRoot, "src", file), "utf8").replace(/\r\n/gu, "\n");
  const header = (file) => `// Generated by scripts/sync-sdk-schema.mjs from @prisx/prismatix-authoring-sdk ${version} (src/${file}). Do not edit.\n`;
  const compatibility = source("preview-compatibility.ts").replace('from "./version-range.js";', 'from "./sdk-version-range.ts";');
  if (!compatibility.includes('from "./sdk-version-range.ts";')) throw new Error("preview-compatibility.ts no longer imports version-range.js");
  return new Map([
    ["sdk-version-range.ts", header("version-range.ts") + source("version-range.ts")],
    ["sdk-preview-compatibility.ts", header("preview-compatibility.ts") + compatibility],
  ]);
}
const bridge = bridgeFiles();
const relative = (file) => path.relative(studioRoot, file);
const vendored = existsSync(syntaxOutput) ? readdirSync(syntaxOutput).sort() : [];

if (argv.includes("--check")) {
  const stale = [];
  const current = existsSync(output) ? readFileSync(output, "utf8") : "";
  if (current.replaceAll("\r\n", "\n") !== text) stale.push(relative(output));
  for (const [file, content] of syntax) {
    const target = path.join(syntaxOutput, file);
    if (!existsSync(target) || readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== content) stale.push(relative(target));
  }
  for (const file of vendored) if (!syntax.has(file)) stale.push(relative(path.join(syntaxOutput, file)));
  for (const [file, source] of ruleFiles()) {
    const target = path.join(rulesOutput, file);
    if (!existsSync(target) || !readFileSync(target).equals(readFileSync(source))) stale.push(relative(target));
  }
  for (const [file, content] of bridge) {
    const target = path.join(bridgeOutput, file);
    if (!existsSync(target) || readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== content) stale.push(relative(target));
  }
  if (stale.length > 0) {
    console.error(`Out of date (run node scripts/sync-sdk-schema.mjs): ${stale.join(", ")}`);
    process.exit(1);
  }
  console.log(`The SDK schema and Story syntax copies are up to date (SDK ${version}).`);
} else {
  writeFileSync(output, text);
  mkdirSync(syntaxOutput, {recursive: true});
  for (const file of vendored) if (!syntax.has(file)) rmSync(path.join(syntaxOutput, file));
  for (const [file, content] of syntax) writeFileSync(path.join(syntaxOutput, file), content);
  mkdirSync(rulesOutput, {recursive: true});
  for (const [file, source] of ruleFiles()) writeFileSync(path.join(rulesOutput, file), readFileSync(source));
  for (const [file, content] of bridge) writeFileSync(path.join(bridgeOutput, file), content);
  console.log(`Wrote ${relative(output)}: ${generated.commands.length} commands, and ${relative(syntaxOutput)}: ` +
    `${syntax.size} files, from SDK ${version} (${engineRoot}).`);
}
