import {decodeValue} from "@/lib/story/args";
import {assignment, readParam} from "@/lib/story/edit";
import type {FlowEdge, StoryFacts} from "@/lib/story/analyze";
import type {CommandBlock, StoryBlock, StoryDocumentModel} from "@/lib/story/model";
import {bodyRange, choiceStructure, optionRowsOf} from "@/lib/story/flat";

// Facts Flow needs on top of analyzeStory: the label sections of a scene, which
// section each flow edge leaves from, whether a section runs on into the next
// one, every [end], and where variables are written and read.

/** A run of blocks that starts at a label (or at the top of the file). */
export interface Section {
  /** null for the lines before the first label. */
  label: string | null;
  line: number;
  /** Index of the first and last block (inclusive) in the model. */
  start: number;
  end: number;
  /** Has text or commands besides the label line. */
  hasContent: boolean;
  /** Reaching its end continues into the next section (or off the scene). */
  fallsThrough: boolean;
}

export interface Ending {
  line: number;
  section: string | null;
  conditional: boolean;
}

export type VariableUseKind = "declare" | "set" | "read";

export interface VariableUse {
  name: string;
  line: number;
  kind: VariableUseKind;
  section: string | null;
}

export interface FlowFacts {
  sections: Section[];
  /** Section label of each entry of facts.edges, by index. */
  edgeSection: (string | null)[];
  endings: Ending[];
  variableUses: VariableUse[];
}

const expressionWords = new Set(["true", "false", "and", "or", "not", "null", "if", "else", "then"]);

/** Identifiers an expression mentions (`affection > 3 && met_aoi`). */
export function expressionNames(expression: string): string[] {
  const names = new Set<string>();
  const stripped = expression.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, " ");
  for (const match of stripped.matchAll(/[A-Za-z_][A-Za-z0-9_.]*/gu)) {
    const name = match[0];
    const before = stripped[match.index! - 1];
    if (before !== undefined && /[0-9]/u.test(before)) continue;
    if (expressionWords.has(name.toLowerCase())) continue;
    names.add(name);
  }
  return [...names];
}

function isTerminalCommand(block: CommandBlock): boolean {
  return block.name === "jump" || block.name === "end" || block.name === "return" || block.name === "choice.wait";
}

/** True when nothing after this block in its section can run (a choice is decided by its options: blocksTerminate). */
export function isTerminalBlock(block: StoryBlock): boolean {
  return block.kind === "command" && isTerminalCommand(block);
}

/**
 * Whether the choice whose `[choice]` row is `head` never goes on after its
 * `[endchoice]`: every option leads away (a target, or a branch that ends in
 * a jump or `[end]`).
 */
export function choiceTerminates(blocks: readonly StoryBlock[], head: number): boolean {
  const rows = optionRowsOf(blocks, head);
  if (rows.length === 0) return false;
  return rows.every((row) => {
    const option = blocks[row];
    if (option?.kind === "option" && option.option?.target.trim()) return true;
    const [from, to] = bodyRange(blocks, row);
    return to > from && blocksTerminate(blocks, from, to - 1);
  });
}

function isContent(block: StoryBlock): boolean {
  return block.kind !== "blank" && block.kind !== "comment" && block.kind !== "label";
}

interface IfFrame {
  branches: boolean[];
  hasElse: boolean;
}

/** Whether running the blocks start..end (inclusive) always stops at a jump, choice or end. */
export function blocksTerminate(blocks: readonly StoryBlock[], start: number, end: number): boolean {
  let terminal = false;
  const stack: IfFrame[] = [];
  for (let index = start; index <= end; index += 1) {
    const block = blocks[index]!;
    if (!isContent(block)) continue;
    if (block.kind === "choiceHead") {
      terminal = choiceTerminates(blocks, index);
      index = Math.max(index, (choiceStructure(blocks).end.get(index) ?? index));
      continue;
    }
    if (block.kind === "option" || block.kind === "choiceEnd") continue;
    if (block.kind === "command") {
      if (block.name === "if") {
        stack.push({branches: [], hasElse: false});
        terminal = false;
        continue;
      }
      if (block.name === "elseif" || block.name === "else") {
        const frame = stack.at(-1);
        if (frame) {
          frame.branches.push(terminal);
          if (block.name === "else") frame.hasElse = true;
        }
        terminal = false;
        continue;
      }
      if (block.name === "endif") {
        const frame = stack.pop();
        if (frame) {
          frame.branches.push(terminal);
          terminal = frame.hasElse && frame.branches.every(Boolean);
        } else terminal = false;
        continue;
      }
      // A one-line [choice text=...] option is not terminal on its own; [choice.wait] is.
      if (block.name === "choice") {
        terminal = false;
        continue;
      }
      terminal = isTerminalCommand(block);
      continue;
    }
    terminal = false;
  }
  return terminal;
}

export function computeSections(model: StoryDocumentModel, facts: StoryFacts): Section[] {
  const sections: Section[] = [];
  const blocks = model.blocks;
  let current: Section = {label: null, line: 1, start: 0, end: -1, hasContent: false, fallsThrough: true};
  blocks.forEach((block, index) => {
    if (block.kind === "label") {
      current.end = index - 1;
      sections.push(current);
      current = {label: block.name, line: facts.lineOf.get(block.id) ?? 1, start: index, end: -1, hasContent: false, fallsThrough: true};
      return;
    }
    if (isContent(block)) current.hasContent = true;
  });
  current.end = blocks.length - 1;
  sections.push(current);
  for (const section of sections) section.fallsThrough = !blocksTerminate(blocks, section.start, section.end);
  // The part before the first label only counts when it holds something.
  if (sections[0] && sections[0].label === null && !sections[0].hasContent && sections.length > 1) {
    sections[0].fallsThrough = true;
  }
  return sections;
}

