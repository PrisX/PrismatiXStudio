// read_story and edit_story (bridge/mcp-tools.ts): a scene as blocks, and
// changes made with the Story editor's own operations. Inserting is the
// editor's paste (choice-edit.ts pasteRows, placed and indented for where it
// lands), deleting its Delete (deleteUnits), moving its cut and paste (the
// lines keep their save identities), arguments its parameter fields
// (edit.ts writeParam), words its text fields, the stage its stage
// gestures (stage-edit.ts). Every structural change is settled by the
// editor's guard (edit-guard.ts): no line changes who says it, which branch
// it is in or which block, and no choice breaks; otherwise the whole call
// is refused and nothing is written. The call is one write: one undo step,
// joined with the rest of the assistant's request (changes.ts).

import {story as storyBridge} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {assistant as assistantMessages} from "@/lib/i18n/messages/assistant";
import {writeWithHistory} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {storyFacts} from "@/lib/story/analyze";
import {decodeValue, encodeValue} from "@/lib/story/args";
import {cameraMoves, depthNames, depthRange, depthValue, isCameraMove, movesNeedingWho, movesTakingWho} from "@/lib/story/camera-depth";
import {commandSpec} from "@/lib/story/catalog";
import {deleteUnits, indentAtDepth, pasteRows, widenToUnits} from "@/lib/story/choice-edit";
import {readParam, writeParam, writeResult} from "@/lib/story/edit";
import {newNameProblem, planVariable, type NewVariableType} from "@/lib/story/create-in-picker";
import {readCondition, writeCondition, comparisonsFor, type Clause, type Comparison} from "@/lib/variables/conditions";
import type {StoryValueType} from "@/lib/variables/meta";
import {writeListLine, writeSetOperation, type SetOperation} from "@/lib/variables/operations";
import {settleRowsEdit, wholeBlockDelete, type RowsRefusal} from "@/lib/story/edit-guard";
import {blockAtLine, dialogueLines, indentOfLine, lineStarts, proseToLines, serializeBlocks, speakerTextRanges} from "@/lib/story/editor-ops";
import {choiceShapeProblems, choiceStructure} from "@/lib/story/flat";
import {noteStoryEdited} from "@/lib/story/format";
import {noteRowsEdit} from "@/lib/story/identity-moves";
import {idsMarkerIndex} from "@/lib/story/layout";
import {withOption} from "@/lib/story/line-options";
import type {CommandBlock, StoryArg, StoryBlock, StoryDocumentModel} from "@/lib/story/model";
import {formatChoiceOption, formatSpeakerHead, parseStoryText, renderBlock, withChanges} from "@/lib/story/parse";
import {performanceNamePattern, stockPerformanceNames, usePerformances, type Performance} from "@/lib/story/performances";
import {placeCharacter, removeCharacter, setBackground, setExpression, showCharacter, type StageEdit} from "@/lib/story/stage-edit";
import {recordChange, storyGroup, type AiBatch} from "./changes";
import {McpToolError, toolError} from "./errors";
import {projectPath} from "./paths";
import {lineMap} from "./text-patch";
import {problemsOf, type ProblemOut} from "./problems";
import {editorProbes} from "./probes";
import {revisionOf} from "./revision";

export interface SceneRef {
  path: string;
  rel: string;
  id: string | null;
}

/** A scene by id (story index) or by project-relative .pxstory path. */
export function resolveScene(arg: unknown): SceneRef {
  const state = useProject.getState();
  if (!state.root) toolError("no-project", "No project is open.");
  if (typeof arg !== "string" || arg.trim() === "") toolError("bad-request", "`scene` is required: a scene id or a .pxstory path.");
  const value = arg.trim();
  const byId = state.scenes.find((scene) => scene.id === value);
  if (byId?.path) return {path: byId.path, rel: state.rel(byId.path), id: byId.id};
  if (!value.toLowerCase().endsWith(".pxstory")) toolError("unknown-scene", `No scene ${value}. get_project_structure lists the scenes.`);
  const path = projectPath(state.root, value);
  const known = state.files.some((file) => file.kind === "file" && file.path.toLowerCase() === path.toLowerCase());
  if (!known) toolError("unknown-scene", `No Story file ${value} in the project.`);
  const file = state.files.find((item) => item.path.toLowerCase() === path.toLowerCase())!;
  const scene = state.scenes.find((item) => item.path === file.path || Object.values(item.sources).includes(file.path));
  return {path: file.path, rel: state.rel(file.path), id: scene?.id ?? null};
}

export async function sceneText(scene: SceneRef): Promise<string> {
  const store = useProject.getState();
  const loaded = store.documents[scene.path]?.text;
  if (loaded !== undefined) return loaded;
  return store.loadText(scene.path);
}

// Reading --------------------------------------------------------------------------------

const argOut = (args: readonly StoryArg[] | null | undefined) => (args ?? []).map((arg) => (arg.name ? {name: arg.name, value: arg.raw} : {value: arg.raw}));

/** A condition as clauses ({all|any: [{variable, is, value}]}) when the condition builder can show it. */
function whenOut(text: string | null | undefined): Record<string, unknown> {
  const built = readCondition(text);
  if (!built || built.clauses.length === 0) return {};
  const clauses = built.clauses.map((clause) => ({variable: clause.variable, is: clause.comparison, ...(clause.comparison === "isTrue" || clause.comparison === "isFalse" ? {} : {value: clause.value})}));
  return {when: built.join === "and" ? {all: clauses} : {any: clauses}};
}

function blockOut(block: StoryBlock, line: number, depth: number): Record<string, unknown> {
  const base = {line, endLine: line + block.lines.length - 1, depth};
  switch (block.kind) {
    case "dialogue":
      return {...base, kind: "say", speaker: block.speaker, text: block.text, ...(block.options?.length ? {options: argOut(block.options)} : {})};
    case "speaker":
      return {...base, kind: "speaker", speaker: block.speaker, texts: block.texts};
    case "narration":
      return {...base, kind: "narration", text: block.text};
    case "command":
      return {...base, kind: "command", command: block.name, args: argOut(block.args),
        ...(block.name === "if" || block.name === "elseif" ? whenOut(/^\s*\[\s*(?:if|elseif)\s+(.*)\]\s*$/u.exec(block.lines[0] ?? "")?.[1]) : {})};
    case "label":
      return {...base, kind: "label", name: block.name};
    case "comment":
      return {...base, kind: "comment", text: block.text};
    case "blank":
      return {...base, kind: "blank"};
    case "choiceHead":
      return {...base, kind: "choice", args: argOut(block.args)};
    case "option":
      return {...base, kind: "option", ...(block.option ? {text: block.option.text, jump: block.option.target || null, condition: block.option.condition, ...whenOut(block.option.condition)} : {raw: block.raw})};
    case "choiceEnd":
      return {...base, kind: "choiceEnd"};
    case "macro":
    case "credits":
      return {...base, kind: block.kind, args: argOut(block.args)};
  }
  return base;
}

