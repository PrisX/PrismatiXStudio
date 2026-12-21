// Story positions in a compiled game: which Runtime IR operation a Story
// line is, and the [choice] options that lead there. Mirrors the CLI's
// `prismatix dev --at` (packages/cli/src/preview-target.ts) so the Studio
// seeks the WASM Preview exactly as the native one is seeked. Pure.

import {fileLines, lineOperation} from "./story.ts";

export interface IrOperation {
  operationId: string;
  /** The Story line's stable identity: the same across edits of its text. */
  sourceId?: string;
  kind: string;
  sourceLine?: number;
  arguments: Record<string, string>;
}

export interface RuntimeIr {
  documentId: string;
  committedRevision: number;
  operations: IrOperation[];
}

/** What a seek walks: each operation's kind and the label it goes to. */
export interface SeekGraph {
  operations: readonly {kind: string; arguments?: {target?: string}}[];
}

export interface SourceMap {
  mappings: readonly {operationId: string; sourceUri: string; startLine: number}[];
}

/**
 * The operation the Stage shows at `line` of `sourceUri` (project-relative,
 * forward slashes): the last one starting at or before the line, else the
 * first after it (a line above the scene's first command). -1 when the file
 * has no compiled operations.
 */
export function operationAtLine(ir: RuntimeIr, map: SourceMap, sourceUri: string, line: number): number {
  // The host keeps only the line index (story.ts), and asks it the same way.
  return lineOperation(fileLines(ir, map), sourceUri, line);
}

/**
 * Choice paths (option indices from the story start) that can reach
 * `operationIndex`, fewest choices first. Walks choice blocks, jumps,
 * conditions (both ways) and fragment calls, so it may list paths a
 * condition rules out at run time; the Preview verifies each one.
 */
export function choicePaths(ir: SeekGraph, operationIndex: number, options: {maxDepth?: number; maxPaths?: number} = {}): number[][] {
  const operations = ir.operations;
  const maxDepth = options.maxDepth ?? 8;
  const maxPaths = options.maxPaths ?? 16;
  if (operationIndex < 0 || operationIndex >= operations.length) return [];
  const labels = new Map<string, number>();
  operations.forEach((operation, index) => {
    const target = operation.arguments?.target;
    if (operation.kind === "label" && target !== undefined && !labels.has(target)) labels.set(target, index);
  });
  const conditionExit = new Map<number, number>();
  const open: {condition: number; branch: number}[] = [];
  operations.forEach((operation, index) => {
    if (operation.kind === "condition") open.push({condition: index, branch: index});
    else if (operation.kind === "else" && open.length > 0) {
      const current = open[open.length - 1]!;
      conditionExit.set(current.branch, index + 1);
      current.branch = index;
    } else if (operation.kind === "endCondition" && open.length > 0) {
      conditionExit.set(open.pop()!.branch, index + 1);
    }
  });
  interface State {index: number; path: number[]; calls: number[]}
  const queue: State[] = [{index: 0, path: [], calls: []}];
  const seen = new Set<string>();
  const found: number[][] = [];
  const foundKeys = new Set<string>();
  const label = (name: string | undefined) => name === undefined ? -1 : labels.get(name) ?? -1;
  while (queue.length > 0 && found.length < maxPaths && seen.size < 100_000) {
    const state = queue.shift()!;
    if (state.index < 0 || state.index >= operations.length) continue;
    const key = `${state.index}|${state.path.join(",")}|${state.calls.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (state.index === operationIndex) {
      const pathKey = state.path.join(",");
      if (!foundKeys.has(pathKey)) {
        foundKeys.add(pathKey);
        found.push(state.path);
      }
      continue;
    }
    const operation = operations[state.index]!;
    const next = (index: number, path = state.path, calls = state.calls) => queue.push({index, path, calls});
    switch (operation.kind) {
      case "choiceOption": {
        if (state.path.length >= maxDepth) break;
        let end = state.index;
        while (end < operations.length && operations[end]!.kind === "choiceOption") end += 1;
        for (let option = state.index; option < end; option += 1)
          next(label(operations[option]!.arguments?.target), [...state.path, option - state.index]);
        break;
      }
      case "jump": next(label(operation.arguments?.target)); break;
      case "condition":
        next(state.index + 1);
        next(conditionExit.get(state.index) ?? state.index + 1);
        break;
      case "else": next(conditionExit.get(state.index) ?? state.index + 1); break;
      case "callFragment":
        if (state.calls.length < 16) next(label(operation.arguments?.target), state.path, [...state.calls, state.index + 1]);
        break;
      case "return":
        if (state.calls.length > 0) next(state.calls[state.calls.length - 1]!, state.path, state.calls.slice(0, -1));
        break;
      case "endStory": break;
      default: next(state.index + 1);
    }
  }
  return found.sort((left, right) => left.length - right.length ||
    left.join(",").localeCompare(right.join(","), "en", {numeric: true}));
}

/**
 * The paths a seek tries, in order: none, those the control flow allows,
 * then first options breadth-first (for options a condition hides).
 */
export function seekPlan(ir: SeekGraph, operationIndex: number, maxAttempts = 40): number[][] {
  const plan: number[][] = [];
  const tried = new Set<string>();
  const add = (path: number[]) => {
    const key = path.join(",");
    if (tried.has(key) || plan.length >= maxAttempts) return;
    tried.add(key);
    plan.push(path);
  };
  add([]);
  for (const path of choicePaths(ir, operationIndex)) add(path);
  const breadth: number[][] = [[0], [1], [2], [3]];
  while (breadth.length > 0 && plan.length < maxAttempts) {
    const path = breadth.shift()!;
    if (path.length < 3) breadth.push(...[0, 1, 2, 3].map((choice) => [...path, choice]));
    add(path);
  }
  return plan;
}

export type SeekProblem = "blocked" | "notInGame" | "noRoute" | null;

/**
 * Why a seek did not draw its line (null: it did): "blocked", an earlier
 * animation the engine cannot replay while jumping (PXPREVIEW1704/1705);
 * "notInGame", a file with no compiled operation (core.ts seek): a scene the
 * story index does not list, or any file but Story/main.pxstory in a project
 * without an index; "noRoute", no choices tried reach the line from the
 * game's start (PXPREVIEW1104): a scene in the game that nothing leads to.
 */
export function seekProblemOf(reply: {ok: boolean; diagnostics: readonly {code: string}[]; operationIndex?: number}): SeekProblem {
  if (reply.ok) return null;
  if (reply.diagnostics.some((item) => item.code === "PXPREVIEW1704" || item.code === "PXPREVIEW1705")) return "blocked";
  if (reply.operationIndex === -1) return "notInGame";
  return reply.diagnostics.some((item) => item.code === "PXPREVIEW1104") ? "noRoute" : null;
}