export function sectionOfBlock(sections: readonly Section[], blockIndex: number): Section | undefined {
  return sections.find((section) => blockIndex >= section.start && blockIndex <= section.end);
}

export function flowFacts(model: StoryDocumentModel, facts: StoryFacts): FlowFacts {
  const sections = computeSections(model, facts);
  const sectionByBlock = new Map<string, string | null>();
  const endings: Ending[] = [];
  const variableUses: VariableUse[] = [];
  let sectionIndex = 0;

  const read = (expression: string | null | undefined, line: number, section: string | null) => {
    if (!expression) return;
    for (const name of expressionNames(expression)) variableUses.push({name, line, kind: "read", section});
  };

  model.blocks.forEach((block, index) => {
    while (sectionIndex < sections.length - 1 && index > sections[sectionIndex]!.end) sectionIndex += 1;
    const section = sections[sectionIndex]?.label ?? null;
    sectionByBlock.set(block.id, section);
    const line = facts.lineOf.get(block.id) ?? 0;
    switch (block.kind) {
      case "command": {
        switch (block.name) {
          case "end":
            endings.push({line, section, conditional: (facts.depthOf.get(block.id) ?? 0) > 0});
            break;
          case "var": {
            const named = block.args.find((arg) => arg.name && arg.name !== "type" && arg.name !== "scope");
            if (named) variableUses.push({name: named.name!, line, kind: "declare", section});
            break;
          }
          case "set": {
            const assigned = assignment(block);
            if (assigned) {
              variableUses.push({name: assigned.name, line, kind: "set", section});
              read(assigned.value, line, section);
            }
            break;
          }
          case "add": {
            const name = readParam(block, "name");
            if (name) variableUses.push({name, line, kind: "set", section});
            break;
          }
          case "input": {
            const name = readParam(block, "var");
            if (name) variableUses.push({name, line, kind: "set", section});
            break;
          }
          case "if":
          case "elseif":
            read(block.args.map((arg) => arg.raw).join(" "), line, section);
            break;
          case "choice": {
            const condition = block.args.find((arg) => arg.name === "if");
            if (condition) read(decodeValue(condition.raw), line, section);
            break;
          }
          default:
            break;
        }
        break;
      }
      case "option":
        if (block.option?.condition) read(block.option.condition, line, section);
        break;
      case "narration":
      case "dialogue":
        for (const match of block.text.matchAll(/\{([A-Za-z_][A-Za-z0-9_.]*)\}/gu))
          variableUses.push({name: match[1]!, line, kind: "read", section});
        break;
      case "speaker":
        for (const text of block.texts)
          for (const match of text.matchAll(/\{([A-Za-z_][A-Za-z0-9_.]*)\}/gu))
            variableUses.push({name: match[1]!, line, kind: "read", section});
        break;
      default:
        break;
    }
  });

  return {
    sections,
    edgeSection: facts.edges.map((edge: FlowEdge) => sectionByBlock.get(edge.blockId) ?? null),
    endings,
    variableUses,
  };
}

const flowCache = new WeakMap<StoryFacts, FlowFacts>();

/** flowFacts, cached per analysed Story. */
export function cachedFlowFacts(model: StoryDocumentModel, facts: StoryFacts): FlowFacts {
  let hit = flowCache.get(facts);
  if (!hit) {
    hit = flowFacts(model, facts);
    flowCache.set(facts, hit);
  }
  return hit;
}

export interface EnclosingCondition {
  kind: "if" | "elseif" | "else";
  /** The [if]/[elseif] expression; for [else], the expression of the branch it follows. */
  condition: string;
  line: number;
}

/** The [if]/[elseif]/[else] branch a line sits in, innermost first. */
export function enclosingConditions(model: StoryDocumentModel, facts: StoryFacts, line: number): EnclosingCondition[] {
  const blocks = model.blocks;
  let at = blocks.findIndex((block) => {
    const start = facts.lineOf.get(block.id) ?? 0;
    return line >= start && line < start + block.lines.length;
  });
  if (at < 0) return [];
  const result: EnclosingCondition[] = [];
  let depth = 0;
  let pendingElse: number | null = null;
  for (at -= 1; at >= 0; at -= 1) {
    const block = blocks[at]!;
    if (block.kind !== "command") continue;
    const blockLine = facts.lineOf.get(block.id) ?? 0;
    if (block.name === "endif") depth += 1;
    else if (block.name === "if") {
      if (depth > 0) depth -= 1;
      else {
        const condition = block.args.map((arg) => arg.raw).join(" ");
        result.push(pendingElse !== null ? {kind: "else", condition, line: pendingElse} : {kind: "if", condition, line: blockLine});
        pendingElse = null;
      }
    } else if (depth === 0 && (block.name === "elseif" || block.name === "else")) {
      if (pendingElse === null) {
        if (block.name === "elseif") {
          result.push({kind: "elseif", condition: block.args.map((arg) => arg.raw).join(" "), line: blockLine});
          // Skip to this chain's [if] so it is not reported again.
          let inner = 0;
          for (at -= 1; at >= 0; at -= 1) {
            const previous = blocks[at]!;
            if (previous.kind !== "command") continue;
            if (previous.name === "endif") inner += 1;
            else if (previous.name === "if") {
              if (inner === 0) break;
              inner -= 1;
            }
          }
        } else pendingElse = blockLine;
      }
    }
  }
  return result;
}