export async function readStory(args: {scene?: unknown; fromLine?: unknown; toLine?: unknown}) {
  const scene = resolveScene(args.scene);
  const text = await sceneText(scene);
  const {model} = storyFacts(scene.path, text);
  const starts = lineStarts(model.blocks);
  const lineCount = starts.at(-1) ?? 0;
  const from = Math.max(1, Number.isInteger(args.fromLine) ? args.fromLine as number : 1);
  const to = Math.min(lineCount, Number.isInteger(args.toLine) ? args.toLine as number : from + 199, from + 399);
  const depth = choiceStructure(model.blocks).depth;
  const blocks: Record<string, unknown>[] = [];
  const source: string[] = [];
  model.blocks.forEach((block, row) => {
    const first = starts[row]! + 1;
    const last = first + block.lines.length - 1;
    if (last < from || first > to) return;
    blocks.push({...blockOut(block, first, depth[row] ?? 0), source: block.lines.join("\n")});
  });
  const all = text.split(/\r?\n/u);
  for (let line = from; line <= to; line += 1) source.push(all[line - 1] ?? "");
  return {scene: scene.id ?? scene.rel, file: scene.rel, revision: revisionOf(text), lineCount, fromLine: from, toLine: to, blocks};
}

// Writing lines ----------------------------------------------------------------------------

export interface StoryItem {
  type?: unknown;
  speaker?: unknown;
  text?: unknown;
  expression?: unknown;
  position?: unknown;
  name?: unknown;
  args?: unknown;
  options?: unknown;
  lines?: unknown;
  result?: unknown;
  valueType?: unknown;
  value?: unknown;
  min?: unknown;
  max?: unknown;
  profile?: unknown;
  variable?: unknown;
  to?: unknown;
  add?: unknown;
  subtract?: unknown;
  multiply?: unknown;
  toggle?: unknown;
  listAdd?: unknown;
  listRemove?: unknown;
  listClear?: unknown;
  when?: unknown;
  items?: unknown;
  elseIf?: unknown;
  else?: unknown;
}

/** The Story variables' types by name (the project's and those the call declares), for writing values and conditions. */
export type VariableTypes = Map<string, StoryValueType>;

const valueTypes: readonly NewVariableType[] = ["integer", "number", "string", "boolean", "list", "table"];
const comparisons: readonly Comparison[] = ["is", "isNot", "greater", "atLeast", "less", "atMost", "contains", "notContains", "isTrue", "isFalse"];

/** The type a value given as JSON has, when the variable's own is not known. */
function typeOfValue(value: unknown): StoryValueType {
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return "string";
}

function variableName(value: unknown, what = "variable"): string {
  const name = str(value, what, 200).trim();
  const problem = newNameProblem(name, new Set());
  if (problem) toolError("bad-request", `${name || "(empty)"} cannot be a variable name (${problem === "spaces" ? "no spaces" : problem === "digit" ? "it cannot start with a digit" : "letters, digits and _ only"}).`);
  return name;
}

/**
 * A condition: an expression as the Story writes it, or clauses the Studio
 * writes ({all|any: [{variable, is, value}]}), as the condition builder does.
 */
export function conditionText(when: unknown, types: VariableTypes): string {
  if (typeof when === "string") {
    const text = when.trim();
    if (!text || text.length > 2000) toolError("bad-request", "A condition must be a short expression or {all|any: [...]}.");
    return text;
  }
  const record = when && typeof when === "object" && !Array.isArray(when) ? when as {all?: unknown; any?: unknown} : null;
  const list = record?.all ?? record?.any;
  if (!record || !Array.isArray(list) || list.length === 0 || list.length > 20) toolError("bad-request", "A condition is an expression, or {all: [clauses]} or {any: [clauses]} with 1 to 20 clauses {variable, is, value?}.");
  const clauses: Clause[] = (list as Record<string, unknown>[]).map((clause) => {
    const variable = variableName(clause?.variable);
    const comparison = clause?.is as Comparison;
    if (!comparisons.includes(comparison)) toolError("bad-request", `\`is\` must be one of ${comparisons.join(", ")}.`);
    const type = types.get(variable);
    if (type && !comparisonsFor(type).includes(comparison)) toolError("bad-request", `${variable} is ${type}: compare it with ${comparisonsFor(type).join(", ")}.`);
    const needsValue = comparison !== "isTrue" && comparison !== "isFalse";
    if (needsValue && (clause.value === undefined || clause.value === null)) toolError("bad-request", `The clause on ${variable} needs \`value\`.`);
    return {variable, comparison, value: needsValue ? String(clause.value) : ""};
  });
  return writeCondition({join: record.all ? "and" : "or", clauses}, (name) => types.get(name) ?? typeOfValue(clauses.find((clause) => clause.variable === name)?.value));
}

/** `[set]` and list lines for a "set" item. */
function setLines(item: StoryItem, types: VariableTypes): string[] {
  const variable = variableName(item.variable);
  const given = (["to", "add", "subtract", "multiply", "toggle", "listAdd", "listRemove", "listClear"] as const).filter((key) => item[key] !== undefined);
  if (given.length !== 1) toolError("bad-request", `A set item gives exactly one of to, add, subtract, multiply, toggle, listAdd, listRemove, listClear (got ${given.join(", ") || "none"}).`);
  const key = given[0]!;
  if (key === "listAdd" || key === "listRemove") return [writeListLine(key === "listAdd" ? "add" : "remove", variable, String(argValue(item[key], key) ?? ""))];
  if (key === "listClear") return [writeListLine("clear", variable)];
  const type = types.get(variable) ?? typeOfValue(item[key]);
  if ((type === "list" || type === "table") && key !== "to") toolError("bad-request", `${variable} is a ${type}: use listAdd, listRemove or listClear.`);
  let operation: SetOperation;
  if (key === "to") operation = {kind: "set", value: String(argValue(item.to, "to") ?? "")};
  else if (key === "toggle") operation = {kind: "toggle"};
  else {
    const amount = Number(item[key]);
    if (!Number.isFinite(amount)) toolError("bad-request", `\`${key}\` must be a number.`);
    operation = {kind: key, amount};
  }
  return [`[set ${variable}=${writeSetOperation(variable, type, operation)}]`];
}

