import {decodeValue} from "@/lib/story/args";
import {parseFlowTarget} from "@/lib/story/analyze";
import {commandSpec, type CommandCategory} from "@/lib/story/catalog";
import {assignment, readParam} from "@/lib/story/edit";
import type {ChoiceOption, CommandBlock, OptionBlock, StoryBlock, StoryDocumentModel} from "@/lib/story/model";
import {choiceStructure, optionRowsOf} from "@/lib/story/flat";
import {shownStoryText} from "@/lib/story/parse";
import {applyBlock, emptyStage, type StageState} from "@/lib/story/stage";
import {transitionHolds} from "@/lib/story/staging";
import {inlineWaitMs, interpolate, lineClicks, stripMarkup} from "@/components/stage/markup";
import {decodeStoryValue, evaluateCondition, evaluateValue, formatStoryValue, type StoryValue} from "./expression";

// The in-Studio storyboard player: walks a Story the way the Player would,
// following labels, jumps, calls, choices and conditions across scenes, and
// records every shown line and command as a step on a timeline. The stage
// and variables at any step are rebuilt from nearby checkpoints, so scrubbing
// a long route stays instant.

export interface StoryboardScene {
  id: string;
  title: string;
  path: string;
  model: StoryDocumentModel;
}

export interface StoryboardSource {
  /** Scenes in reading order (the story index order); `scene=next` follows it. */
  scenes: StoryboardScene[];
  /** Catalog variables (game.pxgame) with their defaults. */
  variables?: {name: string; value: StoryValue}[];
}

export interface StoryboardStart {
  sceneId: string;
  label?: string;
  /** 1-based source line; the step at or after it. */
  line?: number;
}

export type StepKind = "text" | "command" | "choice";

export type MarkKind = "scene" | "label" | "chapter" | "bg" | "bgm" | "choice";

export interface StepMark {
  kind: MarkKind;
  text: string;
}

export type NoteKind =
  | "condition-unknown"
  | "choice-condition-unknown"
  | "choice-unavailable"
  | "replayed"
  | "branch";

export interface StepNote {
  kind: NoteKind;
  detail: string;
}

export interface ChoiceView {
  text: string;
  label?: string;
  scene?: string;
  condition: string | null;
  /** False when its condition is false; unknown conditions count as available. */
  available: boolean;
  unknown?: string;
  line: number;
}

export interface StepChoice {
  /** The n-th choice met on this route (decisions are stored by it). */
  ordinal: number;
  options: ChoiceView[];
  /** The option followed, or null when the route stops here waiting. */
  chosen: number | null;
  /** The author picked it (otherwise the first available option is assumed). */
  decided: boolean;
}

export interface Step {
  index: number;
  sceneId: string;
  blockIndex: number;
  /** Text line inside a multi-line speaker block. */
  sub: number;
  /** 1-based source line. */
  line: number;
  kind: StepKind;
  category: CommandCategory;
  /** Command name ("bg", "jump"...), or "line" for text. */
  name: string;
  speaker: string | null;
  /** Text with `{variables}` filled in (markup kept). */
  text?: string;
  /** Characters the typewriter reveals. */
  textLength: number;
  inlineWaitMs: number;
  /** Click waits (`[w]`) inside the line. */
  clickWaits?: number;
  /** The line goes on by itself once shown (`[nw]`). */
  noWait?: boolean;
  /** Time a command holds the story (transitions, waits). */
  fixedMs: number;
  marks: StepMark[];
  notes: StepNote[];
  assign?: {name: string; value: StoryValue}[];
  choice?: StepChoice;
}

export type EndingKind = "end" | "eof" | "choice" | "limit" | "loop" | "missing" | "return" | "empty";

export interface Trace {
  steps: Step[];
  ending: {kind: EndingKind; sceneId?: string; detail?: string; line?: number};
  /** Initial variable values (catalog + every [var]). */
  initial: Map<string, StoryValue>;
  checkpoints: Map<number, Snapshot>;
  scenes: Map<string, PreparedScene>;
}

