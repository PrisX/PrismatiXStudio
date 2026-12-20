// The tools an AI assistant calls (bridge/mcp-tools.ts describes them), run
// in the Studio's page with the operations its own interface uses. Every
// argument is untrusted: types and sizes are checked here again, paths are
// confined to the open project (paths.ts), and nothing runs a command or
// reads outside the project. A refusal is an McpToolError with a code the
// assistant can act on.

import {fs} from "@/lib/host/bridge";
import {t, translate, type Locale} from "@/lib/i18n";
import {assistant as messages} from "@/lib/i18n/messages/assistant";
import {story as storyMessages, commandHint, commandLabel, paramLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {useNav} from "@/lib/nav";
import {buildTrace, type StoryboardSource} from "@/lib/play/storyboard";
import {historyStep, addFileAction} from "@/lib/project/history";
import {loadTexts} from "@/lib/project/load-texts";
import {loadJson, useProject} from "@/lib/project/store";
import {codeRuns} from "@/lib/project/trust";
import {mediaKind} from "@/lib/assets/classify";
import {changeCharacter, createCharacter, syncManifest} from "@/lib/cast/edit";
import {updateNameStyle} from "@/lib/cast/name-style";
import {setDefault} from "@/lib/cast/character";
import {loadInstalled, packages} from "@/lib/extensions/packages";
import {readPhone, phoneFile} from "@/lib/packs/phone";
import {readTips, tipsFile} from "@/lib/packs/tips";
import {schemaProblems} from "@/lib/packs/schema-form";
import type {ExtensionData, ExtensionManifest} from "@/lib/extensions/manifest";
import {useScreenContract} from "@/lib/screens/client";
import {fieldsFor, variablePath} from "@/lib/variables/paths";
import {setIn} from "@/lib/project-settings/manifest";
import {listScreens} from "@/lib/screens/files";
import {isStudioDocument, nodeName, nodeTypes, type StudioDocument, type StudioNode} from "@/lib/screens/model";
import {addNodes, remove as removeNodes, reparent, setProps} from "@/lib/screens/ops";
import {resolveScene as resolveLayout} from "@/lib/screens/resolve";
import {createNode} from "@/lib/screens/library";
import {bandInsertIndex, derivedRole, layerRoot, roleBand} from "@/lib/screens/layer-roles";
import {addToPlace, serializeStudio, tsxFor, writeStudioScreen, type PlaceControl} from "@/lib/screens/project";
import {placeLabel, placeNames, placesOf, projectSlots, slotLocale, splitSlot, stockUiSlots} from "@/lib/screens/ui-slots";
import {parseCondition, writeCondition} from "@/lib/screens/conditions";
import {studioPathFor} from "@/lib/screens/files";
import {storyFacts} from "@/lib/story/analyze";
import {cameraMoves, depthNames, depthRange, movesTakingWho} from "@/lib/story/camera-depth";
import {allCommandSpecs, commandSpec, stagePositions, type CommandSpec, type ParamSpec} from "@/lib/story/catalog";
import {performanceLabel, pickWords, stockPerformanceNames, usePerformances} from "@/lib/story/performances";
import {storyCommandLabels} from "@/lib/story/sdk/story-labels.js";
import {parseMap, serializeMap} from "@/lib/story/map-choice";
import type {CharacterDocument} from "@/lib/project/types";
import {askAuthor} from "./ask";
import {recordChange, pendingChanges, type AiBatch} from "./changes";
import {toolError} from "./errors";
import {l10nStatus} from "@/lib/l10n/engine";
import {voiceCheck} from "@/lib/voice/engine";
import {renderFrame} from "./frame";
import {confinedPath} from "./paths";
import {problemsOf, localeOf} from "./problems";
import {editorProbes} from "./probes";
import {revisionOf} from "./revision";
import {checkScene, editStory, readStory, resolveScene, sceneText} from "./story-tools";

export interface ToolContext {
  batch: AiBatch;
  tool: string;
  client: {key: string; name: string};
}

export interface ToolResult {
  structured?: unknown;
  text?: string;
  image?: {data: string; mimeType: string};
}

type Args = Record<string, unknown>;
type Handler = (args: Args, context: ToolContext) => Promise<ToolResult>;

const project = () => {
  const state = useProject.getState();
  if (!state.root) toolError("no-project", "No project is open in PrismatiX Studio.");
  return state;
};

// Context ---------------------------------------------------------------------------

async function studioContext(): Promise<ToolResult> {
  const state = project();
  const selection = editorProbes.selection?.() ?? null;
  let selected: Record<string, unknown> | null = null;
  if (selection) {
    const text = state.documents[selection.path]?.text ?? "";
    const lines = text.split(/\r?\n/u).slice(selection.firstLine - 1, Math.min(selection.lastLine, selection.firstLine + 59));
    const scene = state.scenes.find((item) => item.path === selection.path);
    selected = {scene: scene?.id ?? state.rel(selection.path), file: state.rel(selection.path), firstLine: selection.firstLine, lastLine: selection.lastLine, text: lines.join("\n"), revision: revisionOf(text)};
  }
  const nav = useNav.getState();
  const counts = state.diagnostics.reduce<{errors: number; warnings: number}>((sum, item) => {
    if (item.severity === "error") sum.errors += 1;
    else if (item.severity === "warning") sum.warnings += 1;
    return sum;
  }, {errors: 0, warnings: 0});
  const screenOpen = (await import("@/lib/screens/editor")).useScreenEditor.getState().path;
  return {
    structured: {
      project: {
        name: state.manifest?.name ?? null,
        defaultLocale: state.manifest?.defaultLocale ?? null,
        locales: state.locales,
        resolution: state.manifest?.resolution ?? null,
        scenes: state.scenes.length,
        characters: state.characters.length,
        codeAllowed: codeRuns(),
      },
      workspace: nav.workspace,
      story: selected,
      screen: nav.workspace === "screens" && screenOpen ? state.rel(screenOpen) : null,
      problems: {...counts, checked: state.validation.state === "done"},
      pendingChanges: pendingChanges().slice(-20).map((change) => ({summary: change.summary, at: new Date(change.at).toISOString()})),
    },
  };
}

// Structure ---------------------------------------------------------------------------

interface StructureArgs {
  include?: unknown;
  assetKind?: unknown;
  assetFolder?: unknown;
  limit?: unknown;
}

async function projectStructure(args: StructureArgs): Promise<ToolResult> {
  const state = project();
  const all = ["scenes", "labels", "characters", "variables", "assets", "packs", "screens", "settings"];
  const include = new Set(Array.isArray(args.include) ? (args.include as unknown[]).filter((item): item is string => typeof item === "string" && all.includes(item)) : all.filter((item) => item !== "assets"));
  const out: Record<string, unknown> = {};
  const index = state.storyIndex;
  const chapterOf = (id: string) => index?.chapters.find((chapter) => chapter.scenes.includes(id));
  if (include.has("scenes") || include.has("labels") || include.has("variables")) {
    await loadTexts(state.scenes.map((scene) => scene.path).filter(Boolean));
  }
  const texts = useProject.getState().documents;
  if (include.has("scenes")) {
    out.entryScene = index?.entryScene ?? null;
    out.chapters = (index?.chapters ?? []).map((chapter) => ({id: chapter.id, title: chapter.title, scenes: chapter.scenes}));
    out.scenes = state.scenes.map((scene) => ({
      id: scene.id, title: scene.title ?? null, chapter: chapterOf(scene.id)?.id ?? null, file: scene.path ? state.rel(scene.path) : null,
      lines: texts[scene.path]?.text.split(/\r?\n/u).length ?? null,
      translations: Object.keys(scene.sources ?? {}),
    }));
  }
  if (include.has("labels") || include.has("variables")) {
    const labels: Record<string, {name: string; line: number}[]> = {};
    const variables: {name: string; scene: string; line: number}[] = [];
    for (const scene of state.scenes) {
      const text = texts[scene.path]?.text;
      if (text === undefined) continue;
      const {facts} = storyFacts(scene.path, text);
      labels[scene.id] = facts.labels.filter((label) => !label.name.startsWith("px")).map((label) => ({name: label.name, line: label.line}));
      for (const variable of facts.variables) variables.push({name: variable.name, scene: scene.id, line: variable.line});
    }
    if (include.has("labels")) out.labels = labels;
    if (include.has("variables")) {
      const scan = await import("@/workspaces/story/scan").then((module) => module.scanProject()).catch(() => null);
      out.variables = scan ? scan.variables.map((variable) => ({name: variable.name, type: variable.type, value: variable.value, scene: variable.sceneId, line: variable.line})) : variables;
    }
  }
  if (include.has("characters")) {
    out.characters = state.characters.map((character) => ({
      alias: character.alias,
      displayName: character.displayName,
      file: state.rel(character.path),
      color: character.doc?.nameStyle?.color ?? character.doc?.nameColor ?? null,
      defaultExpression: character.doc?.defaultExpressionId ?? null,
      expressions: (character.doc?.expressions ?? []).map((expression) => ({name: expression.name, aliases: expression.aliases, image: expression.assetPath ?? null})),
      ...(character.error ? {problem: character.error} : {}),
    }));
  }
  if (include.has("assets")) {
    const limit = Math.max(1, Math.min(2000, Number.isInteger(args.limit) ? args.limit as number : 300));
    const folder = typeof args.assetFolder === "string" ? args.assetFolder.replace(/\\/gu, "/").replace(/^\/+|\/+$/gu, "") : "";
    const assets = state.files
      .filter((file) => file.kind === "file" && !state.rel(file.path).split("/").some((part) => part.startsWith(".") || part === "node_modules"))
      .map((file) => ({path: state.rel(file.path), kind: mediaKind(file.name), size: file.size}))
      .filter((file) => file.kind !== "other" || /^Assets\//u.test(file.path))
      .filter((file) => !args.assetKind || file.kind === args.assetKind)
      .filter((file) => !folder || file.path.startsWith(`${folder}/`));
    out.assets = assets.slice(0, limit);
    out.assetCount = assets.length;
  }
  if (include.has("packs")) {
    const installed = await loadInstalled(state.root!).catch(() => []);
    out.packs = installed === "paused" ? {paused: "The author has not allowed this project's code to run, so its packs are not listed."} :
      installed.map((item) => ({id: item.id, version: item.version, commands: item.commands}));
  }
  if (include.has("screens")) {
    out.screens = listScreens(state.root!, state.manifest, state.files).map((entry) => ({key: entry.key, route: entry.route ?? null, file: entry.source, layout: entry.hasStudio, exists: entry.exists}));
  }
  if (include.has("settings")) {
    const manifest = state.manifest ?? {};
    out.settings = {name: manifest.name ?? null, defaultLocale: manifest.defaultLocale ?? null, supportedLocales: manifest.supportedLocales ?? [], resolution: manifest.resolution ?? null, settings: manifest.settings ?? {}};
  }
  return {structured: out};
}

// Commands -------------------------------------------------------------------------------

function kindOut(param: ParamSpec): Record<string, unknown> {
  const kind = param.kind;
  switch (kind.type) {
    case "asset": return {kind: "asset", category: kind.category, ...(kind.builtins ? {builtins: kind.builtins} : {})};
    case "enum": return {kind: "enum", values: kind.values};
    case "position": return {kind: "position", values: stagePositions};
    case "duration": return {kind: "duration", unit: "a time such as 400ms or 1.5s", ...(kind.minMs !== undefined ? {minMs: kind.minMs} : {}), ...(kind.maxMs !== undefined ? {maxMs: kind.maxMs} : {})};
    case "number": return {kind: "number", ...(kind.min !== undefined ? {min: kind.min} : {}), ...(kind.max !== undefined ? {max: kind.max} : {}), ...(kind.unit ? {unit: kind.unit} : {})};
    case "integer": return {kind: "integer", ...(kind.min !== undefined ? {min: kind.min} : {}), ...(kind.max !== undefined ? {max: kind.max} : {})};
    case "color": return {kind: "color", format: kind.format === "rgba" ? "[r,g,b,a]" : kind.alpha ? "#RRGGBBAA" : "#RRGGBB"};
    case "resource": return {kind: "file", extensions: kind.extensions};
    case "variable": return {kind: "variable", ...(kind.varType ? {type: kind.varType} : {})};
    case "options": return {kind: "options"};
    case "label": return {kind: "label", format: "a label of this scene, or \"scene:label\""};
    case "character": return {kind: "character", format: "a character's alias", ...(kind.targets ? {alsoAccepts: kind.targets} : {})};
    case "depth": return {kind: "depth", values: depthNames, min: depthRange.min, max: depthRange.max,
      format: `${Object.keys(depthNames).join(", ")} (distances from the camera; the characters stand at 0) or a number from ${depthRange.min} to ${depthRange.max}${param.name === "focus" ? "; or who to focus on (a character's alias, bg)" : ""}`};
    case "performance": return {kind: "performance", format: "a performance's name from list_performances; its own parameters are further arguments by name"};
    default: return {kind: kind.type};
  }
}

/** What a model needs to know to write these commands right (the engine refuses the rest). */
const commandNotes: Record<string, string> = {
  camera: `Either a named move (move: ${cameraMoves.join(", ")}; with target and amount 0..4; rack-focus needs target; only ${[...movesTakingWho].join(" and ")} take target) or values (x, y, zoom, rotate -360..360, focus, blur 0..1, sway 0..1), never both in one line. Example: [camera push-in koharu 1s].`,
  depth: "Needs target (who it places) or image=, and value. Nothing moves until the camera does. Example: [depth bg far].",
  perform: "name is a performance from list_performances; give its parameters by name in args (who is written as the second word when it is the first parameter). Example: [perform reveal shirone].",
};

function specLabel(spec: CommandSpec, locale: Locale): string {
  const tr = (key: StoryKey, values?: Record<string, string | number>) => translate(storyMessages, locale, key, values);
  const own = spec.labels ? (spec.labels as Record<string, string>)[locale] ?? (spec.labels as Record<string, string>).en : undefined;
  return own ?? spec.label ?? commandLabel(tr, spec.name);
}

async function listCommands(args: {command?: unknown; language?: unknown}): Promise<ToolResult> {
  project();
  const locale = localeOf(args.language);
  const tr = (key: StoryKey, values?: Record<string, string | number>) => translate(storyMessages, locale, key, values);
  if (typeof args.command === "string" && args.command.trim()) {
    const spec = commandSpec(args.command.trim());
    if (!spec) toolError("unknown-command", `No command ${args.command}. Call list_commands without \`command\` for the list.`);
    return {structured: {
      command: spec!.name,
      label: specLabel(spec!, locale),
      family: spec!.category,
      description: spec!.description ?? commandHint(tr, spec!.name) ?? null,
      source: spec!.macro ? "author" : spec!.extension ? "pack" : "built-in",
      ...(spec!.block ? {block: spec!.block} : {}),
      ...(commandNotes[spec!.name] ? {note: commandNotes[spec!.name]} : {}),
      example: `[${spec!.name}${spec!.params.filter((param) => param.required).map((param) => (param.positional !== undefined ? ` <${param.name}>` : ` ${param.name}=<value>`)).join("")}]`,
      params: spec!.params.map((param) => ({
        name: param.name,
        label: paramLabel(tr, param.name, spec!.name),
        ...kindOut(param),
        required: param.required === true,
        ...(param.defaultValue !== undefined ? {default: param.defaultValue} : {}),
        ...(param.positional !== undefined ? {writtenWithoutName: true, position: param.positional} : {}),
        ...(param.advanced ? {advanced: true} : {}),
        ...(param.description ? {description: param.description} : {}),
      })),
      ...(spec!.result ? {result: {type: spec!.result, how: "give `result`: the name of a Story variable of that type, to keep what the command gives"}} : {}),
      ...(spec!.previewSkipped ? {skippedInPreview: spec!.previewSkipped.effect ?? true} : {}),
    }};
  }
  return {structured: {commands: allCommandSpecs().filter((spec) => !spec.hidden).map((spec) => ({
    name: spec.name,
    label: specLabel(spec, locale),
    family: spec.category,
    description: spec.description ?? commandHint(tr, spec.name) ?? null,
    source: spec.macro ? "author" : spec.extension ? "pack" : "built-in",
    params: spec.params.filter((param) => !param.advanced).map((param) => param.name),
  }))}};
}

// Performances ------------------------------------------------------------------------------

const performanceProblemCodes = new Set(["PXSTORY1450", "PXBUILD1122", "PXBUILD1123"]);

/**
 * The performances a [perform] can play (engine 3072e160): the stock ones and
 * the project's .pxperform files, as the project's SDK lists them (bridge
 * story.performances), with what is wrong in the performance files.
 */
async function listPerformancesTool(args: Args): Promise<ToolResult> {
  const state = project();
  const locale = localeOf(args.language);
  const listed = codeRuns() ? await usePerformances.getState().load().then(() => usePerformances.getState(), () => usePerformances.getState()) : null;
  if (!listed || listed.status !== "ready") {
    const words = storyCommandLabels.perform?.params?.name?.values ?? {};
    return {structured: {
      parametersKnown: false,
      note: !listed || listed.status === "no-sdk"
        ? "The author has not allowed this project's code to run, so only the stock performances' names are known, not their parameters or the project's own performances."
        : "The engine could not list the performances (it may be missing); only the stock names are known, not their parameters.",
      performances: stockPerformanceNames.map((name) => ({name, label: pickWords(words[name], locale) ?? name, source: "built-in"})),
    }};
  }
  const fileProblems = [
    ...listed.problems.map((problem) => ({...problem, file: problem.path ? state.abs(problem.path) : undefined,
      line: (problem as {span?: {start?: {line?: number}}}).span?.start?.line})),
    ...state.diagnostics.filter((item) => item.code !== undefined && performanceProblemCodes.has(item.code) && !listed.problems.some((problem) => problem.code === item.code && problem.message === item.message)),
  ];
  return {structured: {
    parametersKnown: true,
    performances: listed.performances.map((performance) => ({
      name: performance.name,
      label: performanceLabel(performance, locale),
      description: pickWords(performance.description, locale) ?? null,
      source: performance.origin ? "project" : "built-in",
      ...(performance.origin ? {file: performance.origin.replace(/\\/gu, "/")} : {}),
      lengthMs: performance.length,
      steps: performance.steps.length,
      parameters: performance.parameters.map((parameter) => ({
        name: parameter.name,
        kind: parameter.kind,
        label: pickWords(parameter.labels, locale) ?? parameter.name,
        required: parameter.default === undefined,
        ...(parameter.default !== undefined ? {default: parameter.default} : {}),
      })),
      example: `[perform ${performance.name}${performance.parameters.filter((parameter) => parameter.default === undefined)
        .map((parameter, index) => (index === 0 && parameter.name === "who" && performance.parameters[0] === parameter ? " koharu" : ` ${parameter.name}=…`)).join("")}]`,
    })),
    files: listed.files.map((file) => ({file: file.path, exists: file.exists})),
    problems: problemsOf(fileProblems, locale),
    how: "Add one with edit_story: a command item {name: \"perform\", args: {name, <its parameters by name>, wait?}}. wait=false lets the Story go on once the last step has started.",
  }};
}

// Scenes -----------------------------------------------------------------------------------

async function createSceneTool(args: Args, context: ToolContext): Promise<ToolResult> {
  const state = project();
  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(id)) toolError("bad-request", "`id` must start with a letter and hold letters, digits, _ or - only.");
  if (state.scenes.some((scene) => scene.id === id)) toolError("exists", `A scene ${id} exists already.`);
  const chapter = typeof args.chapter === "string" ? args.chapter : null;
  if (chapter && !state.storyIndex?.chapters.some((item) => item.id === chapter)) toolError("unknown-chapter", `No chapter ${chapter}.`);
  const before = new Set(state.files.map((file) => file.path));
  const indexPath = state.storyIndex ? state.abs(state.manifest?.storyIndex ?? "Story/story.pxindex") : null;
  const indexBefore = indexPath ? state.documents[indexPath]?.text ?? await fs.read(indexPath).catch(() => null) : null;
  const manifestBefore = state.manifestPath ? await state.loadText(state.manifestPath).catch(() => null) : null;
  const {createScene} = await import("@/workspaces/flow/actions");
  const done = await createScene({id, title: typeof args.title === "string" ? args.title : "", chapterId: chapter, after: typeof args.after === "string" ? args.after : null, quiet: true});
  if (!done) toolError("failed", `The scene ${id} could not be created.`);
  const after = useProject.getState();
  const scene = after.scenes.find((item) => item.id === id);
  const created = after.files.filter((file) => file.kind === "file" && !before.has(file.path));
  const files: {path: string; before: string | null; after: string}[] = [];
  for (const file of created) files.push({path: file.path, before: null, after: await after.loadText(file.path).catch(() => "")});
  if (indexPath && indexBefore !== null) files.push({path: indexPath, before: indexBefore, after: await after.loadText(indexPath).catch(() => indexBefore)});
  if (after.manifestPath && manifestBefore !== null) {
    const manifestAfter = await after.loadText(after.manifestPath).catch(() => manifestBefore);
    if (manifestAfter !== manifestBefore) files.push({path: after.manifestPath, before: manifestBefore, after: manifestAfter});
  }
  recordChange({batch: context.batch.id, tool: context.tool, client: context.client.name, kind: "file", scope: "flow", summary: t(messages, "change.scene", {id}), files});
  return {structured: {scene: id, file: scene?.path ? after.rel(scene.path) : null, revision: scene?.path ? revisionOf(await sceneText({path: scene.path, rel: after.rel(scene.path), id})) : null}};
}

// Characters ---------------------------------------------------------------------------------

async function editCharacter(args: Args, context: ToolContext): Promise<ToolResult> {
  const state = project();
  const alias = typeof args.alias === "string" ? args.alias.trim() : "";
  if (!/^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/u.test(alias)) toolError("bad-request", "`alias` must hold letters, digits, _ or - only.");
  let character = state.characters.find((item) => item.alias === alias || item.doc?.aliases.includes(alias));
  const files: {path: string; before: string | null; after: string}[] = [];
  // The project file lists the characters (a new one, a new display name): a revert puts it back too.
  // Read from disk: `prismatix add character` writes it outside the page.
  await state.saveAll();
  const manifestBefore = state.manifestPath ? await fs.read(state.manifestPath).catch(() => null) : null;
  if (args.create === true) {
    if (character) toolError("exists", `A character ${alias} exists already.`);
    const displayName = typeof args.displayName === "string" && args.displayName.trim() ? args.displayName.trim() : alias;
    const path = await createCharacter({alias, displayName});
    character = useProject.getState().characters.find((item) => item.path === path);
    files.push({path, before: null, after: await useProject.getState().loadText(path)});
  }
  if (!character) toolError("unknown-character", `No character ${alias}. get_project_structure lists the characters.`);
  const path = character!.path;
  const before = await useProject.getState().loadText(path);
  const images: {name: string; image: string}[] = [];
  for (const item of Array.isArray(args.addExpressions) ? args.addExpressions as {name?: unknown; image?: unknown}[] : []) {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!name) toolError("bad-request", "Each expression needs a name.");
    const absolute = await confinedPath(item.image, {mustExist: true});
    if (!/\.(?:png|webp|jpe?g|pxportrait)$/iu.test(absolute)) toolError("bad-path", `${String(item.image)} is not an image.`);
    images.push({name, image: useProject.getState().rel(absolute)});
  }
  const color = typeof args.color === "string" ? args.color : undefined;
  if (color !== undefined && !/^#[0-9A-Fa-f]{6}$/u.test(color)) toolError("bad-request", "`color` must be #RRGGBB.");
  let updated: CharacterDocument | null = null;
  await changeCharacter(path, (doc) => {
    let next: CharacterDocument = {...doc};
    if (typeof args.displayName === "string" && args.displayName.trim() && args.create !== true) next.displayName = args.displayName.trim();
    if (color) next = updateNameStyle(next, {color: color.toUpperCase()});
    for (const item of images) {
      if (next.expressions.some((expression) => expression.name === item.name)) toolError("exists", `${alias} has an expression ${item.name} already.`);
      next = {...next, expressions: [...next.expressions, {name: item.name, aliases: [], assetPath: item.image}]};
    }
    if (typeof args.defaultExpression === "string") {
      const index = next.expressions.findIndex((expression) => expression.name === args.defaultExpression || expression.aliases.includes(args.defaultExpression as string));
      if (index < 0) toolError("unknown-expression", `${alias} has no expression ${args.defaultExpression}.`);
      next = setDefault(next, index);
    }
    updated = next;
    return next;
  }, {immediate: true});
  if (updated) await syncManifest(path, updated);
  const after = await useProject.getState().loadText(path);
  if (args.create !== true && after !== before) files.push({path, before, after});
  else if (args.create === true && files[0]) files[0].after = after;
  if (state.manifestPath && manifestBefore !== null) {
    await useProject.getState().saveAll();
    const manifestAfter = await fs.read(state.manifestPath).catch(() => manifestBefore);
    if (manifestAfter !== manifestBefore) files.push({path: state.manifestPath, before: manifestBefore, after: manifestAfter});
  }
  if (files.length > 0) recordChange({batch: context.batch.id, tool: context.tool, client: context.client.name, kind: "file", scope: "cast", summary: t(messages, "change.character", {alias}), files});
  return {structured: {alias, file: useProject.getState().rel(path), expressions: (updated as CharacterDocument | null)?.expressions.map((expression) => expression.name) ?? []}};
}

// Screens ----------------------------------------------------------------------------------

function screenEntry(key: unknown) {
  const state = project();
  if (typeof key !== "string" || !key.trim()) toolError("bad-request", "`screen` is required.");
  const entry = listScreens(state.root!, state.manifest, state.files).find((item) => item.key === key || item.route === key);
  if (!entry || !entry.exists) toolError("unknown-screen", `No screen ${String(key)}; read_screen without arguments lists them.`);
  if (!entry!.hasStudio) toolError("code-screen", `The screen ${String(key)} is written as code; the Studio can lay out only screens made in it.`);
  return entry!;
}

async function layoutOf(studioPath: string): Promise<{doc: StudioDocument; text: string}> {
  const text = await useProject.getState().loadText(studioPath);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    toolError("invalid", "The screen's layout file is not valid JSON.");
  }
  if (!isStudioDocument(parsed)) toolError("invalid", "The screen's layout file is not a Studio layout.");
  return {doc: parsed as StudioDocument, text};
}