const str = (value: unknown, what: string, max = 20_000): string => {
  if (typeof value !== "string" || value.length > max) toolError("bad-request", `${what} must be text.`);
  return value as string;
};

function argValue(value: unknown, what: string): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  return toolError("bad-request", `${what} must be text, a number or true/false.`);
}

/** `[name …]` with each argument written where the command takes it. */
export function commandLine(name: string, args: unknown, result?: unknown): string {
  const spec = commandSpec(name);
  if (!spec) toolError("unknown-command", `No command ${name}. list_commands lists them.`);
  if (spec!.block) toolError("bad-request", `${name} is a block: use the "choice" item for a choice.`);
  let block = parseStoryText(`[${name}]\n`).blocks[0] as CommandBlock;
  if (block?.kind !== "command") toolError("unknown-command", `${name} cannot be written as a command line.`);
  const entries = args && typeof args === "object" && !Array.isArray(args) ? Object.entries(args as Record<string, unknown>) : [];
  // A performance takes its own parameters, which the catalog does not list.
  if (spec!.name === "perform") {
    if (result !== undefined && result !== null) toolError("bad-request", "perform gives no result; leave `result` out.");
    return renderBlock(withChanges(block, {args: performArgs(entries)}))[0]!;
  }
  // The words written without a name go first, in their order: [depth bg far], [camera push-in koharu 1s].
  const place = (param: string) => spec!.params.find((item) => item.name === param)?.positional ?? Number.POSITIVE_INFINITY;
  entries.sort((a, b) => place(a[0]) - place(b[0]));
  for (const [param, raw] of entries) {
    if (!spec!.params.some((item) => item.name === param)) toolError("unknown-argument", `${name} has no argument ${param}. Its arguments: ${spec!.params.map((item) => item.name).join(", ")}.`);
    if (spec!.name === "camera" && param === "move") cameraMove(argValue(raw, "camera move"));
    block = withChanges(block, {args: writeParam(block, param, argValue(raw, `${name} ${param}`))});
  }
  for (const param of spec!.params) if (param.required && readParam(block, param.name) === undefined) toolError("missing-argument", `${name} needs ${param.name}.`);
  checkStageCommand(block);
  if (result !== undefined && result !== null) {
    if (!spec!.result) toolError("bad-request", `${name} gives no result; leave \`result\` out.`);
    block = withChanges(block, {args: writeResult(block, variableName(result, "result"))});
  }
  return renderBlock(block)[0]!;
}

// Depth, camera moves and performances (engine 3072e160) ------------------------------------

/** A move as given: one of the named moves, or a refusal that lists them. */
function cameraMove(value: string | undefined): string | undefined {
  if (value !== undefined && value.trim() !== "" && !isCameraMove(value.trim()))
    toolError("bad-request", `${value} is not a camera move. Moves: ${cameraMoves.join(", ")}.`, {moves: [...cameraMoves]});
  return value;
}

/** A number written in a command, or a refusal when it is none or outside min..max. */
function numberIn(block: CommandBlock, param: string, min: number, max: number, what: string): number | undefined {
  const written = readParam(block, param);
  if (written === undefined || written.trim() === "") return undefined;
  const text = written.trim();
  const value = Number(text);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(text) || !Number.isFinite(value) || value < min || value > max)
    toolError("bad-request", `${block.name} ${param} must be ${what}; got ${written}.`);
  return value;
}

/**
 * What the engine would refuse in a [camera] or [depth] line as written
 * (PXSTORY1220, 1444 to 1449), refused here before anything is written.
 */
export function checkStageCommand(block: CommandBlock): void {
  const given = (param: string) => {
    const value = readParam(block, param);
    return value !== undefined && value.trim() !== "" ? value : undefined;
  };
  if (block.name === "depth") {
    const target = given("target");
    const image = given("image");
    if (target !== undefined && image !== undefined) toolError("bad-request", "depth takes target (who it places) or image= (a layer), not both.");
    if (target === undefined && image === undefined)
      toolError("missing-argument", "depth needs target: who it places (a character's alias, bg, particles, particles-front or particles-back), or image= an [image] layer's name.");
    const value = given("value");
    if (value === undefined) toolError("missing-argument", `depth needs value: ${Object.keys(depthNames).join(", ")} or a number from ${depthRange.min} to ${depthRange.max}.`);
    if (depthValue(value) === undefined)
      toolError("bad-request", `${value} is not a depth: write ${Object.keys(depthNames).join(", ")} or a number from ${depthRange.min} to ${depthRange.max}.`);
    return;
  }
  if (block.name !== "camera") return;
  const move = given("move");
  const target = given("target");
  const image = given("image");
  const values = ["x", "y", "zoom", "rotate", "focus", "blur", "sway"].filter((param) => given(param) !== undefined);
  if (move !== undefined) {
    cameraMove(move);
    if (values.length > 0 || given("value") !== undefined)
      toolError("bad-request", `camera ${move} cannot be combined with ${[...values, ...(given("value") !== undefined ? ["value"] : [])].join(", ")}: write the move alone, and the values in a [camera] line of their own.`);
    numberIn(block, "amount", 0, 4, "a number from 0 to 4 (1 is the stock size)");
    if (target !== undefined && image !== undefined) toolError("bad-request", `camera ${move} takes target (who) or image= (a layer), not both.`);
    if (movesNeedingWho.has(move) && target === undefined && image === undefined)
      toolError("missing-argument", `camera ${move} needs target: who to focus on (a character's alias, bg, or image= a layer).`);
    if (target !== undefined && !movesTakingWho.has(move))
      toolError("bad-request", `camera ${move} is not about anyone; only ${[...movesTakingWho].join(" and ")} take target.`);
    return;
  }
  if (target !== undefined || given("amount") !== undefined)
    toolError("bad-request", `camera ${target !== undefined ? "target" : "amount"} goes with a named move (move: ${cameraMoves.join(", ")}); to focus on someone without a move, give focus=.`);
  numberIn(block, "x", -1e9, 1e9, "a number of pixels");
  numberIn(block, "y", -1e9, 1e9, "a number of pixels");
  const zoom = numberIn(block, "zoom", 0, 1e6, "a positive number");
  if (zoom === 0) toolError("bad-request", "camera zoom must be a positive number.");
  numberIn(block, "rotate", -360, 360, "degrees from -360 to 360");
  numberIn(block, "blur", 0, 1, "a number from 0 (off) to 1");
  numberIn(block, "sway", 0, 1, "a number from 0 (still) to 1");
}

