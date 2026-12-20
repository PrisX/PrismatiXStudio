import {parseStoryText, renderBlock, withChanges} from "@/lib/story/parse";
import {readParam, writeParam} from "@/lib/story/edit";
import {encodeStoryArgValue} from "@/lib/story/sdk/story-syntax.js";
import type {CommandBlock} from "@/lib/story/model";
import {durationMs} from "@/lib/story/staging";
import {cameraMoveDefaultMs, isCameraMove, movesTakingAmount, movesTakingWho} from "@/lib/story/camera-depth";
import {actionPreset, expandAction, flashDuration, trackDuration} from "@/lib/motion/actions";
import {
  formatMs, freePerformanceName, performanceLanguages, performanceNamePattern, performanceStepCommands, stockPerformanceNames,
  type Performance, type PerformanceParameter, type PerformanceStep, type Words,
} from "@/lib/story/performances";
import type {ProjectManifest} from "@/lib/project/types";

// The Performances editor's document model (no React): a performance's steps
// as timed bars, read from and written back into each step's one Story
// command with the Story's own argument rules (lib/story/edit.ts), so a
// moved bar or a dragged end changes exactly the time the engine reads.
// Also: copies, new performances, registering a file in prismatix.json, the
// checks the editor shows while editing, and the undo history's steps.

/** The engine's limits (story-performances.ts). */
export const performanceLimits = {lengthMs: 60_000, steps: 64} as const;
/** Bars snap to this many milliseconds (hold Alt for none). */
export const snapStepMs = 50;
export const parameterNamePattern = /^[a-z][a-z0-9]*$/u;
export const parameterKinds = ["who", "number", "color", "text"] as const;

export type StepCommand = (typeof performanceStepCommands)[number];

export const isStepCommand = (name: string | undefined): name is StepCommand =>
  (performanceStepCommands as readonly string[]).includes(name ?? "");

/** A list key for a performance: a stock one by name, a project one by its file. */
export type PerformanceKey = `stock:${string}` | `file:${string}` | `name:${string}`;

export const stockKey = (name: string): PerformanceKey => `stock:${name}`;
export const fileKey = (rel: string): PerformanceKey => `file:${normalizeRel(rel)}`;