function nodeOut(node: StudioNode): Record<string, unknown> {
  return {id: node.id, type: node.type, name: nodeName(node), props: node.props, ...(node.editor?.locked ? {locked: true} : {}), ...(node.children.length ? {children: node.children.map(nodeOut)} : {})};
}

async function readScreen(args: Args): Promise<ToolResult> {
  const state = project();
  if (args.screen === undefined) {
    return {structured: {
      screens: listScreens(state.root!, state.manifest, state.files).map((entry) => ({key: entry.key, route: entry.route ?? null, file: entry.source, layout: entry.hasStudio, exists: entry.exists, ...(entry.slot ? {place: entry.slot} : {})})),
      places: await placeList(localeOf(args.language)),
    }};
  }
  const entry = screenEntry(args.screen);
  const {doc, text} = await layoutOf(entry.studioPath);
  return {structured: {screen: entry.key, file: state.rel(entry.studioPath), revision: revisionOf(text), size: {width: doc.scene.width, height: doc.scene.height}, nodeTypes, nodes: doc.nodes.map(nodeOut), data: await screenData()}};
}

/**
 * What a screen can show and test (a node's `bind`, `visibleWhen`,
 * `enabledWhen`, a list's `items.path`, a label's `template` "{name}"): the
 * Story variables by name with each field the engine publishes for them,
 * what the project's extensions publish (manifest uiData) with their words,
 * and the Player's own data.
 */
