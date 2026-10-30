// What the engine host keeps of a compiled game between requests: the
// Runtime IR to apply again (the binary file as it is, or compact UTF-8 JSON
// from an older CLI; compiled.ts reads either), and only the little a seek
// and a patch need (each operation's kind and target, where each Story line
// is, a fingerprint of the story's structure). Not the parsed IR and source
// map: on a large game (100k lines) those are hundreds of MB of JS objects.
// Pure: no DOM, no wasm, so tests can check it.

import type {RuntimeIr, SourceMap} from "./seek.ts";

/** An operation as a seek walks it (seek.ts choicePaths): its kind and the label it goes to. */
export interface SeekOperation {
  kind: string;
  arguments: {target?: string};
}

/** A Story file's operations (labels left out), in story order, with the line each starts on. */
export interface FileLines {
  starts: Int32Array;
  indices: Int32Array;
}

export interface StoryIndex {
  documentId: string;
  /** Same value, same Story structure (protocol.ts sameStoryStructure); null when lines have no identity. */
  structure: string | null;
  operations: SeekOperation[];
  /** By source path, lower case with forward slashes. */
  files: Map<string, FileLines>;
}

export const noArguments: {target?: string} = Object.freeze({});

export function sourceKey(sourceUri: string): string {
  return sourceUri.replaceAll("\\", "/").toLowerCase();
}

/**
 * A fingerprint of the operations' kinds and Story line identities, in
 * order: two games with the same one have the same structure. Two 32-bit
 * FNV-1a hashes and the count; the engine checks the structure again.
 */
export function storyStructure(operations: readonly {kind: string; sourceId?: string}[]): string | null {
  const hash = new StructureHash(operations.length);
  for (const operation of operations) {
    if (operation.sourceId === undefined) return null;
    hash.text(operation.kind);
    hash.end();
    hash.text(operation.sourceId);
    hash.end();
  }
  return hash.result();
}

/**
 * storyStructure's hash, fed a piece at a time: compiled.ts feeds it a
 * binary identity's prefix and hex digits without making the string.
 */
export class StructureHash {
  private first = 0x811c9dc5;
  private second: number;
  private readonly count: number;

  constructor(count: number) {
    this.count = count;
    this.second = 0x01000193 ^ count;
  }

  private unit(code: number) {
    this.first = Math.imul(this.first ^ code, 0x01000193);
    this.second = Math.imul(this.second ^ code, 0x5bd1e995);
    this.second ^= this.second >>> 15;
  }

  text(text: string) {
    for (let index = 0; index < text.length; index += 1) this.unit(text.charCodeAt(index));
  }

  /** A 32-bit word as 8 lowercase hex digits. */
  hex(word: number) {
    for (let shift = 28; shift >= 0; shift -= 4) {
      const digit = (word >>> shift) & 15;
      this.unit(digit < 10 ? 48 + digit : 87 + digit);
    }
  }

  /** The end of one string. */
  end() {
    this.first = Math.imul(this.first ^ 0xffff, 0x01000193);
    this.second = Math.imul(this.second ^ 0xffff, 0x5bd1e995);
  }

  result(): string {
    return `${this.count}:${(this.first >>> 0).toString(16)}:${(this.second >>> 0).toString(16)}`;
  }
}

/** Where each Story line is (seek.ts operationAtLine reads it). */
export function fileLines(ir: Pick<RuntimeIr, "operations">, map: SourceMap): Map<string, FileLines> {
  // operationId -> [file, line] (a later mapping of the same operation wins, as in a Map).
  const byOperation = new Map<string, {file: string; line: number}>();
  for (const mapping of map.mappings) byOperation.set(mapping.operationId, {file: sourceKey(mapping.sourceUri), line: mapping.startLine});
  const collected = new Map<string, {starts: number[]; indices: number[]}>();
  ir.operations.forEach((operation, index) => {
    const at = byOperation.get(operation.operationId);
    // Labels mark positions; the Stage is what the commands around them made.
    if (!at || operation.kind === "label") return;
    let file = collected.get(at.file);
    if (!file) collected.set(at.file, file = {starts: [], indices: []});
    file.starts.push(at.line);
    file.indices.push(index);
  });
  const files = new Map<string, FileLines>();
  for (const [key, file] of collected) files.set(key, {starts: Int32Array.from(file.starts), indices: Int32Array.from(file.indices)});
  return files;
}