/** The performances a [perform] may name: the project's SDK's list, or `known: false` when the project's code may not run. */
export interface PerformanceCatalog {
  known: boolean;
  performances: readonly Performance[];
}

/** Read once per edit_story call that writes a [perform] (performances.ts, the bridge's story.performances). */
let performancesNow: PerformanceCatalog = {known: false, performances: []};

export async function performanceCatalog(): Promise<PerformanceCatalog> {
  await usePerformances.getState().load().catch(() => undefined);
  const state = usePerformances.getState();
  return state.status === "ready" ? {known: true, performances: state.performances} : {known: false, performances: []};
}

/** Stock performances whose first parameter is who (docs/story-reference.md "Performances"), for when the list is not known. */
const stockAboutWho: ReadonlySet<string> = new Set(["impact", "reveal", "tension"]);

const performanceNames = () => (performancesNow.known ? performancesNow.performances.map((item) => item.name) : [...stockPerformanceNames]);

function performanceNamed(name: string): Performance | null {
  if (!performancesNow.known) {
    if (!performanceNamePattern.test(name)) toolError("unknown-performance", `${name} is not a performance name (lower-case letters, digits and hyphens). Stock performances: ${stockPerformanceNames.join(", ")}.`, {performances: [...stockPerformanceNames]});
    return null;
  }
  const found = performancesNow.performances.find((item) => item.name === name.toLowerCase());
  if (!found) toolError("unknown-performance", `No performance ${name}. The project's performances: ${performanceNames().join(", ")}; list_performances describes them.`, {performances: performanceNames()});
  return found!;
}

const parameterOut = (performance: Performance) => performance.parameters.map((parameter) => `${parameter.name} (${parameter.kind}${parameter.default === undefined ? ", required" : ""})`).join(", ") || "none";

/** A [perform]'s values checked against its performance's parameters; keys become the parameters' own names. */
function settlePerformValues(performance: Performance | null, values: Map<string, string>): Map<string, string> {
  if (!performance) return values;
  const settled = new Map<string, string>();
  for (const [key, value] of values) {
    const parameter = performance.parameters.find((item) => item.name.toLowerCase() === key.toLowerCase());
    if (!parameter) toolError("unknown-argument", `${performance.name} has no parameter ${key}. Its parameters: ${parameterOut(performance)}; perform also takes wait.`, {parameters: performance.parameters.map((item) => item.name)});
    if (parameter!.kind === "number" && !Number.isFinite(Number(value))) toolError("bad-request", `${performance.name} ${parameter!.name} must be a number; got ${value}.`);
    settled.set(parameter!.name, value);
  }
  for (const parameter of performance.parameters)
    if (parameter.default === undefined && !settled.has(parameter.name))
      toolError("missing-argument", `${performance.name} needs ${parameter.name} (${parameter.kind === "who" ? "who it is about: a character's alias" : parameter.kind}).`, {parameters: performance.parameters.map((item) => item.name)});
  return settled;
}

/**
 * `[perform reveal shirone]`, `[perform door-slam koharu strength=2 wait=false]`:
 * who is the second word when it is the performance's first parameter; the
 * other parameters are written by name, in the performance's order.
 */
function writePerform(name: string, performance: Performance | null, values: Map<string, string>, wait: string | undefined): StoryArg[] {
  if (wait !== undefined && wait !== "true" && wait !== "false") toolError("bad-request", "perform wait must be true or false.");
  const order = performance ? performance.parameters.map((parameter) => parameter.name) : [...values.keys()].sort((a, b) => Number(b === "who") - Number(a === "who"));
  const first = performance ? performance.parameters[0]?.name : stockAboutWho.has(name) ? "who" : undefined;
  const args: StoryArg[] = [{raw: encodeValue(performance?.name ?? name)}];
  for (const param of order) {
    const value = values.get(param);
    if (value === undefined) continue;
    args.push(param === first && param === "who" ? {raw: encodeValue(value)} : {name: param, raw: encodeValue(value)});
  }
  if (wait !== undefined) args.push({name: "wait", raw: wait});
  return args;
}

/** A new [perform]'s arguments from `{name, wait?, <the performance's parameters>}`. */
function performArgs(entries: [string, unknown][]): StoryArg[] {
  let name: string | undefined;
  let wait: string | undefined;
  const values = new Map<string, string>();
  for (const [key, raw] of entries) {
    const value = argValue(raw, `perform ${key}`)?.trim();
    if (value === undefined || value === "") continue;
    if (key === "name") name = value;
    else if (key === "wait") wait = value;
    else values.set(key, value);
  }
  if (!name) toolError("missing-argument", `perform needs name: one of ${performanceNames().join(", ")}.`, {performances: performanceNames()});
  const performance = performanceNamed(name!);
  return writePerform(name!, performance, settlePerformValues(performance, values), wait);
}

/** A [perform] line with `changes` (null removes a value), bound as the engine binds it (story-performances.ts). */
function editPerform(block: CommandBlock, changes: [string, unknown][]): StoryArg[] {
  const named = new Map<string, string>();
  const positional: string[] = [];
  for (const arg of block.args) {
    if (arg.name === undefined) positional.push(decodeValue(arg.raw));
    else named.set(arg.name.toLowerCase(), decodeValue(arg.raw));
  }
  let name = named.get("name") ?? positional.shift();
  let wait = named.get("wait");
  named.delete("name");
  named.delete("wait");
  const before = name && performancesNow.known ? performancesNow.performances.find((item) => item.name === name!.toLowerCase()) : undefined;
  const values = new Map(named);
  if (before) {
    const open = before.parameters.filter((parameter) => !values.has(parameter.name));
    positional.forEach((value, index) => {
      if (open[index]) values.set(open[index]!.name, value);
    });
  } else if (positional[0] !== undefined && !values.has("who")) values.set("who", positional[0]);
  for (const [key, raw] of changes) {
    const value = raw === null ? undefined : argValue(raw, `perform ${key}`)?.trim();
    if (key === "name") {
      if (!value) toolError("bad-request", "A [perform] keeps its name; delete the line instead.");
      name = value;
    } else if (key === "wait") wait = value || undefined;
    else if (value === undefined || value === "") values.delete(key);
    else values.set(key, value);
  }
  if (!name) toolError("missing-argument", `perform needs name: one of ${performanceNames().join(", ")}.`);
  const performance = performanceNamed(name!);
  return writePerform(name!, performance, settlePerformValues(performance, values), wait);
}

