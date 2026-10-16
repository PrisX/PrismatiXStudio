import {encodeValue} from "@/lib/story/args";
import {analyzeStory, parseFlowTarget, type StoryFacts} from "@/lib/story/analyze";
import type {ChoiceBlock, CommandBlock, StoryArg, StoryBlock, StoryDocumentModel} from "@/lib/story/model";
import {formatChoiceOption, parseStoryText, serializeStory, withChanges} from "@/lib/story/parse";
import {flowFacts, type FlowFacts, type Section} from "./facts";

// Flow edits written into Story text. Every function takes the file's text and
// returns new text in which only the touched lines differ, so the Story still
// round-trips byte for byte everywhere else.
//
// Where a new connection goes (shown to the author in the connect popover):
// - A jump goes at the end of the section it leaves from (the label you
//   dragged from, or the scene's last section). If that section already ends
//   with an unconditional [jump], [end] or [return], the new jump replaces it,
//   because nothing after it could run.
// - A call goes just before that closing [jump]/[end]/[return] (calls come
//   back), or at the end of the section.
// - A choice option joins the section's last choice (a [choice] block or
//   [choice text=...] lines); without one, a new [choice] block is added before
//   the closing [jump]/[end]/[return].

export interface TargetSpec {
  /** Target scene; null means the source scene itself. */
  scene: string | null;
  /** Target label; null means the start of the scene. */
  label: string | null;
}

export type ConnectionKind = "jump" | "call" | "choice";

interface Parsed {
  model: StoryDocumentModel;
  facts: StoryFacts;
  flow: FlowFacts;
}

function parse(text: string): Parsed {
  const model = parseStoryText(text);
  const facts = analyzeStory(model);
  return {model, facts, flow: flowFacts(model, facts)};
}

function render(parsed: Parsed, blocks: StoryBlock[]): string {
  return serializeStory({...parsed.model, blocks});
}

function blocksOf(lines: string[]): StoryBlock[] {
  return parseStoryText(lines.join("\n")).blocks;
}

function indentOf(line: string | undefined): string {
  return line === undefined ? "" : /^[ \t]*/u.exec(line)![0];
}

const isContent = (block: StoryBlock) => block.kind !== "blank" && block.kind !== "comment" && block.kind !== "label";

/** `label`, `scene=x`, `label scene=x`: the words after `->` or inside [jump ...]. */
export function formatTarget(target: TargetSpec, sourceScene: string): string {
  const scene = target.scene !== null && target.scene !== sourceScene ? target.scene : null;
  if (target.label && scene) return `${target.label} scene=${scene}`;
  if (target.label) return target.label;
  return `scene=${scene ?? sourceScene}`;
}

export function targetOf(fact: {label?: string; scene?: string}): TargetSpec {
  return {scene: fact.scene ?? null, label: fact.label ?? null};
}

export function sameTarget(a: TargetSpec, b: TargetSpec, sourceScene: string): boolean {
  return formatTarget(a, sourceScene) === formatTarget(b, sourceScene);
}

function findSection(flow: FlowFacts, section: string | null | undefined): Section {
  if (section !== undefined) {
    const found = flow.sections.find((item) => item.label === section);
    if (found) return found;
  }
  return flow.sections.at(-1)!;
}

interface SectionEnd {
  /** Index of the last content block, or -1. */
  last: number;
  /** The last content block is an unconditional [jump]/[end]/[return]. */
  terminal: boolean;
  /** Where new content goes when appended to the section. */
  appendAt: number;
}

function sectionEnd(parsed: Parsed, section: Section): SectionEnd {
  const blocks = parsed.model.blocks;
  let last = -1;
  for (let index = section.end; index >= section.start; index -= 1) {
    if (index >= 0 && isContent(blocks[index]!)) {
      last = index;
      break;
    }
  }
  const block = last >= 0 ? blocks[last]! : undefined;
  const terminal = block !== undefined && block.kind === "command" && ["jump", "end", "return"].includes(block.name) &&
    (parsed.facts.depthOf.get(block.id) ?? 0) === 0;
  const appendAt = last >= 0 ? last + 1 : section.label !== null ? section.start + 1 : section.end + 1;
  return {last, terminal, appendAt};
}