export interface Snapshot {
  stage: StageState;
  vars: Map<string, StoryValue>;
}

export interface PreparedScene {
  scene: StoryboardScene;
  /** First source line of each block. */
  lines: number[];
  labels: Map<string, number>;
  /** [if] block -> its branches (if/elseif/else block indexes) and the [endif]. */
  ifGroups: Map<number, {branches: {index: number; condition: string | null}[]; end: number}>;
  /** [elseif]/[else] block -> the matching [endif], to leave a finished branch. */
  branchEnd: Map<number, number>;
}

const checkpointEvery = 32;
const maxSteps = 30_000;
const maxVisits = 2_000;

// Preparation --------------------------------------------------------------

const prepared = new WeakMap<StoryDocumentModel, PreparedScene>();

export function prepareScene(scene: StoryboardScene): PreparedScene {
  const cached = prepared.get(scene.model);
  if (cached && cached.scene.id === scene.id) return cached;
  const lines: number[] = [];
  const labels = new Map<string, number>();
  const ifGroups: PreparedScene["ifGroups"] = new Map();
  const branchEnd = new Map<number, number>();
  const stack: {start: number; branches: {index: number; condition: string | null}[]}[] = [];
  let line = 1;
  scene.model.blocks.forEach((block, index) => {
    lines.push(line);
    line += block.lines.length;
    if (block.kind === "label" && !labels.has(block.name)) labels.set(block.name, index);
    if (block.kind !== "command") return;
    if (block.name === "if") stack.push({start: index, branches: [{index, condition: conditionOf(block)}]});
    else if (block.name === "elseif") stack[stack.length - 1]?.branches.push({index, condition: conditionOf(block)});
    else if (block.name === "else") stack[stack.length - 1]?.branches.push({index, condition: null});
    else if (block.name === "endif") {
      const group = stack.pop();
      if (!group) return;
      ifGroups.set(group.start, {branches: group.branches, end: index});
      for (const branch of group.branches.slice(1)) branchEnd.set(branch.index, index);
    }
  });
  const result = {scene, lines, labels, ifGroups, branchEnd};
  prepared.set(scene.model, result);
  return result;
}

function conditionOf(block: CommandBlock): string {
  return block.args.map((arg) => (arg.name === undefined ? arg.raw : `${arg.name}=${arg.raw}`)).join(" ");
}

/** The last [transition.default] above `index` in the file (what a [bg] without a style uses): its style and time. */
export function sceneDefaultTransition(blocks: readonly StoryBlock[], index: number): {style?: string; duration?: string} | undefined {
  for (let row = index - 1; row >= 0; row -= 1) {
    const block = blocks[row];
    if (block?.kind === "command" && block.name === "transition.default") return {style: readParam(block, "style"), duration: readParam(block, "duration")};
  }
  return undefined;
}