async function screenData(): Promise<Record<string, unknown>> {
  const state = project();
  const scan = await import("@/workspaces/story/scan").then((module) => module.scanProject()).catch(() => null);
  await useScreenContract.getState().load(state.root!).catch(() => undefined);
  const contract = useScreenContract.getState().contract;
  const extension = contract.extensionData ?? {};
  return {
    variables: (scan?.variables ?? []).map((variable) => {
      const ranged = variable.meta?.min !== undefined && variable.meta?.max !== undefined;
      return {name: variable.name, type: variable.type, paths: Object.fromEntries(fieldsFor(variable.type, ranged).map((field) => [field, variablePath(variable.name, field)]))};
    }),
    extensions: Object.entries(extension).map(([path, item]) => ({path, type: item.type, ...(item.fields ? {fields: item.fields} : {}), ...(item.description ? {description: item.description} : {}), extension: item.extension})),
    player: contract.dataPaths.filter((path) => !path.startsWith("vars.") && !extension[path]),
    how: "A condition (visibleWhen, enabledWhen) is a path that is true or false (put ! in front for \"not\"), or a comparison of a number path with a number or another path: \"vars.coins >= 10\", \"vars.coins >= vars.price\" (==, !=, <, <=, >, >=). A label shows words and values with `template`, for example \"HP {HP}/{HP.maximum}\".",
  };
}