/** A project-relative path written with forward slashes and no leading `./`. */
export function normalizeRel(rel: string): string {
  return rel.replace(/\\/gu, "/").replace(/^\.\//u, "");
}

// Steps ------------------------------------------------------------------------------------

/** A step's one command as a Story block; null when it is not exactly one command. */
export function parseStep(command: string): CommandBlock | null {
  const blocks = parseStoryText(command.trim()).blocks.filter((block) => block.kind !== "blank");
  if (blocks.length !== 1 || blocks[0]!.kind !== "command") return null;
  return blocks[0] as CommandBlock;
}

/** The block's line again after its arguments changed. */
export function renderStep(block: CommandBlock): string {
  return renderBlock(block).join(" ").trim();
}

/** A command's text with one argument set (or removed with undefined), as the Story Inspector writes it. */
export function withStepParam(command: string, param: string, value: string | undefined): string {
  const block = parseStep(command);
  if (!block) return command;
  const written = withChanges(block, {args: writeParam(block, param, value)});
  const wanted = value === undefined || value.trim() === "" ? undefined : value.trim();
  if (readParam(written, param) === wanted) return renderStep(written);
  // A word the line would not read back in that place (`[camera move=zoom-in 1s]`): by name instead.
  const args = block.args.filter((arg) => arg.name !== param).map((arg) => ({...arg}));
  if (wanted !== undefined) args.push({name: param, raw: encodeStoryArgValue(wanted)});
  return renderStep(withChanges(block, {args}));
}

export function readStepParam(command: string, param: string): string | undefined {
  const block = parseStep(command);
  return block ? readParam(block, param) : undefined;
}

/** A framed shot's settings ([camera x= y= zoom= …]); a named move takes none of them. */
const cameraShotParams = ["x", "y", "zoom", "rotate", "focus", "blur", "sway"];

/** A camera step is a named move or a framed shot, as the Story's camera block is; an empty one is a move. */
export function cameraStepMode(command: string): "move" | "shot" {
  if (readStepParam(command, "move") !== undefined) return "move";
  return cameraShotParams.some((name) => readStepParam(command, name) !== undefined) ? "shot" : "move";
}

/**
 * Whether a setting does anything in this step: a camera move has no x, y,
 * zoom, rotate, focus, blur or sway, and who and amount only with the moves
 * that take them; a framed shot has no move. A move taken from one of the
 * performance's fields keeps who and amount.
 */
export function stepParamApplies(command: string, text: string, param: string): boolean {
  if (command !== "camera") return true;
  if (cameraStepMode(text) === "shot") return !["move", "target", "amount"].includes(param);
  if (cameraShotParams.includes(param)) return false;
  const move = readStepParam(text, "move");
  if (!isCameraMove(move)) return true;
  if (param === "target") return movesTakingWho.has(move);
  if (param === "amount") return movesTakingAmount.has(move);
  return true;
}

/**
 * A camera step made a named move (push-in) or a framed shot (zoom 1.2); its
 * time, curve and wait stay, by name, as the Story's camera block keeps them.
 */
export function setCameraStepMode(command: string, mode: "move" | "shot"): string {
  const block = parseStep(command);
  if (!block || cameraStepMode(command) === mode) return command;
  const kept = ["duration", "ease", "wait"].flatMap((name) => {
    const value = readParam(block, name);
    return value === undefined ? [] : [{name, raw: encodeStoryArgValue(value)}];
  });
  return renderStep(withChanges(block, {args: mode === "move" ? [{raw: "push-in"}, ...kept] : [...kept, {name: "zoom", raw: "1.2"}]}));
}

/** A camera step's move changed: who and amount go when the new move takes neither. */
export function setCameraStepMove(command: string, move: string | undefined): string {
  let text = withStepParam(command, "move", move);
  if (isCameraMove(move) && !movesTakingWho.has(move)) text = withStepParam(text, "target", undefined);
  if (isCameraMove(move) && !movesTakingAmount.has(move)) text = withStepParam(text, "amount", undefined);
  return text;
}

export interface StepTiming {
  /** How long the step plays, in milliseconds. */
  durationMs: number;
  /** The time is written in the step (else it is the command's own). */
  written: boolean;
  /** The end can be dragged ([se] has no length of its own). */
  resizable: boolean;
  /** It repeats until told to stop (an act with loop=-1): `durationMs` is one round. */
  endless?: boolean;
}

const dressingDefaults: Record<string, number> = {tone: 800, mask: 800, letterbox: 800, particles: 1000, move: 600, depth: 0, shake: 0};

function integer(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : undefined;
}

function number(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** How long a step plays: its own `duration=` or time word, else the command's default. */
export function stepTiming(command: string): StepTiming {
  const block = parseStep(command);
  if (!block || !isStepCommand(block.name)) return {durationMs: 0, written: false, resizable: false};
  const written = durationMs(readParam(block, "duration"));
  switch (block.name) {
    case "se":
      return {durationMs: 0, written: false, resizable: false};
    case "camera": {
      const move = readParam(block, "move");
      return {durationMs: written ?? (isCameraMove(move) ? cameraMoveDefaultMs(move) : 600), written: written !== undefined, resizable: true};
    }
    case "flash": {
      const loop = Math.max(1, integer(readParam(block, "loop")) ?? 1);
      return {durationMs: Math.round(flashDuration(written ?? 200, loop) * 1000), written: written !== undefined, resizable: true};
    }
    case "act": {
      const loop = integer(readParam(block, "loop")) ?? 1;
      const track = expandAction({preset: readParam(block, "preset") ?? "", size: number(readParam(block, "size")), timeMs: written,
        loop: loop === -1 ? 1 : loop, ease: readParam(block, "ease")});
      return {durationMs: track ? Math.round(trackDuration(track) * 1000) : written ?? 0, written: written !== undefined, resizable: track !== null,
        ...(loop === -1 ? {endless: true} : {})};
    }
    default:
      return {durationMs: written ?? dressingDefaults[block.name] ?? 600, written: written !== undefined, resizable: true};
  }
}

/** A step with its play time set to `ms` (a flash's cycle and an act's segment are scaled to fit). */
export function withStepDuration(command: string, ms: number): string {
  const block = parseStep(command);
  if (!block || !isStepCommand(block.name) || block.name === "se") return command;
  const target = Math.max(0, Math.round(ms));
  if (block.name === "flash") {
    const loop = Math.max(1, integer(readParam(block, "loop")) ?? 1);
    return withStepParam(command, "duration", formatMs(Math.max(2, Math.round(target / loop))));
  }
  if (block.name === "act") {
    const timing = stepTiming(command);
    // The time written is the preset's segment time; none written, the preset's own.
    const base = durationMs(readParam(block, "duration")) ?? actionPreset(readParam(block, "preset") ?? "")?.timeMs ?? 0;
    if (timing.durationMs <= 0 || base <= 0) return command;
    return withStepParam(command, "duration", formatMs(Math.max(1, Math.round((base * target) / timing.durationMs))));
  }
  return withStepParam(command, "duration", formatMs(target));
}

/** Milliseconds rounded to the snap (or to a whole millisecond). */
export function snapMs(ms: number, snap = true): number {
  return snap ? Math.round(ms / snapStepMs) * snapStepMs : Math.round(ms);
}

/** The `%name` parameters a step uses. */
export function stepParameterRefs(command: string): string[] {
  return [...new Set([...command.matchAll(/%([A-Za-z_][A-Za-z0-9_]*)/gu)].map((match) => match[1]!))];
}

/** A step with its parameters filled in (the preview's sample values; an empty one leaves its word out). */
export function substituteParameters(command: string, values: Record<string, string>): string {
  return command.replace(/%([A-Za-z_][A-Za-z0-9_]*)/gu, (whole, name: string) => (Object.hasOwn(values, name) ? values[name]! : whole))
    .replace(/[ \t]{2,}/gu, " ").replace(/ \]$/u, "]");
}

/** A new step of a command: a typical use, its target the performance's `who` when it has one. */
export function stepTemplate(command: StepCommand, options: {who?: string; se?: string} = {}): string {
  const who = options.who ? `%${options.who}` : undefined;
  switch (command) {
    case "camera": return who ? `[camera push-in ${who} amount=0.4 duration=600ms ease=outCubic]` : "[camera push-in amount=0.4 duration=600ms ease=outCubic]";
    case "depth": return "[depth bg far 600ms]";
    case "shake": return "[shake 300ms 8]";
    case "flash": return "[flash color=FFFFFF alpha=0.7 duration=200ms]";
    case "act": return `[act ${who ?? "%who"} jump]`;
    case "move": return `[move ${who ?? "%who"} center duration=600ms]`;
    case "tone": return "[tone sepia duration=800ms]";
    case "mask": return "[mask vignette duration=800ms]";
    case "letterbox": return "[letterbox on 800ms]";
    case "particles": return "[particles petals 1s]";
    case "se": return options.se ? `[se ${options.se}]` : "[se]";
  }
}

/** The step commands that are about someone ([act]/[move] need who; a template writes %who). */
export const stepsNeedingWho: ReadonlySet<string> = new Set(["act", "move"]);

/** The `who` parameter a new performance step may use: labels in the four languages (the engine's stock wording). */
export const whoParameter = (optional: boolean): PerformanceParameter => ({
  name: "who", kind: "who", labels: {"zh-TW": "對象", "zh-CN": "对象", ja: "対象", en: "Who"}, ...(optional ? {default: ""} : {}),
});

// Performance edits ------------------------------------------------------------------------

const clampAt = (performance: Performance, at: number) => Math.min(performance.length, Math.max(0, Math.round(at)));

export function moveStep(performance: Performance, index: number, at: number): Performance {
  const step = performance.steps[index];
  if (!step) return performance;
  const steps = performance.steps.slice();
  steps[index] = {...step, at: clampAt(performance, at)};
  return {...performance, steps};
}

export function resizeStep(performance: Performance, index: number, ms: number): Performance {
  const step = performance.steps[index];
  if (!step) return performance;
  const steps = performance.steps.slice();
  steps[index] = {...step, command: withStepDuration(step.command, ms)};
  return {...performance, steps};
}

export function setStepCommand(performance: Performance, index: number, command: string): Performance {
  const step = performance.steps[index];
  if (!step || step.command === command) return performance;
  const steps = performance.steps.slice();
  steps[index] = {...step, command};
  return {...performance, steps};
}

export function addStep(performance: Performance, step: PerformanceStep): {performance: Performance; index: number} {
  return {performance: {...performance, steps: [...performance.steps, {...step, at: clampAt(performance, step.at)}]}, index: performance.steps.length};
}

/** A copy right after the step (where the original ends, within the length). */
export function duplicateStep(performance: Performance, index: number): {performance: Performance; index: number} {
  const step = performance.steps[index];
  if (!step) return {performance, index};
  const at = clampAt(performance, step.at + stepTiming(step.command).durationMs);
  const steps = performance.steps.slice();
  steps.splice(index + 1, 0, {...step, at});
  return {performance: {...performance, steps}, index: index + 1};
}

export function removeStep(performance: Performance, index: number): Performance {
  if (!performance.steps[index]) return performance;
  return {...performance, steps: performance.steps.filter((_, at) => at !== index)};
}

/** A new length; steps that would start after it move to the end. */
export function setLength(performance: Performance, ms: number): Performance {
  const length = Math.min(performanceLimits.lengthMs, Math.max(0, Math.round(ms)));
  return {...performance, length, steps: performance.steps.map((step) => (step.at > length ? {...step, at: length} : step))};
}

/** Where the last step ends: the length that would fit them all. */
export function contentEnd(performance: Pick<Performance, "steps">): number {
  return performance.steps.reduce((end, step) => Math.max(end, step.at + stepTiming(step.command).durationMs), 0);
}

/** A parameter renamed, and every `%old` in the steps with it. */
export function renameParameter(performance: Performance, from: string, to: string): Performance {
  if (from === to) return performance;
  const pattern = new RegExp(`%${from}(?![A-Za-z0-9_])`, "gu");
  return {
    ...performance,
    parameters: performance.parameters.map((parameter) => (parameter.name === from ? {...parameter, name: to} : parameter)),
    steps: performance.steps.map((step) => ({...step, command: step.command.replace(pattern, `%${to}`)})),
  };
}

/** A name for a new parameter of `kind`: the kind's own word, else with a number. */
export function freeParameterName(performance: Pick<Performance, "parameters">, base: string): string {
  const taken = new Set(performance.parameters.map((parameter) => parameter.name));
  const clean = base.toLowerCase().replace(/[^a-z0-9]+/gu, "") || "value";
  const start = /^[a-z]/u.test(clean) ? clean : `p${clean}`;
  if (!taken.has(start)) return start;
  for (let index = 2; ; index += 1) if (!taken.has(`${start}${index}`)) return `${start}${index}`;
}

// New performances -------------------------------------------------------------------------

/** Names taken: every stock one and every listed one (a project file with a stock name replaces it on purpose, never by a copy). */
export function takenNames(performances: readonly Pick<Performance, "name">[]): Set<string> {
  return new Set([...stockPerformanceNames, ...performances.map((performance) => performance.name)]);
}

/** A project copy of any performance: a free name, the labels with `suffix` in each language, no file yet. */
export function duplicatePerformance(source: Performance, taken: Iterable<string>, suffix: Words): Performance {
  const labels: Words = {};
  for (const language of performanceLanguages) {
    const word = source.labels[language] ?? source.labels.en ?? source.name;
    labels[language] = `${word}${suffix[language] ?? ""}`;
  }
  return {
    name: freePerformanceName(source.name, taken),
    labels,
    ...(source.description ? {description: {...source.description}} : {}),
    parameters: source.parameters.map((parameter) => ({...parameter, labels: {...parameter.labels}})),
    length: source.length,
    steps: source.steps.map((step) => ({...step})),
  };
}

/** A new performance: one white flash to start from (a performance has at least one step). */
export function emptyPerformance(name: string, labels: Words): Performance {
  return {name, labels: {...labels}, parameters: [], length: 1000, steps: [{at: 0, command: "[flash color=FFFFFF alpha=0.6 duration=200ms]"}]};
}

/** prismatix.json with the file listed in `storyPerformances` once. */
export function withPerformanceRegistered(manifest: ProjectManifest, rel: string): ProjectManifest {
  const file = normalizeRel(rel);
  const listed = manifest.storyPerformances ?? [];
  if (listed.some((item) => normalizeRel(item) === file)) return manifest;
  return {...manifest, storyPerformances: [...listed, file]};
}

/** prismatix.json without the file (the list goes when it is empty). */
export function withoutPerformanceRegistered(manifest: ProjectManifest, rel: string): ProjectManifest {
  const file = normalizeRel(rel);
  const listed = (manifest.storyPerformances ?? []).filter((item) => normalizeRel(item) !== file);
  const next = {...manifest};
  if (listed.length > 0) next.storyPerformances = listed;
  else delete next.storyPerformances;
  return next;
}

// Checks while editing ---------------------------------------------------------------------

/** What is wrong, as a message of the Motion table and the step or parameter it is about. */
export interface PerformanceIssue {
  key: "perf.issue.labels" | "perf.issue.name" | "perf.issue.nameTaken" | "perf.issue.length" | "perf.issue.noSteps" | "perf.issue.tooManySteps" |
    "perf.issue.afterEnd" | "perf.issue.notCommand" | "perf.issue.notStep" | "perf.issue.waits" | "perf.issue.unknownParameter" |
    "perf.issue.parameterName" | "perf.issue.parameterLabels" | "perf.issue.parameterTwice" | "perf.issue.parameterKind";
  /** What to do: a key of the same table. */
  fix: "perf.fix.labels" | "perf.fix.name" | "perf.fix.nameTaken" | "perf.fix.length" | "perf.fix.noSteps" | "perf.fix.tooManySteps" |
    "perf.fix.afterEnd" | "perf.fix.notCommand" | "perf.fix.waits" | "perf.fix.unknownParameter" | "perf.fix.parameterName" | "perf.fix.parameterLabels";
  values?: Record<string, string | number>;
  step?: number;
  parameter?: number;
}

/** The engine's rules for a `.pxperform` (story-performances.ts) checked as the author edits, each with what to do. */
export function checkPerformance(performance: Performance, others: Iterable<string> = []): PerformanceIssue[] {
  const issues: PerformanceIssue[] = [];
  if (!performanceNamePattern.test(performance.name)) issues.push({key: "perf.issue.name", fix: "perf.fix.name"});
  else if (new Set(others).has(performance.name)) issues.push({key: "perf.issue.nameTaken", fix: "perf.fix.nameTaken", values: {name: performance.name}});
  if (!performanceLanguages.every((language) => (performance.labels[language] ?? "").trim() !== "")) issues.push({key: "perf.issue.labels", fix: "perf.fix.labels"});
  if (!(performance.length > 0) || performance.length > performanceLimits.lengthMs) issues.push({key: "perf.issue.length", fix: "perf.fix.length"});
  if (performance.steps.length === 0) issues.push({key: "perf.issue.noSteps", fix: "perf.fix.noSteps"});
  if (performance.steps.length > performanceLimits.steps) issues.push({key: "perf.issue.tooManySteps", fix: "perf.fix.tooManySteps", values: {max: performanceLimits.steps}});
  const names = new Set<string>();
  performance.parameters.forEach((parameter, index) => {
    if (!parameterNamePattern.test(parameter.name)) issues.push({key: "perf.issue.parameterName", fix: "perf.fix.parameterName", parameter: index});
    else if (names.has(parameter.name)) issues.push({key: "perf.issue.parameterTwice", fix: "perf.fix.parameterName", parameter: index});
    names.add(parameter.name);
    if (!(parameterKinds as readonly string[]).includes(parameter.kind)) issues.push({key: "perf.issue.parameterKind", fix: "perf.fix.parameterName", parameter: index});
    if (!performanceLanguages.every((language) => (parameter.labels[language] ?? "").trim() !== ""))
      issues.push({key: "perf.issue.parameterLabels", fix: "perf.fix.parameterLabels", parameter: index});
  });
  performance.steps.forEach((step, index) => {
    if (step.at > performance.length) issues.push({key: "perf.issue.afterEnd", fix: "perf.fix.afterEnd", step: index});
    const block = parseStep(step.command);
    if (!block) issues.push({key: "perf.issue.notCommand", fix: "perf.fix.notCommand", step: index});
    else if (!isStepCommand(block.name)) issues.push({key: "perf.issue.notStep", fix: "perf.fix.notCommand", step: index, values: {command: block.name}});
    else if (block.args.some((arg) => arg.name === "wait")) issues.push({key: "perf.issue.waits", fix: "perf.fix.waits", step: index});
    for (const name of stepParameterRefs(step.command))
      if (!names.has(name)) issues.push({key: "perf.issue.unknownParameter", fix: "perf.fix.unknownParameter", step: index, values: {name}});
  });
  return issues;
}

// Undo history -----------------------------------------------------------------------------

export interface EditHistoryState<T> {
  present: T;
  past: T[];
  future: T[];
  /** The gesture the last step belongs to (a drag stays one step however long it is held). */
  group: string | null;
  at: number;
}

const historyLimit = 200;

/** `next` as a new step, or joined to the last one when it continues the same gesture. */
export function commitEdit<T>(state: EditHistoryState<T>, next: T, group: string | undefined, now: number): EditHistoryState<T> {
  if (next === state.present) return state;
  const joins = group !== undefined && group === state.group && (now - state.at < 1500 || /^drag:/u.test(group));
  return {present: next, past: joins ? state.past : [...state.past, state.present].slice(-historyLimit), future: [], group: group ?? null, at: now};
}

export function undoEdit<T>(state: EditHistoryState<T>): EditHistoryState<T> {
  const previous = state.past.at(-1);
  if (previous === undefined) return state;
  return {present: previous, past: state.past.slice(0, -1), future: [state.present, ...state.future], group: null, at: 0};
}

export function redoEdit<T>(state: EditHistoryState<T>): EditHistoryState<T> {
  const next = state.future[0];
  if (next === undefined) return state;
  return {present: next, past: [...state.past, state.present], future: state.future.slice(1), group: null, at: 0};
}
