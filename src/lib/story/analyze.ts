import {decodeValue} from "./args.ts";
import {choiceStructure, speakerScopes} from "./flat.ts";
import {readParam} from "./edit.ts";
import type {StoryBlock, StoryDocumentModel} from "./model.ts";
import {reparseStory} from "./incremental.ts";
import {declarationOptions} from "../variables/meta.ts";

// Facts about a Story the editors need without compiling: labels, where each
// block jumps, variables, image layers, and who speaks each line.

export interface FlowEdge {
  kind: "jump" | "call" | "choice" | "next";
  /** Block that leads away. */
  blockId: string;
  line: number;
  /** Label in the same scene, or undefined for a scene's start. */
  label?: string;
  /** Another scene ("next" for the following scene in reading order). */
  scene?: string;
  /** Choice text, when the edge is a choice option. */
  text?: string;
  condition?: string | null;
  /** Inside an [if] (the edge is not always taken). */
  conditional: boolean;
}

export interface LabelInfo {
  name: string;
  blockId: string;
  line: number;
}

export interface VariableInfo {
  name: string;
  value: string;
  type?: string;
  scope?: string;
  line: number;
}

export interface StoryFacts {
  labels: LabelInfo[];
  edges: FlowEdge[];
  variables: VariableInfo[];
  imageLayers: string[];
  speakers: string[];
  /** Ends with [end] somewhere. */
  ends: boolean;
  /** Line count of dialogue and narration, for word-count style stats. */
  lines: number;
  characters: number;
  /** The first line number of each block (1-based). */
  lineOf: Map<string, number>;
  /** Effective speaker of every text block (null = narration). */
  speakerOf: Map<string, string | null>;
  /** Nesting depth of each block for display: enclosing [if]s plus the choice branches it is in. */
  depthOf: Map<string, number>;
  /** How many [if]s enclose each block (a choice branch not counted). */
  ifDepthOf: Map<string, number>;
}

/** Splits `label scene=x` / `scene=x` / `label` flow arguments. */
/** Labels the compiler makes for an option's lines and for loops (`pxchoice.*`, `pxloop.*`, `pxfor.*`): never listed, picked or played from. */
export function isGeneratedLabel(name: string): boolean {
  return /^px(?:choice|loop|for)\./u.test(name.trim());
}

export function parseFlowTarget(target: string): {label?: string; scene?: string} {
  const result: {label?: string; scene?: string} = {};
  for (const token of target.trim().split(/\s+/u)) {
    if (!token) continue;
    if (token.startsWith("scene=")) result.scene = decodeValue(token.slice(6));
    else if (token.startsWith("goto=") || token.startsWith("target=")) result.label = decodeValue(token.split("=")[1] ?? "");
    else if (!token.includes("=")) result.label = token;
  }
  return result;
}

export function analyzeStory(model: StoryDocumentModel): StoryFacts {
  const facts: StoryFacts = {
    labels: [], edges: [], variables: [], imageLayers: [], speakers: [], ends: false, lines: 0, characters: 0,
    lineOf: new Map(), speakerOf: new Map(), depthOf: new Map(), ifDepthOf: new Map(),
  };
  let line = 1;
  let depth = 0;
  // Who says each prose block: the SDK's rule (a speaker goes on to the next blank line; each branch starts without one).
  const scopes = speakerScopes(model.blocks);
  const structure = choiceStructure(model.blocks);
  let index = 0;
  const speakers = new Set<string>();
  const layers = new Set<string>();

  const visit = (block: StoryBlock) => {
    facts.lineOf.set(block.id, line);
    if (block.kind === "command" && (block.name === "endif" || block.name === "else" || block.name === "elseif")) depth = Math.max(0, depth - 1);
    facts.ifDepthOf.set(block.id, depth);
    facts.depthOf.set(block.id, depth + (structure.depth[index] ?? 0));
    if (block.kind === "command" && (block.name === "if" || block.name === "else" || block.name === "elseif")) depth += 1;

    switch (block.kind) {
      case "label":
        // The compiler's own labels (an option's lines, loops) never show as the author's.
        if (!isGeneratedLabel(block.name)) facts.labels.push({name: block.name, blockId: block.id, line});
        break;
      case "speaker":
        speakers.add(block.speaker);
        facts.speakerOf.set(block.id, block.speaker);
        facts.lines += block.texts.length;
        facts.characters += block.texts.join("").length;
        break;
      case "dialogue":
        speakers.add(block.speaker);
        facts.speakerOf.set(block.id, block.speaker);
        facts.lines += 1;
        facts.characters += block.text.length;
        break;
      case "narration":
        facts.speakerOf.set(block.id, scopes[index] ?? null);
        facts.lines += 1;
        facts.characters += block.text.length;
        break;
      case "option":
        // An option with a target leads there (after its branch's lines); one without goes on after the choice.
        if (block.option && block.option.target.trim()) {
          const target = parseFlowTarget(block.option.target);
          facts.edges.push({
            kind: "choice", blockId: block.id, line, ...target, text: block.option.text,
            condition: block.option.condition, conditional: depth > 0 || (structure.owner[index] ?? -1) >= 0,
          });
        }
        break;
      case "command": {
        const name = block.name;
        if (name === "jump" || name === "call") {
          const label = readParam(block, "target");
          const scene = block.args.find((arg) => arg.name === "scene");
          facts.edges.push({
            kind: name, blockId: block.id, line, label, scene: scene ? decodeValue(scene.raw) : undefined,
            conditional: depth > 0 || (structure.owner[index] ?? -1) >= 0,
          });
        } else if (name === "choice") {
          const label = readParam(block, "goto") ?? readParam(block, "target");
          const scene = block.args.find((arg) => arg.name === "scene");
          facts.edges.push({
            kind: "choice", blockId: block.id, line, label, scene: scene ? decodeValue(scene.raw) : undefined,
            text: readParam(block, "text"), condition: readParam(block, "if") ?? null, conditional: depth > 0,
          });
        } else if (name === "end") facts.ends = true;
        else if (name === "var") {
          const named = block.args.find((arg) => arg.name && !declarationOptions.has(arg.name));
          if (named) facts.variables.push({
            name: named.name!, value: decodeValue(named.raw), line,
            type: block.args.find((arg) => arg.name === "type")?.raw,
            scope: block.args.find((arg) => arg.name === "scope")?.raw,
          });
        } else if (name === "image") {
          const layer = readParam(block, "name");
          if (layer) layers.add(layer);
        }
        break;
      }
      default:
        break;
    }
    line += block.lines.length;
    index += 1;
  };

  for (const block of model.blocks) visit(block);
  facts.speakers = [...speakers];
  facts.imageLayers = [...layers];
  return facts;
}

const cache = new Map<string, {text: string; model: StoryDocumentModel; facts: StoryFacts}>();

/**
 * Parses and analyses a Story text, reusing the last result for the same path
 * and text; every view of a scene shares it. A new text of the same path is
 * parsed around its change only (incremental.ts), so unchanged blocks keep
 * their objects and memoised rows skip them.
 */
export function storyFacts(path: string, text: string): {model: StoryDocumentModel; facts: StoryFacts} {
  const hit = cache.get(path);
  if (hit && hit.text === text) return hit;
  const model = reparseStory(hit, text);
  const entry = {text, model, facts: analyzeStory(model)};
  cache.set(path, entry);
  return entry;
}