export interface ConnectionPlan {
  kind: ConnectionKind;
  /** The line the new text replaces, if any. */
  replaces?: {line: number; source: string};
  /** Adds an option to an existing choice. */
  joinsChoice?: {line: number};
  /** A new [choice] block is created. */
  createsChoice?: boolean;
  /** The source section ends with a choice: a jump after it only runs when every option is hidden. */
  afterChoice?: boolean;
}

interface ChoiceSpot {
  kind: "block" | "legacy";
  blockIndex: number;
}

function lastChoice(parsed: Parsed, section: Section): ChoiceSpot | null {
  const blocks = parsed.model.blocks;
  for (let index = section.end; index >= section.start && index >= 0; index -= 1) {
    const block = blocks[index]!;
    if (block.kind === "choice") return {kind: "block", blockIndex: index};
    if (block.kind === "command" && block.name === "choice" && block.args.some((arg) => arg.name === "text"))
      return {kind: "legacy", blockIndex: index};
  }
  return null;
}

/** What adding a connection of `kind` from `section` will do, without doing it. */
export function planConnection(text: string, kind: ConnectionKind, section: string | null | undefined): ConnectionPlan {
  const parsed = parse(text);
  const target = findSection(parsed.flow, section);
  const end = sectionEnd(parsed, target);
  const lastBlock = end.last >= 0 ? parsed.model.blocks[end.last]! : undefined;
  const lineOf = (index: number) => parsed.facts.lineOf.get(parsed.model.blocks[index]!.id) ?? 0;
  if (kind === "jump") {
    if (end.terminal && lastBlock) return {kind, replaces: {line: lineOf(end.last), source: lastBlock.lines.join("\n").trim()}};
    const afterChoice = lastBlock !== undefined && (lastBlock.kind === "choice" || (lastBlock.kind === "command" && lastBlock.name === "choice.wait"));
    return {kind, afterChoice};
  }
  if (kind === "choice") {
    const spot = lastChoice(parsed, target);
    if (spot) return {kind, joinsChoice: {line: lineOf(spot.blockIndex)}};
    return {kind, createsChoice: true};
  }
  return {kind};
}

export interface ConnectionRequest {
  kind: ConnectionKind;
  /** Section label to leave from; undefined = the scene's last section. */
  section?: string | null;
  sourceScene: string;
  target: TargetSpec;
  /** Choice text (choice only). */
  text?: string;
  condition?: string | null;
}

export interface EditResult {
  text: string;
  /** 1-based line of the written line. */
  line: number;
}

function jumpLine(kind: "jump" | "call", target: TargetSpec, sourceScene: string, indent: string): string {
  return `${indent}[${kind} ${formatTarget(target, sourceScene)}]`;
}

function optionLine(request: ConnectionRequest, indent: string): string {
  return `${indent}${formatChoiceOption({
    text: request.text ?? "",
    target: formatTarget(request.target, request.sourceScene),
    condition: request.condition?.trim() ? request.condition.trim() : null,
  })}`;
}

function legacyChoiceLine(request: ConnectionRequest, indent: string): string {
  const args: string[] = [`text=${encodeValue(request.text ?? "")}`];
  const scene = request.target.scene !== null && request.target.scene !== request.sourceScene ? request.target.scene : null;
  if (request.target.label) args.push(`goto=${request.target.label}`);
  if (scene || !request.target.label) args.push(`scene=${scene ?? request.sourceScene}`);
  if (request.condition?.trim()) args.push(`if=${encodeValue(request.condition.trim())}`);
  return `${indent}[choice ${args.join(" ")}]`;
}

function lineAt(blocks: StoryBlock[], index: number): number {
  let line = 1;
  for (let at = 0; at < index && at < blocks.length; at += 1) line += blocks[at]!.lines.length;
  return line;
}