async function editScreen(args: Args, context: ToolContext): Promise<ToolResult> {
  const entry = screenEntry(args.screen);
  const {doc, text} = await layoutOf(entry.studioPath);
  if (args.revision !== revisionOf(text)) toolError("conflict", "The screen changed since you read it. Read it again and redo the change.", {revision: revisionOf(text)});
  if (!Array.isArray(args.operations) || args.operations.length === 0) toolError("bad-request", "`operations` must list at least one change.");
  let next = doc;
  const touched = new Set<string>();
  const added: string[] = [];
  const known = (id: unknown, op: number): string => {
    if (typeof id !== "string" || !resolveLayout(next, {mock: null}).byId.has(id)) toolError("unknown-node", `Operation ${op + 1}: no node ${String(id)} in the screen.`);
    return id as string;
  };
  (args.operations as Args[]).forEach((operation, op) => {
    const layout = resolveLayout(next, {mock: null});
    switch (operation?.op) {
      case "set": {
        const id = known(operation.node, op);
        const props = operation.props && typeof operation.props === "object" && !Array.isArray(operation.props) ? operation.props as Record<string, unknown> : toolError("bad-request", `Operation ${op + 1}: \`props\` is required.`);
        if (JSON.stringify(props).length > 200_000) toolError("bad-request", "`props` is too large.");
        next = setProps(next, [id], (current) => {
          const merged: Record<string, unknown> = {...current};
          for (const [key, value] of Object.entries(props)) {
            if (value === null) delete merged[key];
            // A condition as the engine reads it: a path, !path, or a comparison (written the canonical way).
            else if ((key === "visibleWhen" || key === "enabledWhen") && typeof value === "string") {
              const parsed = parseCondition(value);
              if (!parsed) toolError("bad-request", `Operation ${op + 1}: ${key} "${value}" is not a condition. Write a path (vars.met), !path, or a comparison with a number or another path (vars.coins >= 10, vars.coins >= vars.price).`);
              merged[key] = writeCondition(parsed!);
            }
            else merged[key] = value;
          }
          return merged as typeof current;
        });
        touched.add(id);
        break;
      }
      case "add": {
        if (typeof operation.type !== "string" || !(nodeTypes as readonly string[]).includes(operation.type)) toolError("bad-request", `Operation ${op + 1}: \`type\` must be one of ${nodeTypes.join(", ")}.`);
        // "The screen" is its layer root when it has one (a node beside the root would leave the layers).
        const root = layerRoot(next)?.id ?? null;
        const parent = operation.parent === undefined ? root : known(operation.parent, op);
        const node = createNode(operation.type as StudioNode["type"], "en");
        if (operation.props && typeof operation.props === "object") node.props = {...node.props, ...(operation.props as Record<string, unknown>)} as typeof node.props;
        // As the Screens editor adds a layer: at the top of its band, under any dialog, not over every layer.
        const index = Number.isInteger(operation.index) ? operation.index as number : parent === root ? bandInsertIndex(next, roleBand(derivedRole(node, next), node, next)) : undefined;
        const result = addNodes(next, layout, parent, [node], undefined, index);
        next = result.document;
        for (const id of result.ids) {
          touched.add(id);
          added.push(id);
        }
        break;
      }
      case "remove": {
        const ids = Array.isArray(operation.nodes) ? (operation.nodes as unknown[]).map((id) => known(id, op)) : [known(operation.node, op)];
        next = removeNodes(next, layout, ids);
        break;
      }
      case "move": {
        const id = known(operation.node, op);
        const parent = operation.parent === undefined ? null : known(operation.parent, op);
        next = reparent(next, layout, [id], parent, Number.isInteger(operation.index) ? operation.index as number : undefined);
        touched.add(id);
        break;
      }
      default:
        toolError("bad-request", `Operation ${op + 1}: op must be set, add, remove or move.`);
    }
  });
  const store = useProject.getState();
  const tsxPath = tsxFor(entry.studioPath);
  const tsxBefore = store.documents[tsxPath]?.text ?? await store.loadText(tsxPath).catch(() => null);
  const label = t(messages, "change.screen", {screen: entry.key});
  let written: {studio: string; tsx: string} | null = null;
  await historyStep("screens", label, () => {
    written = writeStudioScreen(entry.studioPath, next);
  });
  const done = written as {studio: string; tsx: string} | null;
  recordChange({
    batch: context.batch.id, tool: context.tool, client: context.client.name, kind: "file", scope: "screens", summary: label,
    files: [{path: entry.studioPath, before: text, after: done?.studio ?? serializeStudio(next)}, ...(done ? [{path: tsxPath, before: tsxBefore, after: done.tsx}] : [])],
    nodes: {path: entry.studioPath, ids: [...touched]},
  });
  return {structured: {screen: entry.key, revision: revisionOf(done?.studio ?? serializeStudio(next)), added}};
}