/** A speaker as the Story reads it after `@` (an alias or a name without spaces or brackets). */
function speakerName(value: unknown): string {
  const speaker = str(value, "speaker", 200).trim();
  const read = parseStoryText(`@${speaker} x\n`).blocks[0];
  if (!speaker || read?.kind !== "dialogue" || read.speaker !== speaker) toolError("bad-request", `${speaker} cannot be written as a speaker; use the character's alias or name as get_project_structure lists it.`);
  return speaker;
}

/** A label name as the Story reads it after `*`. */
function labelName(value: unknown): string {
  const name = str(value, "name", 200).trim();
  const read = parseStoryText(`*${name}\n`).blocks[0];
  if (!name || read?.kind !== "label" || read.name !== name) toolError("bad-request", `${name} cannot be a label name (no spaces or brackets).`);
  return name;
}

/** An item as Story lines (without the indentation where it lands: the paste places it). */
export function itemLines(item: StoryItem, depth = 0, types: VariableTypes = new Map()): string[] {
  const indent = indentAtDepth(depth);
  switch (item?.type) {
    case "say": {
      const speaker = speakerName(item.speaker);
      let options: StoryArg[] | null = null;
      if (item.expression !== undefined) options = withOption(options, "expression", str(item.expression, "expression", 200));
      if (item.position !== undefined) options = withOption(options, "position", str(item.position, "position", 100));
      const head = formatSpeakerHead(speaker, options);
      return dialogueLines(speaker, str(item.text, "text"), indent, head.slice(1 + speaker.length));
    }
    case "narration":
      return proseToLines(str(item.text, "text"), indent);
    case "command":
      return [`${indent}${commandLine(str(item.name, "name", 200), item.args, item.result)}`];
    case "variable": {
      const name = variableName(item.name, "name");
      const valueType = (item.valueType ?? typeOfValue(item.value)) as NewVariableType;
      if (!valueTypes.includes(valueType)) toolError("bad-request", `\`valueType\` must be one of ${valueTypes.join(", ")}.`);
      const bound = (value: unknown, what: string) => {
        if (value === undefined || value === null) return undefined;
        if (typeof value !== "number" || !Number.isFinite(value)) toolError("bad-request", `\`${what}\` must be a number.`);
        return value as number;
      };
      const min = bound(item.min, "min");
      const max = bound(item.max, "max");
      if ((min === undefined) !== (max === undefined) || (min !== undefined && min > max!)) toolError("bad-request", "Give both `min` and `max`, min not above max.");
      types.set(name, valueType);
      const value = item.value === undefined || item.value === null ? undefined : String(argValue(item.value, "value"));
      return [`${indent}${planVariable([], 0, {name, type: valueType, value, profile: item.profile === true, min, max}).line}`];
    }
    case "set":
      return setLines(item, types).map((line) => `${indent}${line}`);
    case "if": {
      const lines = [`${indent}[if ${conditionText(item.when, types)}]`];
      const branch = (inner: unknown, what: string) => {
        if (!Array.isArray(inner) || inner.length === 0) toolError("bad-request", `${what} must list at least one line.`);
        for (const child of inner as StoryItem[]) lines.push(...itemLines(child, depth + 1, types));
      };
      branch(item.items, "An if item's `items`");
      if (item.elseIf !== undefined) {
        if (!Array.isArray(item.elseIf) || item.elseIf.length > 20) toolError("bad-request", "`elseIf` must list up to 20 {when, items}.");
        for (const other of item.elseIf as StoryItem[]) {
          lines.push(`${indent}[elseif ${conditionText(other?.when, types)}]`);
          branch(other?.items, "An elseIf's `items`");
        }
      }
      if (item.else !== undefined) {
        lines.push(`${indent}[else]`);
        branch(item.else, "`else`");
      }
      lines.push(`${indent}[endif]`);
      return lines;
    }
    case "label":
      return [`${indent}*${labelName(item.name)}`];
    case "comment":
      return str(item.text, "text").split("\n").map((part) => `${indent}; ${part}`);
    case "blank":
      return [""];
    case "raw": {
      if (!Array.isArray(item.lines) || item.lines.length === 0) toolError("bad-request", "A raw item needs `lines`.");
      return (item.lines as unknown[]).map((line) => `${indent}${str(line, "a raw line").replace(/[\r\n]+/gu, " ")}`);
    }
    case "choice": {
      if (!Array.isArray(item.options) || item.options.length < 1) toolError("bad-request", "A choice needs `options`.");
      let head = "[choice]";
      if (item.args && typeof item.args === "object") {
        let block = {kind: "command", name: "choice", args: [], lines: ["[choice]"], id: "choice"} as unknown as CommandBlock;
        for (const [param, raw] of Object.entries(item.args as Record<string, unknown>)) block = withChanges(block, {args: writeParam(block, param, argValue(raw, `choice ${param}`))});
        head = renderBlock(block)[0]!;
      }
      const lines = [`${indent}${head}`];
      for (const option of item.options as {text?: unknown; jump?: unknown; condition?: unknown; items?: unknown}[]) {
        const text = str(option?.text, "an option's text", 2000).trim();
        if (!text) toolError("bad-request", "An option needs text.");
        const jump = option.jump === undefined || option.jump === null ? "" : str(option.jump, "jump", 400).trim();
        const inner = Array.isArray(option.items) ? option.items as StoryItem[] : [];
        if (jump && inner.length > 0) toolError("bad-request", `Option "${text}" has both a jump and lines: give one (lines, then a jump command if needed).`);
        const condition = option.condition === undefined || option.condition === null ? null : conditionText(option.condition, types) || null;
        lines.push(`${indent}${formatChoiceOption({text, target: jump, condition})}`);
        for (const child of inner) lines.push(...itemLines(child, depth + 1, types));
      }
      lines.push(`${indent}[endchoice]`);
      return lines;
    }
  }
  return toolError("bad-request", `Unknown item type ${String(item?.type)}; use say, narration, command, variable, set, if, label, choice, comment, blank or raw.`);
}

