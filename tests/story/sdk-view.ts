// A common shape for the Studio's blocks and the Authoring SDK's nodes, so the
// two parsers can be compared command by command (parse-sdk-parity.test.ts).

import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {decodeValue, parseArgs, tokenize} from "../../src/lib/story/args.ts";
import type {StoryArg, StoryBlock} from "../../src/lib/story/model.ts";
import {parseStoryText, storySpeakerScopes} from "../../src/lib/story/parse.ts";

export interface ViewNode {
  kind: "comment" | "label" | "speaker" | "dialogue" | "narration" | "command";
  /** 1-based source line the node starts on. */
  line: number;
  /** Label name, speaker name or command name. */
  name?: string;
  /** Comment, narration or dialogue text; a macro or credits body. */
  text?: string;
  /** Command arguments, or a dialogue line's speaker options, as written. */
  args?: [string | null, string][];
}

export interface SdkParse {
  nodes: ViewNode[];
  /** 1-based lines an error diagnostic points at. */
  errorLines: Set<number>;
  errors: string[];
}

export interface Sdk {
  parseStory(text: string, path?: string): SdkDocument;
  root: string;
}

interface SdkArgument {
  name?: string;
  raw: string;
}

interface SdkNode {
  kind: string;
  name?: string;
  text?: string;
  options?: SdkArgument[];
  arguments?: SdkArgument[];
  span: {start: {line: number}};
}

interface SdkDocument {
  nodes: SdkNode[];
  diagnostics: {severity: string; code: string; message: string; span?: {start: {line: number}; end: {line: number}}}[];
}

const sdkEntry = ["packages", "authoring-sdk", "dist", "src", "index.js"];

/** Folders that may hold the engine checkout, most explicit first. */
function engineRoots(): string[] {
  const roots: string[] = [];
  if (process.env.PRISMATIX_ENGINE_ROOT) roots.push(path.resolve(process.env.PRISMATIX_ENGINE_ROOT));
  roots.push(path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine"));
  return roots;
}

/** The engine's built Authoring SDK, or undefined when it is not around (CI). */
export async function loadSdk(): Promise<Sdk | undefined> {
  for (const root of engineRoots()) {
    const entry = path.join(root, ...sdkEntry);
    if (!existsSync(entry)) continue;
    try {
      const module = await import(pathToFileURL(entry).href) as {parseStory?: Sdk["parseStory"]};
      if (typeof module.parseStory === "function") return {parseStory: module.parseStory, root};
    } catch {
      // A checkout that is not built or not installed counts as absent.
    }
  }
  return undefined;
}

const pairs = (args: readonly StoryArg[] | readonly SdkArgument[] | null | undefined): [string | null, string][] =>
  (args ?? []).map((arg) => [arg.name ?? null, arg.raw]);

/** `@"Old Man"` names Old Man; the SDK reports the decoded name. */
function speakerName(written: string): string {
  return written.startsWith("\"") ? decodeValue(written) : written;
}

/** The nodes the SDK would report for a Studio parse. */
export function studioView(source: string): ViewNode[] {
  const nodes: ViewNode[] = [];
  const blocks = parseStoryText(source).blocks;
  const scopes = storySpeakerScopes(blocks);
  let line = 1;
  // The SDK reports no node for a comment inside a choice block.
  let open = 0;
  blocks.forEach((block, index) => {
    if (block.kind === "choiceHead") open += 1;
    else if (block.kind === "choiceEnd") open = Math.max(0, open - 1);
    if (!(open > 0 && block.kind === "comment")) nodes.push(...blockView(block, line, scopes[index] ?? null));
    line += block.lines.length;
  });
  return nodes;
}

/** `speaker`: who says a narration block (a speaker goes on past commands, comments and labels). */
function blockView(block: StoryBlock, line: number, speaker: string | null): ViewNode[] {
  switch (block.kind) {
    case "blank":
      return [];
    case "comment":
      return [{kind: "comment", line, text: block.text}];
    case "label":
      // `*name a=1`: a subroutine's parameters follow its name.
      return [{kind: "label", line, name: block.name.trim().split(/\s+/u)[0]!}];
    case "narration":
      return [speaker === null || block.lines[0]!.trim().startsWith("@")
        ? {kind: "narration", line, text: block.text}
        : {kind: "dialogue", line, name: speakerName(speaker), text: block.text}];
    case "dialogue":
      return [{
        kind: "dialogue", line, name: speakerName(block.speaker), text: block.text,
        ...(block.options ? {args: pairs(block.options)} : {}),
      }];
    case "speaker": {
      const result: ViewNode[] = [{kind: "speaker", line, name: speakerName(block.speaker)}];
      let at = line + 1;
      for (const text of block.texts) {
        result.push({kind: "dialogue", line: at, name: speakerName(block.speaker), text});
        at += text.split("\n").length;
      }
      return result;
    }
    case "command":
      return [{kind: "command", line, name: block.name, args: pairs(block.args)}];
    case "macro":
    case "credits":
      return [{kind: "command", line, name: block.kind, args: pairs(block.args), text: block.body.join("\n")}];
    case "choiceHead":
    case "choiceEnd":
      return [];
    case "option": {
      // The SDK turns each option line into a [choice text=… goto=… if=…] command (its lines follow as nodes of their own).
      if (!block.option) return [];
      const flow = parseArgs(tokenize(block.option.target).tokens);
      return [{
        kind: "command" as const, line, name: "choice",
        args: [
          ["text", block.option.text] as [string, string],
          ...pairs(flow),
          ...(block.option.condition === null ? [] : [["if", block.option.condition] as [string, string]]),
        ],
      }];
    }
  }
}

/** The SDK's parse of `source`, in the same shape (blank lines carry no node). */
export function sdkView(sdk: Sdk, source: string): SdkParse {
  const document = sdk.parseStory(source);
  const errorLines = new Set<number>();
  const errors: string[] = [];
  for (const item of document.diagnostics) {
    if (item.severity !== "error") continue;
    errors.push(`${item.code} ${item.message}`);
    if (item.span) for (let at = item.span.start.line; at <= item.span.end.line; at += 1) errorLines.add(at);
  }
  const nodes = document.nodes.map((node): ViewNode => {
    const kind = node.kind as ViewNode["kind"];
    const line = node.span.start.line;
    switch (kind) {
      case "comment":
      case "narration":
        return {kind, line, text: node.text ?? ""};
      case "label":
      case "speaker":
        return {kind, line, name: node.name ?? ""};
      case "dialogue":
        return {
          kind, line, name: node.name ?? "", text: node.text ?? "",
          ...(node.options ? {args: pairs(node.options)} : {}),
        };
      default:
        return {
          kind: "command", line, name: node.name ?? "", args: pairs(node.arguments),
          ...(node.text === undefined ? {} : {text: node.text}),
        };
    }
  });
  return {nodes, errorLines, errors};
}

/** Nodes that start on none of `lines` (the SDK reported an error there). */
export function without(nodes: readonly ViewNode[], lines: ReadonlySet<number>): ViewNode[] {
  return nodes.filter((node) => !lines.has(node.line));
}