export function addConnection(text: string, request: ConnectionRequest): EditResult {
  const parsed = parse(text);
  const section = findSection(parsed.flow, request.section);
  const end = sectionEnd(parsed, section);
  const blocks = [...parsed.model.blocks];
  const neighbour = end.last >= 0 ? blocks[end.last]!.lines[0] : undefined;
  const indent = indentOf(neighbour);

  if (request.kind === "jump") {
    const [block] = blocksOf([jumpLine("jump", request.target, request.sourceScene, indent)]);
    if (end.terminal) {
      blocks.splice(end.last, 1, block!);
      return {text: render(parsed, blocks), line: lineAt(blocks, end.last)};
    }
    blocks.splice(end.appendAt, 0, block!);
    return {text: render(parsed, blocks), line: lineAt(blocks, end.appendAt)};
  }

  if (request.kind === "call") {
    const [block] = blocksOf([jumpLine("call", request.target, request.sourceScene, indent)]);
    const at = end.terminal ? end.last : end.appendAt;
    blocks.splice(at, 0, block!);
    return {text: render(parsed, blocks), line: lineAt(blocks, at)};
  }

  const spot = lastChoice(parsed, section);
  if (spot?.kind === "block") {
    const block = blocks[spot.blockIndex] as ChoiceBlock;
    let lastOption = -1;
    block.items.forEach((item, index) => {
      if (item.option) lastOption = index;
    });
    // lines[0] is [choice]; item i is lines[i + 1].
    const insertLine = lastOption >= 0 ? lastOption + 2 : 1;
    const optionIndent = indentOf(block.lines[lastOption >= 0 ? lastOption + 1 : 0]);
    const line = optionLine(request, optionIndent);
    const option = {text: request.text ?? "", target: formatTarget(request.target, request.sourceScene), condition: request.condition?.trim() || null};
    const lines = [...block.lines];
    lines.splice(insertLine, 0, line);
    const items = [...block.items];
    items.splice(insertLine - 1, 0, {option});
    blocks[spot.blockIndex] = {...block, lines, items};
    return {text: render(parsed, blocks), line: lineAt(blocks, spot.blockIndex) + insertLine};
  }
  if (spot?.kind === "legacy") {
    const [block] = blocksOf([legacyChoiceLine(request, indentOf(blocks[spot.blockIndex]!.lines[0]))]);
    blocks.splice(spot.blockIndex + 1, 0, block!);
    return {text: render(parsed, blocks), line: lineAt(blocks, spot.blockIndex + 1)};
  }
  const created = blocksOf([`${indent}[choice]`, optionLine(request, indent), `${indent}[endchoice]`]);
  const at = end.terminal ? end.last : end.appendAt;
  blocks.splice(at, 0, ...created);
  return {text: render(parsed, blocks), line: lineAt(blocks, at) + 1};
}

// Editing and removing an existing edge ----------------------------------------

export interface EdgeChanges {
  text?: string;
  target?: TargetSpec;
  /** null or "" removes the condition. */
  condition?: string | null;
}

interface LocatedEdge {
  parsed: Parsed;
  blockIndex: number;
  /** For a choice block: the item index. */
  item?: number;
}

function locate(text: string, ordinal: number): LocatedEdge | null {
  const parsed = parse(text);
  const fact = parsed.facts.edges[ordinal];
  if (!fact) return null;
  const blockIndex = parsed.model.blocks.findIndex((block) => block.id === fact.blockId);
  if (blockIndex < 0) return null;
  const block = parsed.model.blocks[blockIndex]!;
  if (block.kind === "choice") {
    const start = parsed.facts.lineOf.get(block.id) ?? 0;
    return {parsed, blockIndex, item: fact.line - start - 1};
  }
  return {parsed, blockIndex};
}