export function itemsLines(items: unknown, types: VariableTypes = new Map()): string[] {
  if (!Array.isArray(items) || items.length === 0) toolError("bad-request", "`items` must list at least one line.");
  return (items as StoryItem[]).flatMap((item) => itemLines(item, 0, types));
}

/** The project's Story variables by name with their types, this scene's as it is now included. */
export async function variableTypesFor(scenePath: string, text: string): Promise<VariableTypes> {
  const {scanProject, scanText} = await import("@/workspaces/story/scan");
  const scan = await scanProject().catch(() => null);
  const here = {variables: [], labels: new Map(), subroutines: new Map(), texts: new Map()} as Parameters<typeof scanText>[2];
  scanText(scenePath, text, here);
  return new Map([...(scan?.variables ?? []), ...here.variables].map((variable) => [variable.name, variable.type]));
}

// Editing --------------------------------------------------------------------------------

const refusalWords: Record<string, string> = {
  unclosed: "the scene has a block that is never closed; fix that first",
  brokenBlocks: "the scene's blocks do not match up (a choice or [if] is broken); fix that first",
  speakerOthers: "it would make lines say something under another speaker",
  subroutineMove: "it would move lines into or out of a subroutine",
  macroMove: "it would move lines into or out of a custom command",
  contextOthers: "it would move other lines into another branch or block",
  nothing: "there is nothing to change there",
  duplicateLabel: "it would make a label that already exists",
  unbalanced: "it would leave a block unclosed",
  blockAcrossOption: "a block would cross from one option into another",
  elseInLoop: "an [else] would end up in a loop",
  choiceShape: "it would break a choice",
};

function refused(reason: RowsRefusal | string, op: number): never {
  return toolError("refused", `Operation ${op + 1} was refused: ${refusalWords[reason] ?? reason}. Nothing was written.`, {operation: op + 1, reason});
}

const stageWords: Record<string, string> = {
  macro: "the stage there is set by a custom command; change that command instead",
  computed: "the value there is worked out by the Story (a variable or a parameter)",
  structure: "it would change who says a line or which branch it is in",
  noRow: "no line before it shows that character",
  here: "nothing can be written there",
  lineOffset: "a dialogue line takes a named position only",
};

interface Working {
  model: StoryDocumentModel;
  text: string;
  /** For each line of `text`: the line of the scene before the call, or -1 for a written line. */
  origins: number[];
  /** Lines carried by a move: their line before the call and now. */
  moved: {from: number; to: number}[];
  /** For each line before the call: where it is in `text`, or -1 when it was written over or removed. */
  forward: Int32Array;
  /** For each line before the last step: where it is after it, or -1. */
  lastStep: Int32Array;
}

const linesOf = (text: string) => text.split(/\r\n|\r|\n/u);

function rebuild(work: Working, text: string, stepOrigins: readonly number[]) {
  const step = new Int32Array(work.origins.length).fill(-1);
  stepOrigins.forEach((from, to) => {
    if (from >= 0 && from < step.length) step[from] = to;
  });
  work.lastStep = step;
  const origins = stepOrigins.map((from) => (from >= 0 ? work.origins[from] ?? -1 : -1));
  const forward = new Int32Array(work.forward.length).fill(-1);
  origins.forEach((original, line) => {
    if (original >= 0) forward[original] = line;
  });
  const moved = work.moved.map((move) => ({from: move.from, to: forward[move.from]!})).filter((move) => move.to >= 0);
  Object.assign(work, {text, model: parseStoryText(text), origins, forward, moved});
}

/** Origins for an edit that is no paste or delete: unchanged lines keep theirs. */
function diffOrigins(before: string, after: string): number[] {
  const map = lineMap(before, after);
  const origins = new Array<number>(linesOf(after).length).fill(-1);
  map.forEach((to, from) => {
    if (to >= 0) origins[to] = from;
  });
  return origins;
}

/** A line of the call's revision, where it is now (0-based), or a refusal. */
function lineNow(work: Working, line: unknown, op: number, what = "line"): number {
  if (!Number.isInteger(line) || (line as number) < 1) toolError("bad-line", `Operation ${op + 1}: ${what} must be a line number from 1.`);
  const original = (line as number) - 1;
  if (original >= work.forward.length) toolError("bad-line", `Operation ${op + 1}: line ${String(line)} is past the end of the scene (${work.forward.length} lines).`);
  const now = work.forward[original]!;
  if (now < 0) toolError("bad-line", `Operation ${op + 1}: line ${String(line)} was already changed by an earlier operation in this call.`, {operation: op + 1});
  return now;
}

function rowsOf(work: Working, from: unknown, to: unknown, op: number): [number, number] {
  const starts = lineStarts(work.model.blocks);
  const first = blockAtLine(starts, lineNow(work, from, op, "from"));
  const last = blockAtLine(starts, lineNow(work, to ?? from, op, "to"));
  if (last < first) toolError("bad-line", `Operation ${op + 1}: \`to\` comes before \`from\`.`);
  return [first, last];
}

function settle(work: Working, edit: ReturnType<typeof pasteRows> | null, kind: "paste" | "delete", op: number): {first: number; last: number} | null {
  if (!edit) refused("nothing", op);
  const settled = settleRowsEdit(work.model, edit!, kind);
  if ("refused" in settled) refused(settled.refused, op);
  const done = settled as Exclude<typeof settled, {refused: RowsRefusal}>;
  rebuild(work, done.text, done.origins ?? diffOrigins(work.text, done.text));
  return done.lines ? {first: done.lines[0], last: done.lines[1]} : null;
}

/** Pastes `lines` after the block holding 0-based line `line` of the current text (null: at the top). */
function insertAfterCurrent(work: Working, line: number | null, lines: string[], op: number) {
  const at = line === null ? 0 : blockAtLine(lineStarts(work.model.blocks), line) + 1;
  return settle(work, pasteRows(work.model.blocks, at, lines), "paste", op);
}

function insertAt(work: Working, afterLine: unknown, lines: string[], op: number) {
  return insertAfterCurrent(work, afterLine === 0 ? null : lineNow(work, afterLine, op, "after"), lines, op);
}