// Places (uiSlots) -------------------------------------------------------------------------

/**
 * Every place a control can go: the stock screens' four (quick menu, HUD
 * corner, title menu, settings extra) and the places the project's own
 * screens mark (a node named slot:<place>), with the screens that fill each.
 */
async function placeList(locale: Locale): Promise<Record<string, unknown>[]> {
  const state = project();
  const entries = listScreens(state.root!, state.manifest, state.files);
  const routes = [...new Set([...stockUiSlots.map((item) => item.route), ...entries.filter((entry) => entry.route && !entry.pack && entry.hasStudio && entry.exists).map((entry) => entry.route!)])];
  const own = projectSlots(state.manifest);
  const names = placeNames(state.manifest);
  const out: Record<string, unknown>[] = [];
  for (const route of routes) {
    const host = entries.find((entry) => entry.route === route && !entry.pack);
    const doc = host?.hasStudio && host.exists ? await layoutOf(host.studioPath).then((result) => result.doc).catch(() => null) : null;
    for (const place of placesOf(route, doc)) {
      out.push({
        place: place.slot, name: placeLabel(place.slot, slotLocale(locale), names), screen: host?.key ?? route,
        filledBy: own.filter((item) => item.slot === place.slot).map((item) => entries.find((entry) => entry.slot === item.slot && entry.source === item.screen)?.key).filter(Boolean),
      });
    }
  }
  return out;
}

const placeControls: readonly PlaceControl[] = ["button", "text", "meter", "picture"];

async function addPlaceControl(args: Args, context: ToolContext): Promise<ToolResult> {
  const state = project();
  const locale = localeOf(args.language);
  const places = await placeList(locale);
  const place = places.find((item) => item.place === args.place);
  if (!place) toolError("unknown-place", `No place ${String(args.place)}; read_screen without arguments lists them.`, {places: places.map((item) => item.place)});
  if (!placeControls.includes(args.control as PlaceControl)) toolError("bad-request", `\`control\` must be one of ${placeControls.join(", ")}.`);
  const slot = args.place as string;
  // What the add writes: the host screen (the place made visible), the place's own screen, the project's uiSlots.
  const route = splitSlot(slot)?.route;
  const host = route ? state.manifest?.uiEntryPoints?.[route] : undefined;
  const hostStudio = host ? studioPathFor(state.abs(host)) : null;
  const read = (path: string | null) => path ? state.loadText(path).catch(() => null) : Promise.resolve(null);
  const hostTsx = hostStudio ? tsxFor(hostStudio) : null;
  const hostBefore = await read(hostStudio);
  const hostTsxBefore = await read(hostTsx);
  const manifestBefore = state.manifestPath ? await fs.read(state.manifestPath).catch(() => null) : null;
  const existing = projectSlots(state.manifest).find((item) => item.slot === slot);
  const slotBefore = existing ? await read(studioPathFor(state.abs(existing.screen))) : null;
  const tsxBefore = existing ? await read(state.abs(existing.screen)) : null;
  const added = await addToPlace(slot, args.control as PlaceControl, locale);
  const after = useProject.getState();
  await after.saveAll();
  const files: {path: string; before: string | null; after: string}[] = [];
  // The project file is read from disk: it is not an editor document, and opening it as one would leave a stale copy.
  const changed = async (path: string | null, before: string | null, fromDisk = false) => {
    const now = !path ? null : fromDisk ? await fs.read(path).catch(() => null) : await read(path);
    if (path && now !== null && now !== before) files.push({path, before, after: now});
    return now;
  };
  const slotAfter = await changed(added.studioPath, slotBefore);
  await changed(added.tsxPath, tsxBefore);
  await changed(hostStudio, hostBefore);
  await changed(hostTsx, hostTsxBefore);
  if (after.manifestPath && manifestBefore !== null) await changed(after.manifestPath, manifestBefore, true);
  const summary = t(messages, "change.place", {place: String(place!.name)});
  recordChange({batch: context.batch.id, tool: context.tool, client: context.client.name, kind: "file", scope: "screens", summary, files, nodes: {path: added.studioPath, ids: [added.nodeId]}});
  const key = listScreens(after.root!, after.manifest, after.files).find((entry) => entry.slot === slot && entry.studioPath === added.studioPath)?.key;
  return {structured: {place: slot, screen: key ?? null, node: added.nodeId, revision: slotAfter === null ? null : revisionOf(slotAfter)}};
}