function rebuildFlowArgs(block: CommandBlock, target: TargetSpec, sourceScene: string, labelArg: "goto" | null): StoryArg[] {
  // Change the arguments in place so the line keeps its spelling and order.
  const scene = target.scene !== null && target.scene !== sourceScene ? target.scene : null;
  const wantScene = scene ?? (target.label ? null : sourceScene);
  const args = block.args.map((arg) => ({...arg}));
  let labelAt = args.findIndex((arg) => arg.name === "target" || arg.name === "goto");
  if (labelAt < 0 && labelArg === null) labelAt = args.findIndex((arg) => arg.name === undefined);
  if (target.label) {
    if (labelAt >= 0) args[labelAt] = {...args[labelAt]!, raw: target.label};
    else if (labelArg === "goto") {
      const textAt = args.findIndex((arg) => arg.name === "text");
      args.splice(textAt + 1, 0, {name: "goto", raw: target.label});
    } else args.unshift({raw: target.label});
  } else if (labelAt >= 0) args.splice(labelAt, 1);
  const sceneAt = args.findIndex((arg) => arg.name === "scene");
  if (wantScene) {
    if (sceneAt >= 0) args[sceneAt] = {...args[sceneAt]!, raw: wantScene};
    else {
      const after = args.findIndex((arg) => arg.name === "target" || arg.name === "goto" || (labelArg === null && arg.name === undefined));
      const textAt = args.findIndex((arg) => arg.name === "text");
      args.splice(after >= 0 ? after + 1 : labelArg === "goto" ? textAt + 1 : 0, 0, {name: "scene", raw: wantScene});
    }
  } else if (sceneAt >= 0) args.splice(sceneAt, 1);
  return args;
}

export function updateEdge(text: string, ordinal: number, sourceScene: string, changes: EdgeChanges): string {
  const located = locate(text, ordinal);
  if (!located) throw new Error("edge-not-found");
  const {parsed, blockIndex} = located;
  const blocks = [...parsed.model.blocks];
  const block = blocks[blockIndex]!;

  if (block.kind === "choice" && located.item !== undefined) {
    const item = block.items[located.item];
    if (!item?.option) throw new Error("edge-not-found");
    const option = {
      text: changes.text ?? item.option.text,
      target: changes.target ? formatTarget(changes.target, sourceScene) : item.option.target,
      condition: changes.condition === undefined ? item.option.condition : changes.condition?.trim() ? changes.condition.trim() : null,
    };
    const lineIndex = located.item + 1;
    const lines = [...block.lines];
    lines[lineIndex] = `${indentOf(lines[lineIndex])}${formatChoiceOption(option)}`;
    const items = [...block.items];
    items[located.item] = {option};
    blocks[blockIndex] = {...block, lines, items};
    return render(parsed, blocks);
  }

  if (block.kind !== "command") throw new Error("edge-not-found");
  let args = block.args.map((arg) => ({...arg}));
  if (block.name === "choice") {
    if (changes.target) args = rebuildFlowArgs({...block, args}, changes.target, sourceScene, "goto");
    if (changes.text !== undefined) {
      const index = args.findIndex((arg) => arg.name === "text");
      if (index >= 0) args[index] = {name: "text", raw: encodeValue(changes.text)};
      else args.unshift({name: "text", raw: encodeValue(changes.text)});
    }
    if (changes.condition !== undefined) {
      const index = args.findIndex((arg) => arg.name === "if");
      const value = changes.condition?.trim();
      if (value) {
        if (index >= 0) args[index] = {name: "if", raw: encodeValue(value)};
        else args.push({name: "if", raw: encodeValue(value)});
      } else if (index >= 0) args.splice(index, 1);
    }
  } else if (changes.target) {
    args = rebuildFlowArgs({...block, args}, changes.target, sourceScene, null);
  }
  blocks[blockIndex] = withChanges(block, {args});
  return render(parsed, blocks);
}