function deleteRows(work: Working, from: unknown, to: unknown, op: number) {
  const blocks = work.model.blocks;
  const [first, last] = rowsOf(work, from, to, op);
  const marker = idsMarkerIndex(blocks);
  if (marker >= first && marker <= last) toolError("refused", `Operation ${op + 1}: the "; @prismatix-ids" line keeps the scene's save identities and cannot be deleted.`);
  const units = widenToUnits(blocks, first, last);
  const whole = wholeBlockDelete(blocks, first, last, units);
  if (whole) {
    const starts = lineStarts(blocks);
    toolError("refused", `Operation ${op + 1}: those lines hold part of a choice or [if] block; to delete the whole block give its lines ${starts[whole.first]! + 1} to ${starts[whole.last]! + blocks[whole.last]!.lines.length} of the current text.`);
  }
  settle(work, deleteUnits(blocks, first, last), "delete", op);
}

function applyStage(work: Working, edit: StageEdit, op: number) {
  if (!edit.ok) toolError("refused", `Operation ${op + 1} was refused: ${stageWords[edit.reason] ?? edit.reason}${edit.line ? ` (line ${edit.line} of the current text)` : ""}.`);
  const done = edit as Extract<StageEdit, {ok: true}>;
  rebuild(work, done.text, diffOrigins(work.text, done.text));
  return {first: done.line - 1, last: done.line - 1};
}

function setText(work: Working, operation: Record<string, unknown>, op: number) {
  const blocks = work.model.blocks;
  const now = lineNow(work, operation.line, op);
  const starts = lineStarts(blocks);
  const row = blockAtLine(starts, now);
  const block = blocks[row]!;
  const text = str(operation.text, "text");
  const indent = indentOfLine(block.lines[0]);
  let lines: string[];
  let from = 0;
  let to = block.lines.length - 1;
  if (block.kind === "dialogue") {
    const speaker = operation.speaker === undefined ? block.speaker : speakerName(operation.speaker);
    const head = formatSpeakerHead(speaker, block.options);
    lines = dialogueLines(speaker, text, indent, head.slice(1 + speaker.length));
  } else if (block.kind === "narration") {
    if (operation.speaker !== undefined) {
      const speaker = speakerName(operation.speaker);
      lines = dialogueLines(speaker, text, indent);
    } else lines = proseToLines(text, indent);
  } else if (block.kind === "speaker") {
    const sub = now - starts[row]!;
    const range = speakerTextRanges(block).find((item) => sub >= item.start && sub <= item.end);
    if (!range || operation.speaker !== undefined) toolError("bad-line", `Operation ${op + 1}: line ${String(operation.line)} is the speaker line of a block; give one of its text lines, or replace the block.`);
    from = range!.start;
    to = range!.end;
    lines = proseToLines(text, indentOfLine(block.lines[from]));
  } else return toolError("bad-line", `Operation ${op + 1}: line ${String(operation.line)} is no dialogue or narration line (it is a ${block.kind}).`);
  const replaced = block.lines.slice();
  replaced.splice(from, to - from + 1, ...lines);
  const next = blocks.slice();
  next[row] = {...parseStoryText(`${replaced.join("\n")}\n`).blocks[0]!, lines: replaced} as StoryBlock;
  const written = serializeBlocks(work.model, next);
  if (choiceShapeProblems(parseStoryText(written).blocks).length > choiceShapeProblems(blocks).length) refused("choiceShape", op);
  rebuild(work, written, diffOrigins(work.text, written));
  return {first: starts[row]! + from, last: starts[row]! + from + lines.length - 1};
}

function setArgs(work: Working, operation: Record<string, unknown>, op: number) {
  const blocks = work.model.blocks;
  const now = lineNow(work, operation.line, op);
  const starts = lineStarts(blocks);
  const row = blockAtLine(starts, now);
  let block = blocks[row]!;
  if (block.kind !== "command") toolError("bad-line", `Operation ${op + 1}: line ${String(operation.line)} is no command (it is a ${block.kind}).`);
  const spec = commandSpec((block as CommandBlock).name);
  const args = operation.args && typeof operation.args === "object" ? Object.entries(operation.args as Record<string, unknown>) : [];
  if (args.length === 0) toolError("bad-request", `Operation ${op + 1}: \`args\` names no argument.`);
  if (spec?.name === "perform") block = withChanges(block as CommandBlock, {args: editPerform(block as CommandBlock, args)});
  else {
    for (const [param, raw] of args) {
      if (spec && !spec.params.some((item) => item.name === param)) toolError("unknown-argument", `${spec.name} has no argument ${param}. Its arguments: ${spec.params.map((item) => item.name).join(", ")}.`);
      if (spec?.name === "camera" && param === "move") cameraMove(argValue(raw, "camera move"));
      const command = block as CommandBlock;
      block = withChanges(command, {args: writeParam(command, param, argValue(raw, param))});
    }
    checkStageCommand(block as CommandBlock);
  }
  const next = blocks.slice();
  next[row] = block;
  const written = serializeBlocks(work.model, next);
  rebuild(work, written, diffOrigins(work.text, written));
  return {first: starts[row]!, last: starts[row]! + block.lines.length - 1};
}

function stage(work: Working, operation: Record<string, unknown>, op: number) {
  const now = lineNow(work, operation.line, op);
  const row = blockAtLine(lineStarts(work.model.blocks), now);
  const character = () => speakerName(operation.character);
  switch (operation.action) {
    case "place":
      return applyStage(work, placeCharacter(work.model, row, character(), str(operation.position, "position", 100), null), op);
    case "show":
      return applyStage(work, showCharacter(work.model, row, character(), operation.position === undefined ? undefined : str(operation.position, "position", 100), false), op);
    case "hide":
      return applyStage(work, removeCharacter(work.model, row, character()), op);
    case "expression":
      return applyStage(work, setExpression(work.model, row, character(), str(operation.expression, "expression", 200)), op);
    case "background":
      return applyStage(work, setBackground(work.model, row, str(operation.asset, "asset", 400), "replace"), op);
  }
  return toolError("bad-request", `Operation ${op + 1}: action must be place, show, hide, expression or background.`);
}