// Pack data --------------------------------------------------------------------------------

/** The registered extension whose manifest id (or its last part) is `id`, with its declared data files. */
async function extensionWithData(id: string): Promise<{manifest: ExtensionManifest; data: ExtensionData[]} | null> {
  const state = project();
  for (const rel of state.manifest?.extensions ?? []) {
    const text = await state.loadText(state.abs(rel)).catch(() => null);
    if (text === null) continue;
    let manifest: ExtensionManifest;
    try {
      manifest = JSON.parse(text) as ExtensionManifest;
    } catch {
      continue;
    }
    if (manifest.id === id || manifest.id?.split("/").pop() === id) return {manifest, data: Array.isArray(manifest.data) ? manifest.data : []};
  }
  return null;
}

async function packFile(args: Args): Promise<{path: string; read: (text: string) => unknown; pack: string; schema?: unknown; initial?: unknown}> {
  const state = project();
  switch (args.pack) {
    case "tips":
      return {path: state.abs(tipsFile), read: (text) => readTips(text), pack: "tips"};
    case "phone":
      return {path: state.abs(phoneFile), read: (text) => readPhone(text), pack: "phone"};
    case "map": {
      if (typeof args.file !== "string") {
        const maps = state.files.filter((file) => file.kind === "file" && file.path.endsWith(".map.json")).map((file) => state.rel(file.path));
        toolError("bad-request", maps.length ? `Give \`file\`: one of ${maps.join(", ")}.` : "The project has no map file (.map.json) yet.", {maps});
      }
      const path = await confinedPath(args.file);
      if (!path.endsWith(".map.json")) toolError("bad-path", "A map file ends in .map.json.");
      return {path, read: (text) => parseMap(text), pack: "map"};
    }
  }
  // Any other extension that declares its data files (manifest `data`): checked against the schema it gives.
  if (typeof args.pack === "string" && args.pack.trim()) {
    const found = await extensionWithData(args.pack.trim());
    if (!found) toolError("pack-not-installed", `No registered extension ${args.pack}; get_project_structure lists the packs.`);
    if (found!.data.length === 0) toolError("no-data", `${found!.manifest.id} keeps no data files.`);
    const wanted = typeof args.file === "string" ? args.file.replace(/\\/gu, "/") : undefined;
    const data = wanted ? found!.data.find((item) => item.path === wanted) : found!.data.length === 1 ? found!.data[0] : undefined;
    if (!data) toolError("bad-request", `Give \`file\`: one of ${found!.data.map((item) => item.path).join(", ")}.`, {files: found!.data.map((item) => ({file: item.path, description: item.description ?? null}))});
    const path = await confinedPath(data!.path);
    const read = (text: string): unknown => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return null;
      }
      return data!.schema === undefined || schemaProblems(parsed, data!.schema, data!.schema, 1).length === 0 ? parsed : null;
    };
    return {path, read, pack: found!.manifest.id, schema: data!.schema, initial: data!.default};
  }
  return toolError("bad-request", "`pack` must be tips, phone, map or the id of an extension that keeps data files.");
}

async function readPackData(args: Args): Promise<ToolResult> {
  const file = await packFile(args);
  const text = await useProject.getState().loadText(file.path).catch(() => null);
  if (text === null) toolError("no-data", `The project has no ${file.pack} data yet (${useProject.getState().rel(file.path)}); the author creates it from the pack's editor.`,
    file.initial !== undefined ? {starts: file.initial} : undefined);
  const document = file.read(text!);
  if (!document) toolError("invalid", `${useProject.getState().rel(file.path)} cannot be read as ${file.pack} data.`);
  return {structured: {pack: file.pack, file: useProject.getState().rel(file.path), revision: revisionOf(text!), document, ...(file.schema !== undefined ? {schema: file.schema} : {})}};
}

async function writePackData(args: Args, context: ToolContext): Promise<ToolResult> {
  const file = await packFile(args);
  const store = useProject.getState();
  const text = await store.loadText(file.path).catch(() => null);
  if (text === null) toolError("no-data", `The project has no ${file.pack} data yet; the author creates it from the pack's editor.`);
  if (args.revision !== revisionOf(text!)) toolError("conflict", "The data changed since you read it. Read it again and redo the change.", {revision: revisionOf(text!)});
  if (!args.document || typeof args.document !== "object" || Array.isArray(args.document)) toolError("bad-request", "`document` must be an object.");
  const next = file.pack === "map" ? serializeMap(args.document as never) : `${JSON.stringify(args.document, null, 2)}\n`;
  if (next.length > 5_000_000) toolError("bad-request", "The document is too large.");
  if (file.schema !== undefined) {
    const problems = schemaProblems(args.document, file.schema, file.schema);
    if (problems.length > 0) toolError("invalid", `The document does not fit ${file.pack}'s schema: ${problems.join("; ")}.`, {problems});
  }
  if (!file.read(next)) toolError("invalid", `The Studio cannot read that as ${file.pack} data; keep the shape read_pack_data returned.`);
  const label = t(messages, "change.pack", {pack: file.pack});
  await historyStep("extensions", label, () => store.setText(file.path, next, {immediate: true}));
  recordChange({batch: context.batch.id, tool: context.tool, client: context.client.name, kind: "file", scope: "extensions", summary: label, files: [{path: file.path, before: text, after: next}]});
  return {structured: {pack: file.pack, revision: revisionOf(next)}};
}

// Settings -----------------------------------------------------------------------------------

async function updateSettings(args: Args, context: ToolContext): Promise<ToolResult> {
  const state = project();
  if (!state.manifestPath || state.manifestKind !== "prismatix.json") toolError("not-allowed", "This project keeps its settings in a file the Studio does not edit.");
  const changes = Array.isArray(args.changes) ? args.changes as {key?: unknown; value?: unknown}[] : [];
  if (changes.length === 0) toolError("bad-request", "`changes` must list at least one setting.");
  const paths = changes.map((change) => {
    const key = typeof change?.key === "string" ? change.key.trim() : "";
    if (key === "name" || key === "defaultLocale" || key === "supportedLocales" || key === "resolution") return [key];
    const match = /^settings\.([A-Za-z0-9][A-Za-z0-9._-]{0,120})$/u.exec(key);
    if (match) return ["settings", match[1]!];
    return toolError("not-allowed", `${key} cannot be changed here; allowed: name, defaultLocale, supportedLocales, resolution and settings.<key>.`);
  });
  changes.forEach((change, index) => {
    const value = change.value;
    const key = paths[index]!.join(".");
    if (key === "name" && (typeof value !== "string" || !value.trim() || value.length > 200)) toolError("bad-request", "`name` must be text.");
    if (key === "defaultLocale" && (typeof value !== "string" || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(value))) toolError("bad-request", "`defaultLocale` must be a language tag such as en or zh-TW.");
    if (key === "supportedLocales" && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) toolError("bad-request", "`supportedLocales` must be a list of language tags.");
    if (key === "resolution" && !(value && typeof value === "object" && Number.isInteger((value as {width?: unknown}).width) && Number.isInteger((value as {height?: unknown}).height))) toolError("bad-request", "`resolution` must be {width, height} in pixels.");
    if (JSON.stringify(value ?? null).length > 100_000) toolError("bad-request", `${key} is too large.`);
  });
  const before = await state.loadText(state.manifestPath!);
  const label = t(messages, "change.settings");
  await historyStep("project", label, () => state.updateManifest((manifest) => changes.reduce((next, change, index) => {
    const path = paths[index]!;
    if (change.value === null && path[0] === "settings") {
      const settings = {...(next.settings as Record<string, unknown> | undefined ?? {})};
      delete settings[path[1]!];
      return {...next, settings};
    }
    return setIn(next, path, change.value);
  }, manifest)));
  const after = await useProject.getState().loadText(state.manifestPath!);
  if (after !== before) recordChange({batch: context.batch.id, tool: context.tool, client: context.client.name, kind: "file", scope: "project", summary: label, files: [{path: state.manifestPath!, before, after}]});
  return {structured: {changed: after !== before, keys: paths.map((path) => path.join("."))}};
}