/** `500ms`, `1.5s`, `2` (ms) as Story writes durations. */
export function parseStoryDuration(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^(\d+(?:\.\d*)?|\.\d+)(ms|s)?$/u.exec(value.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  return match[2] === "s" ? amount * 1000 : amount;
}

/**
 * How long a command holds the story before the next line, as the Player
 * plays it (engine b873de50). On [bg], [show], [hide] and [face] a dissolve
 * is the command's own fade and the story goes on at once; any other style
 * plays over the whole screen and the story waits for it (500 ms when no
 * time is given). A [bg] without a style takes the scene's
 * [transition.default] (`sceneDefault`: its style and time).
 */
export function commandHoldMs(block: CommandBlock, sceneDefault?: {style?: string; duration?: string}): number {
  const read = (name: string) => readParam(block, name);
  const duration = parseStoryDuration(read("duration"));
  const off = (name: string) => read(name) === "false";
  switch (block.name) {
    case "wait":
      // Without a time it waits for a click: auto mode moves on after its usual wait.
      return duration ?? defaultPlayback.autoWaitMs;
    case "bg": {
      const style = read("transition") ?? sceneDefault?.style;
      if (!transitionHolds(style)) return 0;
      return duration ?? parseStoryDuration(read("transition") === undefined ? sceneDefault?.duration : undefined) ?? 500;
    }
    case "show":
    case "hide":
    case "face":
      if (block.name === "hide" && block.args.some((arg) => arg.name === "image")) return 0;
      return transitionHolds(read("transition")) ? duration ?? 500 : 0;
    case "move":
      return read("wait") === "true" ? duration ?? 600 : 0;
    case "camera":
      return off("wait") ? 0 : duration ?? 600;
    case "transition":
      return off("wait") || read("style") === "none" ? 0 : duration ?? 500;
    case "shake":
      return duration ?? 630;
    case "flash":
      return (duration ?? 200) * Math.max(1, Number(read("loop") ?? 1) || 1);
    case "image":
    case "image.hide":
      return duration ?? 0;
    case "hud":
      return duration ?? 200;
    case "video":
      return 4000;
    case "motion":
    case "timeline":
      return read("await") === "true" ? 1500 : 0;
    default:
      return 0;
  }
}

function categoryOf(block: StoryBlock): CommandCategory {
  if (block.kind === "command") return commandSpec(block.name)?.category ?? "system";
  if (block.kind === "choiceHead" || block.kind === "option" || block.kind === "choiceEnd") return "flow";
  if (block.kind === "macro") return "system";
  return "text";
}

/** Line of each text of a speaker block (continuations share one text). */
function speakerLines(block: Extract<StoryBlock, {kind: "speaker"}>, first: number): number[] {
  const result: number[] = [];
  let index = 1;
  for (let text = 0; text < block.texts.length; text += 1) {
    result.push(first + index);
    while (index < block.lines.length && /(?:^|[^\\])(?:\\\\)*\\$/u.test(block.lines[index]!.trim())) index += 1;
    index += 1;
  }
  return result;
}

function nextScene(order: readonly StoryboardScene[], sceneId: string): string | undefined {
  const index = order.findIndex((scene) => scene.id === sceneId);
  return index >= 0 ? order[index + 1]?.id : undefined;
}

/** Every variable the story declares, with its starting value. */
export function initialVariables(source: StoryboardSource): Map<string, StoryValue> {
  const vars = new Map<string, StoryValue>();
  for (const variable of source.variables ?? []) vars.set(variable.name, variable.value);
  for (const scene of source.scenes) {
    for (const block of scene.model.blocks) {
      if (block.kind !== "command" || block.name !== "var") continue;
      const declared = assignment(block);
      if (!declared || vars.has(declared.name)) continue;
      const type = block.args.find((arg) => arg.name === "type")?.raw;
      const value = decodeStoryValue(declared.value);
      vars.set(declared.name, type === "string" ? declared.value : value);
    }
  }
  return vars;
}

// Replaying one step on a snapshot -----------------------------------------

function applyStep(snapshot: Snapshot, step: Step, scenes: Map<string, PreparedScene>) {
  const block = scenes.get(step.sceneId)?.scene.model.blocks[step.blockIndex];
  if (step.assign) for (const item of step.assign) snapshot.vars.set(item.name, item.value);
  if (!block) return;
  if (step.kind === "text") {
    if (block.kind === "dialogue") applyBlock(snapshot.stage, {...block, text: step.text ?? block.text}, {current: null});
    else applyBlock(snapshot.stage, {id: block.id, kind: "narration", lines: block.lines, text: step.text ?? ""}, {current: step.speaker});
    return;
  }
  if (step.kind === "command" && (block.kind === "command" || block.kind === "credits")) {
    if (block.kind === "command") applyBlock(snapshot.stage, block, {current: null});
    else snapshot.stage.events = ["credits"];
    return;
  }
  snapshot.stage.events = [];
}

function cloneSnapshot(snapshot: Snapshot): Snapshot {
  return {stage: structuredClone(snapshot.stage), vars: new Map(snapshot.vars)};
}

/** Stage and variables after step `index` (-1: before the first step). */
export function stateAt(trace: Trace, index: number): Snapshot {
  const target = Math.min(index, trace.steps.length - 1);
  const base = Math.max(0, Math.floor(Math.max(0, target) / checkpointEvery) * checkpointEvery);
  const checkpoint = trace.checkpoints.get(base) ?? trace.checkpoints.get(0);
  const snapshot = checkpoint ? cloneSnapshot(checkpoint) : {stage: emptyStage(), vars: new Map(trace.initial)};
  for (let at = base; at <= target; at += 1) applyStep(snapshot, trace.steps[at]!, trace.scenes);
  return snapshot;
}

// Building the route --------------------------------------------------------

export interface TraceOptions {
  /** Decisions by choice ordinal. Missing ones take the first available option. */
  decisions?: readonly (number | undefined)[];
  /** Stop at the first undecided choice instead of assuming the first option. */
  stopAtChoices?: boolean;
}

export function buildTrace(source: StoryboardSource, start: StoryboardStart, options: TraceOptions = {}): Trace {
  const scenes = new Map(source.scenes.map((scene) => [scene.id, prepareScene(scene)]));
  const initial = initialVariables(source);
  const steps: Step[] = [];
  const checkpoints = new Map<number, Snapshot>();
  const snapshot: Snapshot = {stage: emptyStage(), vars: new Map(initial)};
  const trace: Trace = {steps, ending: {kind: "eof"}, initial, checkpoints, scenes};
  const decisions = options.decisions ?? [];

  let scene = scenes.get(start.sceneId);
  if (!scene) {
    trace.ending = {kind: "missing", sceneId: start.sceneId, detail: start.sceneId};
    return trace;
  }

  // Where to begin inside the scene.
  let index = 0;
  let startSub = 0;
  if (start.label !== undefined) {
    const at = scene.labels.get(start.label);
    if (at === undefined) {
      trace.ending = {kind: "missing", sceneId: scene.scene.id, detail: `${scene.scene.id}:${start.label}`};
      return trace;
    }
    index = at;
  } else if (start.line !== undefined && start.line > 1) {
    const blocks = scene.scene.model.blocks;
    index = blocks.length;
    for (let at = 0; at < blocks.length; at += 1) {
      const first = scene.lines[at]!;
      const last = first + blocks[at]!.lines.length - 1;
      if (start.line > last) continue;
      index = at;
      const block = blocks[at]!;
      if (block.kind === "speaker" && start.line > first) {
        const subLines = speakerLines(block, first);
        startSub = Math.max(0, subLines.findIndex((value, sub) => start.line! <= value || sub === subLines.length - 1));
      }
      break;
    }
  }

  // Lines before the start are replayed in reading order, as `dev --at` does.
  const pendingMarks: StepMark[] = [{kind: "scene", text: scene.scene.id}];
  const pendingNotes: StepNote[] = [];
  const speaker = {current: null as string | null};
  if (index > 0) {
    for (let at = 0; at < index; at += 1) {
      const block = scene.scene.model.blocks[at]!;
      applyBlock(snapshot.stage, block, speaker);
      if (block.kind === "command" && (block.name === "set" || block.name === "add")) {
        const assigned = assignmentValue(block, snapshot.vars);
        if (assigned) snapshot.vars.set(assigned.name, assigned.value);
      }
    }
    pendingNotes.push({kind: "replayed", detail: `${scene.scene.id}:${scene.lines[index] ?? 1}`});
  }

  const stack: {sceneId: string; index: number}[] = [];
  const visits = new Map<string, number>();
  const choiceVisits = new Set<string>();
  let ordinal = 0;

  const push = (step: Omit<Step, "index" | "marks" | "notes" | "sceneId">) => {
    if (steps.length % checkpointEvery === 0) checkpoints.set(steps.length, cloneSnapshot(snapshot));
    const full: Step = {...step, index: steps.length, sceneId: scene!.scene.id, marks: pendingMarks.splice(0), notes: pendingNotes.splice(0)};
    steps.push(full);
    applyStep(snapshot, full, scenes);
    return full;
  };

  const goTo = (target: {label?: string; scene?: string}): boolean => {
    let sceneId = scene!.scene.id;
    if (target.scene === "next") {
      const next = nextScene(source.scenes, sceneId);
      if (!next) {
        trace.ending = {kind: "end", sceneId, detail: "next"};
        return false;
      }
      sceneId = next;
    } else if (target.scene) sceneId = target.scene;
    const destination = scenes.get(sceneId);
    if (!destination) {
      trace.ending = {kind: "missing", sceneId: scene!.scene.id, detail: target.scene ?? sceneId};
      return false;
    }
    let at = 0;
    if (target.label) {
      const found = destination.labels.get(target.label);
      if (found === undefined) {
        trace.ending = {kind: "missing", sceneId: destination.scene.id, detail: `${destination.scene.id}:${target.label}`};
        return false;
      }
      at = found;
    }
    if (destination !== scene) {
      pendingMarks.push({kind: "scene", text: destination.scene.id});
      speaker.current = null;
    }
    scene = destination;
    index = at;
    return true;
  };

  const lookup = (expression: string) => {
    // A variable, or a calculation in the [set] language; what cannot be worked out here stays as written.
    const found = snapshot.vars.has(expression) ? {value: snapshot.vars.get(expression)!} : evaluateValue(expression, snapshot.vars);
    if (!("value" in found)) return undefined;
    const value = found.value;
    return typeof value === "string" ? value : formatStoryValue(value);
  };
  const decide = (condition: string) => {
    const result = evaluateCondition(condition, snapshot.vars);
    return "value" in result ? result.value : undefined;
  };

  const pushText = (block: StoryBlock, text: string, who: string | null, line: number, sub: number) => {
    const shown = interpolate(text, lookup);
    const clicks = lineClicks(shown);
    push({
      blockIndex: index, sub, line, kind: "text", category: "text", name: "line", speaker: who, text: shown,
      textLength: stripMarkup(shown, decide).replace(/\s+/gu, "").length, inlineWaitMs: inlineWaitMs(shown), fixedMs: 0,
      clickWaits: clicks.waits, ...(clicks.noWait ? {noWait: true} : {}),
    });
    void block;
  };

  const offerChoice = (list: ChoiceView[], line: number, blockIndex: number): {label?: string; scene?: string; chosen: number} | "continue" | "stop" => {
    const key = `${scene!.scene.id}#${blockIndex}`;
    const decided = decisions[ordinal];
    const available = list.findIndex((option) => option.available);
    let chosen: number | null = null;
    if (decided !== undefined && list[decided]) chosen = decided;
    // A menu met again on the same route (a hub) waits for the author.
    else if (available >= 0 && !options.stopAtChoices && !choiceVisits.has(key)) chosen = available;
    choiceVisits.add(key);
    if (chosen !== null && !list[chosen]!.available) pendingNotes.push({kind: "choice-unavailable", detail: list[chosen]!.text});
    for (const option of list) if (option.unknown) pendingNotes.push({kind: "choice-condition-unknown", detail: `${option.condition}: ${option.unknown}`});
    pendingMarks.push({kind: "choice", text: chosen !== null ? list[chosen]!.text : ""});
    push({
      blockIndex, sub: 0, line, kind: "choice", category: "flow", name: "choice", speaker: null, textLength: 0, inlineWaitMs: 0, fixedMs: 0,
      choice: {ordinal, options: list, chosen, decided: decided !== undefined && chosen === decided},
    });
    ordinal += 1;
    // Every option hidden: the Player continues after the menu.
    if (chosen === null && available < 0) return "continue";
    if (chosen === null) {
      trace.ending = {kind: "choice", sceneId: scene!.scene.id, line};
      return "stop";
    }
    return {label: list[chosen]!.label, scene: list[chosen]!.scene, chosen};
  };

  const view = (option: ChoiceOption | {text: string; target: string; condition: string | null}, line: number): ChoiceView => {
    const target = parseFlowTarget(option.target);
    const result: ChoiceView = {text: interpolate(option.text, lookup), ...target, condition: option.condition, available: true, line};
    if (option.condition) {
      const value = evaluateCondition(option.condition, snapshot.vars);
      if ("error" in value) result.unknown = value.error;
      else result.available = value.value;
    }
    return result;
  };

  for (;;) {
    if (steps.length >= maxSteps) {
      trace.ending = {kind: "limit", sceneId: scene.scene.id};
      break;
    }
    const blocks = scene.scene.model.blocks;
    const block = blocks[index];
    if (!block) {
      trace.ending = {kind: "eof", sceneId: scene.scene.id};
      break;
    }
    const visitKey = `${scene.scene.id}#${index}`;
    const visited = (visits.get(visitKey) ?? 0) + 1;
    visits.set(visitKey, visited);
    if (visited > maxVisits) {
      trace.ending = {kind: "loop", sceneId: scene.scene.id, line: scene.lines[index]};
      break;
    }
    const line = scene.lines[index]!;

    if (block.kind === "blank") {
      speaker.current = null;
      index += 1;
      continue;
    }
    if (block.kind === "comment") {
      index += 1;
      continue;
    }
    if (block.kind === "label") {
      pendingMarks.push({kind: "label", text: block.name});
      index += 1;
      continue;
    }
    if (block.kind === "speaker") {
      speaker.current = block.speaker;
      const subLines = speakerLines(block, line);
      for (let sub = startSub; sub < block.texts.length; sub += 1) pushText(block, shownStoryText(block.texts[sub]!), block.speaker, subLines[sub] ?? line, sub);
      startSub = 0;
      index += 1;
      continue;
    }
    if (block.kind === "dialogue") {
      speaker.current = null;
      pushText(block, block.text, block.speaker, line, 0);
      index += 1;
      continue;
    }
    if (block.kind === "narration") {
      pushText(block, shownStoryText(block.text), speaker.current, line, 0);
      index += 1;
      continue;
    }
    if (block.kind === "macro") {
      index += 1;
      continue;
    }
    if (block.kind === "credits") {
      const duration = parseStoryDuration(block.args.find((arg) => arg.name === "duration" || arg.name === undefined)?.raw) ?? 30_000;
      push({blockIndex: index, sub: 0, line, kind: "command", category: "text", name: "credits", speaker: null, textLength: 0, inlineWaitMs: 0, fixedMs: duration});
      index += 1;
      continue;
    }
    if (block.kind === "choiceHead") {
      speaker.current = null;
      const options: ChoiceView[] = [];
      const rows = optionRowsOf(blocks, index).filter((row) => blocks[row]?.kind === "option" && (blocks[row] as OptionBlock).option);
      for (const row of rows) options.push(view((blocks[row] as OptionBlock).option!, scene.lines[row]!));
      const outcome = offerChoice(options, line, index);
      if (outcome === "stop") break;
      const after = choiceStructure(blocks).end.get(index) ?? blocks.length;
      if (outcome === "continue") {
        index = after + 1;
        continue;
      }
      // The chosen option's lines run first; its target (if any) is taken when they end.
      index = rows[outcome.chosen]! + 1;
      continue;
    }
    if (block.kind === "option" || block.kind === "choiceEnd") {
      // The end of a branch (the next option or [endchoice] was reached by running on):
      // the option it belongs to goes to its target, else the story goes on after the choice.
      speaker.current = null;
      const structure = choiceStructure(blocks);
      const head = structure.head[index] ?? -1;
      const rows = head >= 0 ? optionRowsOf(blocks, head) : [];
      const previous = rows.filter((row) => row < index).at(-1);
      const option = previous !== undefined ? (blocks[previous] as OptionBlock).option : undefined;
      const target = option?.target.trim() ? parseFlowTarget(option.target) : null;
      if (target) {
        if (!goTo(target)) break;
        continue;
      }
      index = (head >= 0 ? structure.end.get(head) ?? blocks.length : index) + 1;
      continue;
    }

    if (block.kind !== "command") {
      index += 1;
      continue;
    }

    // Commands.
    const name = block.name;
    const category = categoryOf(block);
    const base = {blockIndex: index, sub: 0, line, kind: "command" as const, category, name, speaker: null, textLength: 0, inlineWaitMs: 0};

    if (name === "if") {
      const group = scene.ifGroups.get(index);
      if (!group) {
        index += 1;
        continue;
      }
      let taken: number | null = null;
      for (const branch of group.branches) {
        if (branch.condition === null) {
          taken = branch.index;
          break;
        }
        const value = evaluateCondition(branch.condition, snapshot.vars);
        if ("error" in value) {
          pendingNotes.push({kind: "condition-unknown", detail: `${branch.condition}: ${value.error}`});
          taken = branch.index;
          break;
        }
        if (value.value) {
          pendingNotes.push({kind: "branch", detail: branch.condition});
          taken = branch.index;
          break;
        }
      }
      index = taken === null ? group.end + 1 : taken + 1;
      continue;
    }
    if (name === "elseif" || name === "else") {
      const end = scene.branchEnd.get(index);
      if (end === undefined) {
        trace.ending = {kind: "eof", sceneId: scene.scene.id};
        break;
      }
      index = end + 1;
      continue;
    }
    if (name === "endif" || name === "var" || name === "id" || name === "macro") {
      index += 1;
      continue;
    }
    if (name === "jump" || name === "call") {
      const label = readParam(block, "target");
      const sceneArg = block.args.find((arg) => arg.name === "scene");
      push({...base, fixedMs: 0});
      if (name === "call") stack.push({sceneId: scene.scene.id, index: index + 1});
      if (!goTo({label, scene: sceneArg ? decodeValue(sceneArg.raw) : undefined})) break;
      continue;
    }
    if (name === "return") {
      push({...base, fixedMs: 0});
      const back = stack.pop();
      if (!back) {
        trace.ending = {kind: "return", sceneId: scene.scene.id, line};
        break;
      }
      if (back.sceneId !== scene.scene.id) pendingMarks.push({kind: "scene", text: back.sceneId});
      scene = scenes.get(back.sceneId)!;
      index = back.index;
      continue;
    }
    if (name === "end") {
      push({...base, fixedMs: 0});
      trace.ending = {kind: "end", sceneId: scene.scene.id, line};
      break;
    }
    if (name === "choice" || name === "choice.wait") {
      // [choice text=... goto=...] lines up to [choice.wait] form one menu.
      const options: ChoiceView[] = [];
      let at = index;
      let first = -1;
      for (; at < blocks.length; at += 1) {
        const item = blocks[at]!;
        if (item.kind === "blank" || item.kind === "comment") continue;
        if (item.kind !== "command" || item.name !== "choice") break;
        if (first < 0) first = at;
        const sceneArg = item.args.find((arg) => arg.name === "scene");
        const label = readParam(item, "goto") ?? readParam(item, "target");
        const target = [label, sceneArg ? `scene=${sceneArg.raw}` : ""].filter(Boolean).join(" ");
        options.push(view({text: readParam(item, "text") ?? "", target, condition: readParam(item, "if") ?? null}, scene.lines[at]!));
      }
      const next = blocks[at];
      const after = next && next.kind === "command" && next.name === "choice.wait" ? at + 1 : at;
      if (options.length === 0) {
        index = after;
        continue;
      }
      speaker.current = null;
      const outcome = offerChoice(options, scene.lines[first]!, first);
      if (outcome === "stop") break;
      if (outcome === "continue") {
        index = after;
        continue;
      }
      if (!goTo(outcome)) break;
      continue;
    }

    // Everything else is a step on the timeline.
    const assign = assignmentValue(block, snapshot.vars);
    if (name === "chapter") pendingMarks.push({kind: "chapter", text: readParam(block, "title") ?? ""});
    if (name === "bg") pendingMarks.push({kind: "bg", text: readParam(block, "asset") ?? ""});
    if (name === "bgm") pendingMarks.push({kind: "bgm", text: readParam(block, "asset") ?? ""});
    if (name === "bgm.stop") pendingMarks.push({kind: "bgm", text: ""});
    push({...base, fixedMs: commandHoldMs(block, name === "bg" ? sceneDefaultTransition(scene.scene.model.blocks, index) : undefined), ...(assign ? {assign: [assign]} : {})});
    index += 1;
  }

  if (steps.length === 0 && trace.ending.kind === "eof") trace.ending = {kind: "empty", sceneId: start.sceneId};
  if (!checkpoints.has(0)) checkpoints.set(0, cloneSnapshot(snapshot));
  return trace;
}

function assignmentValue(block: CommandBlock, vars: ReadonlyMap<string, StoryValue>): {name: string; value: StoryValue} | undefined {
  if (block.name === "set") {
    const assigned = assignment(block);
    return assigned ? {name: assigned.name, value: decodeStoryValue(assigned.value)} : undefined;
  }
  if (block.name === "add") {
    const name = readParam(block, "name");
    const amount = Number(readParam(block, "amount"));
    if (!name || !Number.isFinite(amount)) return undefined;
    return {name, value: Number(vars.get(name) ?? 0) + amount};
  }
  if (block.name === "input") {
    const name = readParam(block, "var");
    return name ? {name, value: readParam(block, "default") ?? ""} : undefined;
  }
  return undefined;
}

// Timing --------------------------------------------------------------------

export interface PlaybackSettings {
  /** Characters per second; 0 shows each line at once. */
  textSpeed: number;
  /** Pause after a line before auto mode moves on, in ms. */
  autoWaitMs: number;
}

export const defaultPlayback: PlaybackSettings = {textSpeed: 30, autoWaitMs: 1200};

/** Even an instant command keeps a sliver of the timeline so it can be found. */
export const minimumStepMs = 120;
const choiceStepMs = 1600;

export function stepDuration(step: Step, settings: PlaybackSettings): number {
  if (step.kind === "choice") return choiceStepMs;
  if (step.kind === "text") {
    const typing = settings.textSpeed > 0 ? (step.textLength * 1000) / settings.textSpeed : 0;
    // Auto mode waits its usual time at each [w] and at the end, except after a line that goes on by itself ([nw]).
    const waits = (step.clickWaits ?? 0) + (step.noWait ? 0 : 1);
    return Math.max(minimumStepMs, typing + step.inlineWaitMs + settings.autoWaitMs * waits);
  }
  return Math.max(minimumStepMs, step.fixedMs);
}

export interface TraceLayout {
  starts: Float64Array;
  durations: Float64Array;
  total: number;
}

export function layoutTrace(trace: Trace, settings: PlaybackSettings): TraceLayout {
  const starts = new Float64Array(trace.steps.length);
  const durations = new Float64Array(trace.steps.length);
  let time = 0;
  trace.steps.forEach((step, index) => {
    starts[index] = time;
    durations[index] = stepDuration(step, settings);
    time += durations[index]!;
  });
  return {starts, durations, total: time};
}

/** The step playing at `time` (binary search over the layout). */
export function stepAtTime(layout: TraceLayout, time: number): number {
  const {starts} = layout;
  if (starts.length === 0) return -1;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= time) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Steps that carry a label mark (for Shift+←/→). */
export function labelSteps(trace: Trace): number[] {
  return trace.steps.filter((step) => step.marks.some((mark) => mark.kind === "label" || mark.kind === "scene")).map((step) => step.index);
}