function moveRows(work: Working, operation: Record<string, unknown>, op: number) {
  const blocks = work.model.blocks;
  const [first, last] = rowsOf(work, operation.from, operation.to, op);
  const units = widenToUnits(blocks, first, last);
  if (!units) refused("nothing", op);
  const marker = idsMarkerIndex(blocks);
  if (marker >= units!.first && marker <= units!.last) toolError("refused", `Operation ${op + 1}: the "; @prismatix-ids" line cannot move.`);
  const starts = lineStarts(blocks);
  const firstLine = starts[units!.first]!;
  const cutLines = blocks.slice(units!.first, units!.last + 1).flatMap((block) => block.lines);
  const cutOrigins = work.origins.slice(firstLine, firstLine + cutLines.length);
  // The target is read before the cut, as the assistant gave it.
  const target = operation.after === 0 ? null : lineNow(work, operation.after, op, "after");
  if (target !== null && target >= firstLine && target < firstLine + cutLines.length) toolError("bad-line", `Operation ${op + 1}: \`after\` is inside the lines being moved.`);
  settle(work, deleteUnits(blocks, units!.first, units!.last), "delete", op);
  const afterCut = target === null ? null : work.lastStep[target]!;
  if (afterCut !== null && afterCut < 0) toolError("bad-line", `Operation ${op + 1}: line ${String(operation.after)} goes with the lines being moved.`);
  const placed = insertAfterCurrent(work, afterCut, cutLines.map((line) => line.trimStart()), op);
  if (!placed) return null;
  // The pasted lines are the lines cut: they keep their identities (the editor's cut and paste).
  let index = 0;
  for (let line = placed.first; line <= placed.last && index < cutLines.length; line += 1) {
    if (work.text.split(/\r\n|\r|\n/u)[line]?.trim() !== cutLines[index]!.trim()) continue;
    const original = cutOrigins[index]!;
    if (original >= 0) {
      work.origins[line] = original;
      work.forward[original] = line;
      work.moved.push({from: original, to: line});
    }
    index += 1;
  }
  return placed;
}

export interface EditContext {
  batch: AiBatch;
  tool: string;
  client: string;
}

export async function editStory(args: {scene?: unknown; revision?: unknown; operations?: unknown}, context: EditContext) {
  const scene = resolveScene(args.scene);
  const before = await sceneText(scene);
  const document = useProject.getState().documents[scene.path];
  if (document?.conflict) toolError("conflict", `${scene.rel} changed on disk outside the Studio; the author has to settle that first.`);
  if (typeof args.revision !== "string" || args.revision !== revisionOf(before))
    toolError("conflict", `${scene.rel} changed since you read it (the author may be editing it). Read it again and redo the change.`, {revision: revisionOf(before)});
  const typing = editorProbes.typing?.(scene.path) ?? null;
  if (typing !== null) toolError("author-editing", `The author is typing in ${scene.rel} (line ${typing}). Try again in a moment, or work on another scene.`, {line: typing});
  if (!Array.isArray(args.operations) || args.operations.length === 0) toolError("bad-request", "`operations` must list at least one change.");
  const model = parseStoryText(before);
  const count = linesOf(before).length;
  const work: Working = {model, text: before, origins: Array.from({length: count}, (_, index) => index), moved: [], forward: Int32Array.from({length: count}, (_, index) => index), lastStep: new Int32Array(0)};
  const written: {op: number; kind: string; lines: [number, number] | null}[] = [];
  const types = await variableTypesFor(scene.path, before);
  // A [perform] is checked against the project's performances: read them when the call may write one.
  performancesNow = /perform/u.test(JSON.stringify(args.operations)) || /\[\s*perform\b/u.test(before) ? await performanceCatalog() : {known: false, performances: []};
  (args.operations as Record<string, unknown>[]).forEach((operation, op) => {
    const kind = String(operation?.op);
    let lines: {first: number; last: number} | null = null;
    switch (kind) {
      case "insert":
        if (operation.after === undefined) toolError("bad-request", `Operation ${op + 1}: insert needs \`after\` (0 for the top).`);
        lines = insertAt(work, operation.after, itemsLines(operation.items, types), op);
        break;
      case "replace": {
        const items = itemsLines(operation.items, types);
        const [first] = rowsOf(work, operation.from, operation.to, op);
        const anchor = lineStarts(work.model.blocks)[first]!;
        deleteRows(work, operation.from, operation.to, op);
        const above = anchor === 0 ? null : work.lastStep[anchor - 1]!;
        if (above !== null && above < 0) toolError("bad-line", `Operation ${op + 1}: the line above the replaced lines went with them.`);
        lines = insertAfterCurrent(work, above, items, op);
        break;
      }
      case "delete":
        deleteRows(work, operation.from, operation.to, op);
        break;
      case "move":
        if (operation.after === undefined) toolError("bad-request", `Operation ${op + 1}: move needs \`after\` (0 for the top).`);
        lines = moveRows(work, operation, op);
        break;
      case "set_args":
        lines = setArgs(work, operation, op);
        break;
      case "set_text":
        lines = setText(work, operation, op);
        break;
      case "stage":
        lines = stage(work, operation, op);
        break;
      default:
        toolError("bad-request", `Operation ${op + 1}: op must be insert, replace, delete, move, set_args, set_text or stage.`);
    }
    written.push({op: op + 1, kind, lines: lines ? [lines.first, lines.last] : null});
  });
  if (work.text === before) return {scene: scene.id ?? scene.rel, file: scene.rel, revision: revisionOf(before), changed: false, operations: [], problems: []};
  // One write: one undo step, joined with the rest of this request.
  if (!writeWithHistory(scene.path, work.text, {group: storyGroup(context.batch)})) toolError("failed", "The scene could not be written.");
  noteStoryEdited(scene.path);
  noteRowsEdit(scene.path, work.origins, work.moved);
  // Lines written by earlier operations, where they ended up.
  const final = linesOf(work.text).length;
  const operations = written.map((item) => ({op: item.op, kind: item.kind, ...(item.lines ? {lines: [Math.min(final, item.lines[0] + 1), Math.min(final, item.lines[1] + 1)]} : {})}));
  recordChange({batch: context.batch.id, tool: context.tool, client: context.client, kind: "story", summary: t(assistantMessages, "change.story", {scene: scene.id ?? scene.rel}), files: [{path: scene.path, before, after: work.text}]});
  const problems = await checkScene(scene, work.text);
  return {scene: scene.id ?? scene.rel, file: scene.rel, revision: revisionOf(work.text), changed: true, operations, problems};
}

/** The live check of a scene as written now (the Story editor's own check). */
export async function checkScene(scene: SceneRef, text: string, locale = "en"): Promise<ProblemOut[]> {
  const root = useProject.getState().root;
  if (!root) return [];
  try {
    const result = await storyBridge.check(root, scene.path, text, Date.now());
    return problemsOf(result.diagnostics.map((item) => ({...item, file: scene.path})), locale);
  } catch (error) {
    if (error instanceof McpToolError) throw error;
    return [];
  }
}
