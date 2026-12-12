// The compiled story as the engine host reads it: Runtime/main.pxir and
// main.pxmap in their binary form (format revision 2, what `build` writes;
// the engine's docs/shipping.md "Runtime IR format"). The story is read
// straight from its bytes: the host keeps them as they are (only
// committedRevision is restamped) and takes from them just the index a seek
// and a patch need (story.ts), never decoding the documents (the SDK's
// decoder builds every operation and mapping as an object, tens of MB on a
// large story). Pure: no DOM, no wasm.

import {
  noArguments, sourceKey, StructureHash,
  type FileLines, type SeekOperation, type StoryIndex,
} from "./story.ts";

const runtimeIrMagic = [0x89, 0x50, 0x58, 0x49, 0x52, 0x0d, 0x0a, 0x1a];  // \x89PXIR\r\n\x1a
const sourceMapMagic = [0x89, 0x50, 0x58, 0x4d, 0x50, 0x0d, 0x0a, 0x1a];  // \x89PXMP\r\n\x1a
const formatRevision = 2;
/** A binary source map's flag: its mappings carry custom command frames (engine b941f9f6). */
const sourceMapMacroFramesFlag = 1;
const maximumMacroFrames = 16;
// The SDK's and the engine's limits (runtime-binary.ts, ContractBinary.h).
const maximumBytes = 64 * 1024 * 1024;
const maximumOperations = 1_000_000;
const maximumArguments = 1_024;
const maximumIrString = 1024 * 1024;
const maximumMapString = 4 * 1024;
const maximumStrings = 16 * 1024 * 1024;

/** True for the binary form of a Runtime IR or source map (it starts with byte 0x89). */
export function isBinaryDocument(bytes: Uint8Array): boolean {
  return bytes.length > 0 && bytes[0] === 0x89;
}