// Checking and looking -------------------------------------------------------------------------

async function checkProjectTool(args: Args): Promise<ToolResult> {
  const state = project();
  if (args.scene !== undefined) {
    const scene = resolveScene(args.scene);
    const text = await sceneText(scene);
    const problems = await checkScene(scene, text, localeOf(args.language));
    return {structured: {scope: "scene", scene: scene.id ?? scene.rel, revision: revisionOf(text), problems}};
  }
  if (!codeRuns()) toolError("untrusted", "The author has not allowed this project's code to run, so the whole project cannot be validated; check one scene with `scene`.");
  await state.saveAll();
  await state.validate();
  const after = useProject.getState();
  if (after.validation.state === "failed") toolError("failed", "The engine could not validate the project (it may be missing); the author sees why in the Studio.");
  const problems = problemsOf(after.diagnostics, args.language);
  return {structured: {scope: "project", valid: after.validation.valid, problems, total: after.diagnostics.length}};
}

async function startPlay(args: Args): Promise<ToolResult> {
  project();
  if (!codeRuns()) toolError("untrusted", "The author has not allowed this project's code to run, so the game cannot start.");
  const scene = resolveScene(args.scene);
  if (!scene.id) toolError("unknown-scene", "Play starts from a scene listed in the story index.");
  const at = typeof args.label === "string" && args.label.trim() ? `${scene.id}:${args.label.trim()}` : Number.isInteger(args.line) ? `${scene.id}:${args.line as number}` : scene.id!;
  await useProject.getState().saveAll();
  // Loaded when first needed: Play is page code that follows the project as it changes.
  const {usePlay} = await import("@/lib/play");
  await usePlay.getState().start({at, mode: "game"});
  // The run builds the game before its Player opens, and may fail on the way: wait for one or the other.
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    const state = usePlay.getState();
    if (state.player || state.status === "exited" || state.status === "idle") break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const state = usePlay.getState();
  if (state.status === "exited" || state.status === "idle") {
    const failure = [...state.log].reverse().find((line) => line.level === "error");
    toolError("failed", `The game did not start${failure ? `: ${[failure.code, failure.message, failure.detail].filter(Boolean).join(" ")}` : "."} The author sees the log in Play.`);
  }
  return {structured: {started: state.player, at, status: state.status, ...(state.player ? {} : {note: "Still building after two minutes; the author sees it in Play."})}};
}

async function storyboardSource(): Promise<StoryboardSource> {
  const state = project();
  await loadTexts(state.scenes.map((scene) => scene.path).filter(Boolean));
  const documents = useProject.getState().documents;
  const catalogPath = state.manifest?.gameCatalog;
  const catalog = typeof catalogPath === "string" ? await loadJson<{variables?: {name: string; default: unknown}[]}>(state.abs(catalogPath)).catch(() => null) : null;
  return {
    scenes: state.scenes.flatMap((scene) => {
      const text = documents[scene.path]?.text;
      return text === undefined ? [] : [{id: scene.id, title: scene.title, path: scene.path, model: storyFacts(scene.path, text).model}];
    }),
    variables: (catalog?.variables ?? []).map((variable) => ({name: variable.name, value: variable.default as never})),
  };
}

async function walkStory(args: Args): Promise<ToolResult> {
  const state = project();
  const source = await storyboardSource();
  const start = args.scene !== undefined ? resolveScene(args.scene).id : state.storyIndex?.entryScene ?? state.scenes[0]?.id ?? null;
  if (!start) toolError("unknown-scene", "The project has no scene to start from.");
  const maxPaths = Math.max(1, Math.min(2000, Number.isInteger(args.maxPaths) ? args.maxPaths as number : 200));
  const queue: number[][] = [[]];
  const seenRoutes = new Set<string>();
  const visited = new Map<string, Set<number>>();
  const endings = new Map<string, {scene: string; line: number | null; kind: string; routes: number}>();
  const deadEnds: {kind: string; scene: string | null; line: number | null; detail: string | null; choices: string[]}[] = [];
  let routes = 0;
  let cut = false;
  while (queue.length > 0) {
    if (routes >= maxPaths) {
      cut = true;
      break;
    }
    const decisions = queue.shift()!;
    const key = decisions.join(",");
    if (seenRoutes.has(key)) continue;
    seenRoutes.add(key);
    routes += 1;
    const trace = buildTrace(source, {sceneId: start!}, {decisions});
    const taken: string[] = [];
    for (const step of trace.steps) {
      let lines = visited.get(step.sceneId);
      if (!lines) visited.set(step.sceneId, lines = new Set());
      lines.add(step.line);
      if (step.choice && step.choice.chosen !== null) {
        taken.push(step.choice.options[step.choice.chosen]!.text);
        // Every other option of a choice met on this route is a route of its own.
        if (step.choice.ordinal >= decisions.length || decisions[step.choice.ordinal] === undefined) {
          step.choice.options.forEach((_, option) => {
            if (option === step.choice!.chosen) return;
            const next = [...decisions];
            next[step.choice!.ordinal] = option;
            queue.push(next);
          });
        }
      }
    }
    const ending = trace.ending;
    if (ending.kind === "end" || ending.kind === "return") {
      const id = `${ending.sceneId}:${ending.line ?? ""}`;
      const known = endings.get(id);
      if (known) known.routes += 1;
      else endings.set(id, {scene: ending.sceneId ?? "", line: ending.line ?? null, kind: ending.kind, routes: 1});
    } else if (ending.kind !== "choice" && ending.kind !== "limit") {
      deadEnds.push({kind: ending.kind === "eof" ? "runs-off-the-end" : ending.kind, scene: ending.sceneId ?? null, line: ending.line ?? null, detail: ending.detail ?? null, choices: taken});
    } else if (ending.kind === "limit") cut = true;
  }
  const unreachableScenes = state.scenes.filter((scene) => !visited.has(scene.id)).map((scene) => scene.id);
  const unreachableLabels: {scene: string; label: string; line: number}[] = [];
  for (const scene of source.scenes) {
    const lines = visited.get(scene.id);
    if (!lines) continue;
    const text = useProject.getState().documents[scene.path]?.text ?? "";
    const labels = storyFacts(scene.path, text).facts.labels.filter((label) => !label.name.startsWith("px")).sort((a, b) => a.line - b.line);
    labels.forEach((label, index) => {
      const end = labels[index + 1]?.line ?? Number.POSITIVE_INFINITY;
      if (![...lines].some((line) => line >= label.line && line < end)) unreachableLabels.push({scene: scene.id, label: label.name, line: label.line});
    });
  }
  const uniqueDeadEnds = [...new Map(deadEnds.map((item) => [`${item.kind}:${item.scene}:${item.line}:${item.detail}`, item])).values()];
  return {structured: {start, routes, complete: !cut, endings: [...endings.values()], deadEnds: uniqueDeadEnds.slice(0, 100), unreachableScenes, unreachableLabels}};
}