export function removeEdge(text: string, ordinal: number): string {
  const located = locate(text, ordinal);
  if (!located) throw new Error("edge-not-found");
  const {parsed, blockIndex} = located;
  const blocks = [...parsed.model.blocks];
  const block = blocks[blockIndex]!;

  if (block.kind === "choice" && located.item !== undefined) {
    const items = block.items.filter((_, index) => index !== located.item);
    if (!items.some((item) => item.option)) {
      blocks.splice(blockIndex, 1);
      return render(parsed, blocks);
    }
    const lines = block.lines.filter((_, index) => index !== located.item! + 1);
    blocks[blockIndex] = {...block, lines, items};
    return render(parsed, blocks);
  }

  blocks.splice(blockIndex, 1);
  if (block.kind === "command" && block.name === "choice") {
    // The last [choice text=...] line of a group takes its [choice.wait] along.
    const isLegacy = (item: StoryBlock | undefined) => item?.kind === "command" && item.name === "choice";
    let after = blockIndex;
    while (after < blocks.length && !isContent(blocks[after]!)) after += 1;
    let before = blockIndex - 1;
    while (before >= 0 && !isContent(blocks[before]!)) before -= 1;
    const wait = blocks[after];
    if (wait?.kind === "command" && wait.name === "choice.wait" && !isLegacy(blocks[before]) && !isLegacy(wait)) blocks.splice(after, 1);
  }
  return render(parsed, blocks);
}

/** Inserts lines at the end of a section (before trailing blank lines). */
export function appendToSection(text: string, section: string | null | undefined, lines: string[]): EditResult {
  const parsed = parse(text);
  const target = findSection(parsed.flow, section);
  const end = sectionEnd(parsed, target);
  const blocks = [...parsed.model.blocks];
  const indent = indentOf(end.last >= 0 ? blocks[end.last]!.lines[0] : undefined);
  blocks.splice(end.appendAt, 0, ...blocksOf(lines.map((line) => `${indent}${line}`)));
  return {text: render(parsed, blocks), line: lineAt(blocks, end.appendAt)};
}

/** Adds `*label` at the end of the Story. */
export function addLabel(text: string, label: string): EditResult {
  const parsed = parse(text);
  const blocks = [...parsed.model.blocks];
  const lastContent = [...blocks].reverse().findIndex(isContent);
  const at = lastContent < 0 ? blocks.length : blocks.length - lastContent;
  const added = blocksOf(at > 0 ? ["", `*${label}`] : [`*${label}`]);
  blocks.splice(at, 0, ...added);
  const model = {...parsed.model, finalNewline: parsed.model.finalNewline || blocks.length === added.length};
  return {text: serializeStory({...model, blocks}), line: lineAt(blocks, at + added.length - 1)};
}

// Matching the same edge in another locale's Story ------------------------------

export interface EdgeSignature {
  kind: string;
  section: string | null;
  /** Position among edges of the same kind in the same section. */
  position: number;
  target: string;
}

export function edgeSignature(text: string, ordinal: number): EdgeSignature | null {
  const parsed = parse(text);
  return signatureIn(parsed, ordinal);
}

function signatureIn(parsed: Parsed, ordinal: number): EdgeSignature | null {
  const fact = parsed.facts.edges[ordinal];
  if (!fact) return null;
  const section = parsed.flow.edgeSection[ordinal] ?? null;
  let position = 0;
  for (let index = 0; index < ordinal; index += 1) {
    if (parsed.facts.edges[index]!.kind === fact.kind && (parsed.flow.edgeSection[index] ?? null) === section) position += 1;
  }
  return {kind: fact.kind, section, position, target: `${fact.label ?? ""}|${fact.scene ?? ""}`};
}

/** The ordinal of the edge in `text` that matches `signature`, or -1. */
export function findEdge(text: string, signature: EdgeSignature): number {
  const parsed = parse(text);
  for (let ordinal = 0; ordinal < parsed.facts.edges.length; ordinal += 1) {
    const candidate = signatureIn(parsed, ordinal)!;
    if (candidate.kind === signature.kind && candidate.section === signature.section &&
      candidate.position === signature.position && candidate.target === signature.target) return ordinal;
  }
  return -1;
}

export {parseFlowTarget};