/** A damaged or unknown compiled file, with the SDK's code (PXSDKIR10xx, PXSDKMAP11xx). */
export class CompiledFileError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code} ${message}`);
    this.code = code;
    this.name = "CompiledFileError";
  }
}

const utf8 = new TextDecoder("utf-8", {fatal: true});

/** Whether bytes[start, end) are well-formed UTF-8 (what a fatal TextDecoder accepts), without decoding them. */
function validUtf8(bytes: Uint8Array, start: number, end: number): boolean {
  let at = start;
  while (at < end) {
    const lead = bytes[at]!;
    if (lead < 0x80) {
      at += 1;
      continue;
    }
    const trailing = lead >= 0xc2 && lead <= 0xdf ? 1 : lead >= 0xe0 && lead <= 0xef ? 2 : lead >= 0xf0 && lead <= 0xf4 ? 3 : 0;
    if (trailing === 0 || at + trailing >= end) return false;
    const second = bytes[at + 1]!;
    // No overlong forms, surrogates or code points past U+10FFFF.
    if ((lead === 0xe0 && second < 0xa0) || (lead === 0xed && second > 0x9f) ||
        (lead === 0xf0 && second < 0x90) || (lead === 0xf4 && second > 0x8f)) return false;
    for (let next = 1; next <= trailing; next += 1) if ((bytes[at + next]! & 0xc0) !== 0x80) return false;
    at += trailing + 1;
  }
  return true;
}

interface Kind {
  name: "Runtime IR" | "source map";
  code: "PXSDKIR10" | "PXSDKMAP11";
  magic: readonly number[];
  other: readonly number[];
  maximumString: number;
}
const irKind: Kind = {name: "Runtime IR", code: "PXSDKIR10", magic: runtimeIrMagic, other: sourceMapMagic, maximumString: maximumIrString};
const mapKind: Kind = {name: "source map", code: "PXSDKMAP11", magic: sourceMapMagic, other: runtimeIrMagic, maximumString: maximumMapString};

/**
 * Reads the binary layout with every count checked against the bytes left
 * and every index against the string table, as the engine's reader does.
 * Strings are decoded only when asked for (most are dialogue the host never
 * needs); an identity's 8-byte suffix is left in `low` and `high`.
 */
export class Reader {
  offset = 0;
  /** The header's flags (a source map's custom command frames). */
  flags = 0;
  low = 0;
  high = 0;
  private starts = new Uint32Array(0);
  private lengths = new Uint32Array(0);
  private readonly cache = new Map<number, string>();
  readonly corrupt: string;
  readonly bytes: Uint8Array;
  readonly kind: Kind;

  constructor(bytes: Uint8Array, kind: Kind) {
    this.bytes = bytes;
    this.kind = kind;
    this.corrupt = kind.code === "PXSDKIR10" ? "PXSDKIR1030" : "PXSDKMAP1130";
  }

  fail(where: string): never {
    throw new CompiledFileError(this.corrupt, `Binary ${this.kind.name} is truncated or corrupt in ${where}`);
  }

  remaining(): number { return this.bytes.length - this.offset; }

  private word(at: number): number {
    const bytes = this.bytes;
    return (bytes[at]! | bytes[at + 1]! << 8 | bytes[at + 2]! << 16 | bytes[at + 3]! << 24) >>> 0;
  }

  u32(where: string): number {
    if (this.remaining() < 4) this.fail(where);
    const value = this.word(this.offset);
    this.offset += 4;
    return value;
  }

  varint(where: string): number {
    let value = 0;
    let scale = 1;
    for (let count = 0; count < 8; count += 1) {
      if (this.offset >= this.bytes.length) this.fail(where);
      const byte = this.bytes[this.offset++]!;
      value += (byte & 0x7f) * scale;
      if ((byte & 0x80) === 0) {
        if (!Number.isSafeInteger(value)) this.fail(where);
        return value;
      }
      scale *= 0x80;
    }
    return this.fail(where);
  }

  /** A string index. */
  index(where: string): number {
    const value = this.varint(where);
    if (value >= this.starts.length) this.fail(where);
    return value;
  }

  count(limit: number, where: string): number {
    const value = this.varint(where);
    if (value > limit || value > this.remaining()) this.fail(where);
    return value;
  }

  /** An identity's tag (table index * 2 + form); a form 1 identity's 8 bytes go to low and high. */
  identity(where: string): number {
    const tag = this.varint(where);
    if (Math.floor(tag / 2) >= this.starts.length) this.fail(where);
    if (tag % 2 === 0) {
      this.low = 0;
      this.high = 0;
      return tag;
    }
    if (this.remaining() < 8) this.fail(where);
    this.low = this.word(this.offset);
    this.high = this.word(this.offset + 4);
    this.offset += 8;
    return tag;
  }

  /** The string table: where each string is (checked now, decoded on demand). */
  table(): void {
    const count = this.count(maximumStrings, "its string table");
    this.starts = new Uint32Array(count);
    this.lengths = new Uint32Array(count);
    for (let index = 0; index < count; index += 1) {
      const size = this.varint("its string table");
      if (size > this.kind.maximumString || size > this.remaining()) this.fail("its string table");
      if (!validUtf8(this.bytes, this.offset, this.offset + size)) this.fail("its string table");
      this.starts[index] = this.offset;
      this.lengths[index] = size;
      this.offset += size;
    }
  }

  /** Table string `index`, decoded (not kept). */
  string(index: number): string {
    const start = this.starts[index]!;
    try {
      return utf8.decode(this.bytes.subarray(start, start + this.lengths[index]!));
    } catch {
      return this.fail("its string table");
    }
  }

  /** Table string `index`, kept: for the few that recur (kinds, argument names, identity prefixes, files). */
  kept(index: number): string {
    let text = this.cache.get(index);
    if (text === undefined) this.cache.set(index, text = this.string(index));
    return text;
  }

  /** The identity string, as the SDK's decoder spells it. */
  identityText(tag: number, low: number, high: number): string {
    if (tag % 2 === 0) return this.string(tag / 2);
    return `${this.kept((tag - 1) / 2)}${high.toString(16).padStart(8, "0")}${low.toString(16).padStart(8, "0")}`;
  }
}

function header(bytes: Uint8Array, kind: Kind, allowedFlags = 0): Reader {
  if (bytes.length > maximumBytes) throw new CompiledFileError(`${kind.code}07`, `${kind.name} exceeds the size limit`);
  const starts = (magic: readonly number[]) => bytes.length >= magic.length && magic.every((byte, at) => bytes[at] === byte);
  if (!starts(kind.magic)) {
    const format = kind === irKind ? "PrismatiXRuntimeIR" : "PrismatiXSourceMap";
    throw new CompiledFileError(`${kind.code}02`, `${kind.name} format is not ${format}` +
      (starts(kind.other) ? ` (this is a binary ${kind === irKind ? "source map" : "Runtime IR"})` : " (unknown binary signature)"));
  }
  const reader = new Reader(bytes, kind);
  reader.offset = kind.magic.length;
  const revision = reader.u32("its header");
  const flags = reader.u32("its header");
  if (revision !== formatRevision)
    throw new CompiledFileError(`${kind.code}03`, `Unsupported ${kind.name} format revision ${revision}; ` +
      "this Studio reads revision 2");
  if ((flags & ~allowedFlags) !== 0) throw new CompiledFileError(`${kind.code}31`, `Binary ${kind.name} sets flags that revision 2 does not define`);
  reader.table();
  reader.flags = flags;
  return reader;
}

// Runtime IR ---------------------------------------------------------------------

/** Where a binary Runtime IR keeps its identity. */
export interface BinaryIdentity {
  documentId: string;
  committedRevision: number;
  /** Byte offset of committedRevision's varint (stampRevision). */
  revisionAt: number;
}

function identityOf(reader: Reader): BinaryIdentity {
  const documentId = reader.kept(reader.index("its document identity"));
  const revisionAt = reader.offset;
  const committedRevision = reader.varint("its document identity");
  return {documentId, committedRevision, revisionAt};
}

/** A binary Runtime IR's documentId and committedRevision (and where that is). */
export function binaryIdentity(bytes: Uint8Array): BinaryIdentity {
  return identityOf(header(bytes, irKind));
}

/** A binary Runtime IR read for the host: its identity, the seek operations, the structure, and each operation's identity for the source map. */
export interface BinaryRuntimeIr extends BinaryIdentity {
  operations: SeekOperation[];
  structure: string;
  /** Each operation's identity as stored (tag, and a form 1 identity's 8 bytes), read against `reader`'s table. */
  ids: {tags: Uint32Array; low: Uint32Array; high: Uint32Array};
  reader: Reader;
}

export function readBinaryRuntimeIr(bytes: Uint8Array): BinaryRuntimeIr {
  const reader = header(bytes, irKind);
  const identity = identityOf(reader);
  const count = reader.varint("its operation count");
  if (count > maximumOperations) throw new CompiledFileError("PXSDKIR1009", "Runtime IR operation count exceeds the limit");
  if (count > reader.remaining() / 6) reader.fail("its operation count");
  const tags = new Uint32Array(count);
  const low = new Uint32Array(count);
  const high = new Uint32Array(count);
  const operations = new Array<SeekOperation>(count);
  const hash = new StructureHash(count);
  for (let index = 0; index < count; index += 1) {
    const where = `operation ${index}`;
    const kind = reader.kept(reader.index(where));
    tags[index] = reader.identity(where);
    low[index] = reader.low;
    high[index] = reader.high;
    const sourceTag = reader.identity(where);
    // The fingerprint of kind and sourceId, as storyStructure spells them.
    hash.text(kind);
    hash.end();
    if (sourceTag % 2 === 0) hash.text(reader.string(sourceTag / 2));
    else {
      hash.text(reader.kept((sourceTag - 1) / 2));
      hash.hex(reader.high);
      hash.hex(reader.low);
    }
    hash.end();
    reader.varint(where);  // sourceLine
    reader.index(where);   // text
    const argumentCount = reader.count(maximumArguments, where);
    let target: string | undefined;
    for (let argument = 0; argument < argumentCount; argument += 1) {
      const key = reader.kept(reader.index(where));
      const value = reader.index(where);
      if (key === "target") target = reader.string(value);
    }
    operations[index] = {kind, arguments: target === undefined ? noArguments : {target}};
  }
  if (reader.remaining() !== 0) reader.fail("its end (bytes after the last operation)");
  return {...identity, operations, structure: hash.result(), ids: {tags, low, high}, reader};
}

/** The binary Runtime IR at another committedRevision (only its varint changes). */
export function stampRevision(bytes: Uint8Array, revisionAt: number, revision: number): Uint8Array {
  let end = revisionAt;
  while (end < bytes.length && bytes[end]! & 0x80) end += 1;
  end += 1;
  const varint: number[] = [];
  for (let value = revision; ; value = Math.floor(value / 0x80)) {
    if (value < 0x80) { varint.push(value); break; }
    varint.push((value % 0x80) | 0x80);
  }
  if (varint.length === end - revisionAt && varint.every((byte, at) => bytes[revisionAt + at] === byte)) return bytes;
  const result = new Uint8Array(bytes.length - (end - revisionAt) + varint.length);
  result.set(bytes.subarray(0, revisionAt), 0);
  result.set(varint, revisionAt);
  result.set(bytes.subarray(end), revisionAt + varint.length);
  return result;
}

// Source map -----------------------------------------------------------------------

/** Groups operations by Story file (labels left out), in story order: story.ts FileLines. */
function linesByFile(operations: readonly SeekOperation[], fileOf: Int32Array, lineOf: Int32Array, files: readonly string[]): Map<string, FileLines> {
  const sizes = new Int32Array(files.length);
  for (let index = 0; index < operations.length; index += 1)
    if (fileOf[index]! >= 0 && operations[index]!.kind !== "label") sizes[fileOf[index]!]! += 1;
  const grouped = files.map((_, slot) => ({starts: new Int32Array(sizes[slot]!), indices: new Int32Array(sizes[slot]!)}));
  const filled = new Int32Array(files.length);
  for (let index = 0; index < operations.length; index += 1) {
    const slot = fileOf[index]!;
    if (slot < 0 || operations[index]!.kind === "label") continue;
    const at = filled[slot]!;
    grouped[slot]!.starts[at] = lineOf[index]!;
    grouped[slot]!.indices[at] = index;
    filled[slot] = at + 1;
  }
  const result = new Map<string, FileLines>();
  files.forEach((file, slot) => { if (sizes[slot]! > 0) result.set(file, grouped[slot]!); });
  return result;
}

/** Operation index by identity text: when the source map is not in operation order. */
function idIndex(ir: BinaryRuntimeIr): Map<string, number> {
  const byId = new Map<string, number>();
  for (let index = 0; index < ir.operations.length; index += 1)
    byId.set(ir.reader.identityText(ir.ids.tags[index]!, ir.ids.low[index]!, ir.ids.high[index]!), index);
  return byId;
}

/**
 * Where each Story line is, from a binary source map, joined to the binary
 * Runtime IR by operation identity. The compiler writes one mapping per
 * operation, in order: each is compared with the next operation's stored
 * identity, without making either a string; anything else falls back to a
 * lookup by identity text. A later mapping of the same operation wins.
 */
export function binaryFileLines(ir: BinaryRuntimeIr, bytes: Uint8Array): Map<string, FileLines> {
  const reader = header(bytes, mapKind, sourceMapMacroFramesFlag);
  // Engine b941f9f6: each mapping of an operation from a custom command carries the command frames it runs in.
  const withFrames = (reader.flags & sourceMapMacroFramesFlag) !== 0;
  reader.index("its document identity");
  const count = reader.varint("its mapping count");
  if (count > maximumOperations) throw new CompiledFileError("PXSDKMAP1106", "Source map mapping count exceeds the limit");
  if (count > reader.remaining() / 7) reader.fail("its mapping count");
  const total = ir.operations.length;
  const fileOf = new Int32Array(total).fill(-1);
  const lineOf = new Int32Array(total);
  const files: string[] = [];
  const slots = new Map<number, number>();
  const slotOf = new Map<string, number>();
  const {tags, low, high} = ir.ids;
  let byId: Map<string, number> | null = null;
  let next = 0;
  for (let index = 0; index < count; index += 1) {
    const where = `mapping ${index}`;
    const tag = reader.identity(where);
    const mappedLow = reader.low;
    const mappedHigh = reader.high;
    reader.identity(where);  // sourceId
    const uri = reader.index(where);
    const startLine = reader.varint(where);
    reader.varint(where);  // startColumn
    reader.varint(where);  // endLine - startLine
    reader.varint(where);  // endColumn
    const frames = withFrames ? reader.count(maximumMacroFrames, where) : 0;
    for (let frame = 0; frame < frames; frame += 1) {
      reader.index(where);  // the command's name
      reader.index(where);  // its file
      reader.varint(where);  // the line of its body
    }
    let operation = -1;
    if (next < total && tags[next]! % 2 === tag % 2 && low[next] === mappedLow && high[next] === mappedHigh &&
        (tag % 2 === 1
          ? ir.reader.kept((tags[next]! - 1) / 2) === reader.kept((tag - 1) / 2)
          : ir.reader.string(tags[next]! / 2) === reader.string(tag / 2))) {
      operation = next;
    } else {
      byId ??= idIndex(ir);
      operation = byId.get(reader.identityText(tag, mappedLow, mappedHigh)) ?? -1;
    }
    if (operation < 0) continue;
    next = operation + 1;
    let slot = slots.get(uri);
    if (slot === undefined) {
      // Two spellings of one path (case, slashes) are one file.
      const key = sourceKey(reader.kept(uri));
      slot = slotOf.get(key);
      if (slot === undefined) {
        slot = files.length;
        files.push(key);
        slotOf.set(key, slot);
      }
      slots.set(uri, slot);
    }
    fileOf[operation] = slot;
    lineOf[operation] = startLine;
  }
  if (reader.remaining() !== 0) reader.fail("its end (bytes after the last mapping)");
  return linesByFile(ir.operations, fileOf, lineOf, files);
}

// Reading a compiled story ------------------------------------------------------------

/** What the host keeps of a compiled story (core.ts LoadedStory). */
export interface CompiledStory {
  index: StoryIndex;
  /** The binary Runtime IR to apply, at the host's revision. */
  bytes: Uint8Array;
  /** Where its committedRevision is. */
  revisionAt: number;
}

/** Prefixes a damaged file's message with its path. */
function reading<T>(path: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new Error(`${path}: ${(error as Error).message}`, {cause: error});
  }
}

/** A file not in the binary form the engine writes (`build` writes nothing else). */
function requireBinary(bytes: Uint8Array, kind: Kind): void {
  if (!isBinaryDocument(bytes)) throw new CompiledFileError(`${kind.code}01`, `${kind.name} is not in the binary form the engine writes`);
}

/**
 * Reads a compiled story's Runtime IR and source map into what the host
 * keeps, at `revision`. A damaged file throws with its path and the SDK's
 * code, never a half-read story.
 */
export function readCompiledStory(runtimeIr: {path: string; bytes: Uint8Array}, sourceMap: {path: string; bytes: Uint8Array},
  revision: number): CompiledStory {
  const ir = reading(runtimeIr.path, () => {
    requireBinary(runtimeIr.bytes, irKind);
    return readBinaryRuntimeIr(runtimeIr.bytes);
  });
  const files = reading(sourceMap.path, () => {
    requireBinary(sourceMap.bytes, mapKind);
    return binaryFileLines(ir, sourceMap.bytes);
  });
  return {
    index: {documentId: ir.documentId, structure: ir.structure, operations: ir.operations, files},
    bytes: stampRevision(runtimeIr.bytes, ir.revisionAt, revision),
    revisionAt: ir.revisionAt,
  };
}

/** The kept Runtime IR at another revision. */
export function restampStory(bytes: Uint8Array, revisionAt: number, revision: number): Uint8Array {
  return stampRevision(bytes, revisionAt, revision);
}