// Translation and voice by line ID (engine `prismatix l10n status`, `prismatix voice check`): what the Languages and
// Voice workspaces show, as the engine counts it.

async function localizationStatus(): Promise<ToolResult> {
  const state = project();
  if (!codeRuns()) toolError("untrusted", "The author has not allowed this project's code to run, so its lines cannot be counted.");
  await state.saveAll();
  const result = await l10nStatus(state.root!);
  if (result.status === "unsupported") toolError("unsupported", "This project's engine has no translation commands (prismatix l10n); it needs a newer engine.");
  if (result.status === "paused") toolError("untrusted", "The author has not allowed this project's code to run.");
  if (result.status === "failed") toolError("failed", result.problems.map((record) => record.message).filter(Boolean).join("; ") || result.message);
  const status = result.value;
  return {structured: {
    sourceLanguage: status.sourceLocale,
    units: status.units,
    linesWithoutWrittenIds: status.provisionalIds,
    languages: status.locales.map((entry) => ({
      language: entry.locale, total: entry.total, translated: entry.translated, outdated: entry.stale, missing: entry.missing,
      translationsOfDeletedLines: entry.orphaned,
      files: entry.files.map((file) => ({file: file.file, total: file.total, translated: file.translated, outdated: file.stale, missing: file.missing})),
    })),
    note: "Every Story line, choice option and UI string is a unit keyed by its line ID. 'outdated': the source changed after it was translated (the game still shows the old translation); 'missing': the game shows the source language. Translations are edited in the Studio's Languages workspace or exported for translators there.",
  }};
}

async function voiceStatus(args: Args): Promise<ToolResult> {
  const state = project();
  if (!codeRuns()) toolError("untrusted", "The author has not allowed this project's code to run, so its lines cannot be listed.");
  const language = typeof args.language === "string" && args.language.trim() !== "" ? args.language.trim() : undefined;
  await state.saveAll();
  const result = await voiceCheck(state.root!, language);
  if (result.status === "unsupported") toolError("unsupported", "This project's engine has no voice commands (prismatix voice); it needs a newer engine.");
  if (result.status === "paused") toolError("untrusted", "The author has not allowed this project's code to run.");
  if (result.status === "failed") toolError("failed", result.problems.map((record) => record.message).filter(Boolean).join("; ") || result.message);
  const names = new Map(state.characters.map((character) => [character.doc?.id ?? character.alias, character.displayName] as const));
  return {structured: {
    sourceLanguage: result.value.sourceLocale,
    sets: result.value.sets.map((set) => {
      const missingBy = new Map<string, number>();
      for (const line of set.missing) missingBy.set(line.character, (missingBy.get(line.character) ?? 0) + 1);
      return {
        language: set.locale, folder: set.folder, fallsBackTo: set.fallback, speakingLines: set.expected, recorded: set.recorded,
        missingByCharacter: [...missingBy].map(([character, missing]) => ({character: names.get(character) ?? character, missing})),
        missing: set.missing.slice(0, 50).map((line) => ({id: line.id, character: names.get(line.character) ?? line.character, file: line.file, at: line.source})),
        orphanedFiles: set.orphaned, duplicates: set.duplicates, problems: set.problems, sampleRates: set.sampleRates,
      };
    }),
    note: "A line plays the recording named by its line ID: Content/Audio/Voice/<id>.ogg (or .opus, .wav, .mp3), a language's own set in Content/Audio/Voice/<language>/ first. Every speaking line counts. The author adds recordings in the Studio's Voice workspace.",
  }};
}

// Asking the author ---------------------------------------------------------------------------

async function deleteFile(args: Args, context: ToolContext): Promise<ToolResult> {
  const state = project();
  const path = await confinedPath(args.path, {mustExist: true});
  const rel = state.rel(path);
  if (path === state.manifestPath) toolError("bad-path", "The project file cannot be deleted.");
  const stat = await fs.stat(path);
  if (stat.kind !== "file") toolError("bad-path", `${rel} is a folder; delete files one at a time.`);
  const answer = await askAuthor({kind: "delete", client: context.client.name, target: rel, reason: typeof args.reason === "string" ? args.reason.slice(0, 300) : ""});
  if (answer !== "yes") toolError(answer === "timeout" ? "timeout" : "declined", answer === "timeout" ? "The author did not answer." : "The author said no.");
  await state.saveAll();
  const {trashed} = await fs.trash(path, state.root!);
  state.forget(path);
  addFileAction({undo: () => fs.restore(trashed, path).then(() => undefined), redo: () => fs.trash(path, state.root!).then(() => undefined)}, {scope: "assets", label: t(messages, "change.deleted", {file: rel})});
  await useProject.getState().refreshFiles();
  return {structured: {deleted: rel, undo: "The author can undo it in the Studio."}};
}

async function removePack(args: Args, context: ToolContext): Promise<ToolResult> {
  const state = project();
  if (!codeRuns()) toolError("untrusted", "The author has not allowed this project's code to run, so packs cannot be changed.");
  const id = typeof args.id === "string" ? args.id.trim() : "";
  const installed = await loadInstalled(state.root!);
  if (installed === "paused" || !installed.some((item) => item.id === id)) toolError("unknown-pack", `No installed pack ${id}.`);
  const answer = await askAuthor({kind: "removePack", client: context.client.name, target: id, reason: typeof args.reason === "string" ? args.reason.slice(0, 300) : ""});
  if (answer !== "yes") toolError(answer === "timeout" ? "timeout" : "declined", answer === "timeout" ? "The author did not answer." : "The author said no.");
  await state.saveAll();
  await packages.remove(state.root!, id);
  await useProject.getState().reload();
  return {structured: {removed: id}};
}

// The table -----------------------------------------------------------------------------------

export const toolHandlers: Record<string, Handler> = {
  get_studio_context: () => studioContext(),
  get_project_structure: (args) => projectStructure(args),
  list_commands: (args) => listCommands(args),
  list_performances: (args) => listPerformancesTool(args),
  read_story: async (args) => ({structured: await readStory(args)}),
  edit_story: async (args, context) => ({structured: await editStory(args, {batch: context.batch, tool: context.tool, client: context.client.name})}),
  create_scene: (args, context) => createSceneTool(args, context),
  edit_character: (args, context) => editCharacter(args, context),
  read_screen: (args) => readScreen(args),
  edit_screen: (args, context) => editScreen(args, context),
  add_to_place: (args, context) => addPlaceControl(args, context),
  read_pack_data: (args) => readPackData(args),
  write_pack_data: (args, context) => writePackData(args, context),
  update_project_settings: (args, context) => updateSettings(args, context),
  check_project: (args) => checkProjectTool(args),
  render_frame: (args) => renderFrame(args),
  start_play: (args) => startPlay(args),
  walk_story: (args) => walkStory(args),
  localization_status: () => localizationStatus(),
  voice_status: (args) => voiceStatus(args),
  delete_file: (args, context) => deleteFile(args, context),
  remove_pack: (args, context) => removePack(args, context),
};