/**
 * The operation the Stage shows at `line` of a file: the last one starting
 * at or before the line, else the first after it. -1 when the file has no
 * compiled operations.
 */
export function lineOperation(files: Map<string, FileLines>, sourceUri: string, line: number): number {
  const file = files.get(sourceKey(sourceUri));
  if (!file) return -1;
  let before = {index: -1, line: -Infinity};
  let after = {index: -1, line: Infinity};
  for (let position = 0; position < file.starts.length; position += 1) {
    const start = file.starts[position]!;
    const index = file.indices[position]!;
    if (start <= line && start >= before.line) before = {index, line: start};
    else if (start > line && start < after.line) after = {index, line: start};
  }
  return before.index >= 0 ? before.index : after.index;
}

export function storyIndex(ir: RuntimeIr, map: SourceMap): StoryIndex {
  const kinds = new Map<string, string>();
  const operations = ir.operations.map((operation): SeekOperation => {
    // One string per kind, not one per operation.
    let kind = kinds.get(operation.kind);
    if (kind === undefined) kinds.set(operation.kind, kind = operation.kind);
    const target = operation.arguments?.target;
    return {kind, arguments: target === undefined ? noArguments : {target}};
  });
  return {documentId: ir.documentId, structure: storyStructure(ir.operations), operations, files: fileLines(ir, map)};
}

// The Runtime IR as bytes --------------------------------------------------------

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const revisionPrefix = /^\{"committedRevision":(\d+),/u;

/**
 * The Runtime IR as compact UTF-8 at a revision, `committedRevision` first
 * so that another revision changes only the first bytes (restamp).
 */
export function runtimeIrBytes(ir: RuntimeIr, revision: number): Uint8Array {
  const {committedRevision: _, ...rest} = ir as RuntimeIr & Record<string, unknown>;
  return encoder.encode(JSON.stringify({committedRevision: revision, ...rest}));
}

/** The same Runtime IR bytes at another revision. */
export function restamp(bytes: Uint8Array, revision: number): Uint8Array {
  const head = decoder.decode(bytes.subarray(0, 48));
  const match = revisionPrefix.exec(head);
  if (!match) throw new Error("The Runtime IR does not start with its committedRevision");
  const prefix = encoder.encode(`{"committedRevision":${revision},`);
  const kept = bytes.subarray(match[0].length);
  const result = new Uint8Array(prefix.length + kept.length);
  result.set(prefix, 0);
  result.set(kept, prefix.length);
  return result;
}

/** Bytes a JSON string of `bytes` (compact JSON: no raw control characters) takes between its quotes. */
export function escapedLength(bytes: Uint8Array): number {
  let extra = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index]!;
    if (byte === 0x22 || byte === 0x5c) extra += 1;
  }
  return bytes.length + extra;
}

/** Writes `bytes` escaped as the inside of a JSON string at `offset`; returns the offset after it. */
export function writeEscaped(target: Uint8Array, offset: number, bytes: Uint8Array): number {
  let at = offset;
  let start = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index]!;
    if (byte !== 0x22 && byte !== 0x5c) continue;
    target.set(bytes.subarray(start, index), at);
    at += index - start;
    target[at++] = 0x5c;
    start = index;
  }
  target.set(bytes.subarray(start), at);
  return at + bytes.length - start;
}

/**
 * An envelope serialized with `token` in place of the Runtime IR text, as the
 * UTF-8 before and after it: the host writes head, the escaped Runtime IR
 * bytes and tail straight into the wasm heap, so the Runtime IR is never a
 * JS string.
 */
export function envelopeParts(envelopeJson: string, token: string): {head: Uint8Array; tail: Uint8Array} {
  const at = envelopeJson.indexOf(token);
  if (at < 0 || envelopeJson.indexOf(token, at + token.length) >= 0) throw new Error("The envelope must hold the Runtime IR token once");
  return {head: encoder.encode(envelopeJson.slice(0, at)), tail: encoder.encode(envelopeJson.slice(at + token.length))};
}

/**
 * Whether the engine reads a compiled game's file from its file system. Not
 * the story (the Runtime IR and source map come in the apply, never from
 * files) nor the Story sources and their save identities, which only the
 * compiler reads: on a large game those are most of the bytes.
 */
export function engineReadsFile(path: string): boolean {
  return !/(\.(pxir|pxmap|pxstory|pxindex)|\.pxids\.json)$/iu.test(path);
}
