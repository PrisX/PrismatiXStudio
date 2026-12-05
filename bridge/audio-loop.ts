// The loop points a music file carries, read the way the engine reads them
// (PrismatiXEngine Engine/Audio/AudioEngineMusic.cpp, b873de50): the
// LOOPSTART and LOOPEND or LOOPLENGTH comments of an Ogg Vorbis, Opus or FLAC
// file (a whole number of samples, or a time HH:MM:SS.sss), or the first
// forward loop of a WAV `smpl` chunk (its end inclusive, so the end here is
// one past it). Neither the SDK nor the CLI exports a reader of the values
// (the CLI only asks whether a file has any), so the bridge reads the
// headers itself, without decoding the audio.

import {open, type FileHandle} from "node:fs/promises";

export interface LoopTags {
  /** Samples per second the points count in (48000 for Opus). */
  sampleRate?: number;
  /** In sample frames; end is exclusive. */
  start?: number;
  end?: number;
  /** Where the points came from: the comments, the WAV smpl chunk, or nothing. */
  source: "comments" | "smpl" | null;
  format: "ogg" | "opus" | "flac" | "wav" | "other";
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(Math.max(0, length));
  const {bytesRead} = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/** A comment value: whole samples, or HH:MM:SS.sss (leading parts optional) at `rate` (ParseLoopTag). */
export function parseLoopTag(value: string, rate: number | undefined): number | undefined {
  const text = value.trim();
  if (text === "") return undefined;
  if (!text.includes(":") && !text.includes(".")) return /^\d+$/u.test(text) ? Number(text) : undefined;
  let seconds = 0;
  for (const part of text.split(":")) {
    if (!/^\d+(?:\.\d*)?$/u.test(part)) return undefined;
    seconds = seconds * 60 + Number(part);
  }
  return rate && rate > 0 ? Math.round(seconds * rate) : undefined;
}

/** The comments of a Vorbis comment block (little-endian lengths), as NAME → value. */
export function vorbisComments(data: Buffer, at = 0): Map<string, string> {
  const comments = new Map<string, string>();
  if (at + 4 > data.length) return comments;
  const vendor = data.readUInt32LE(at);
  let cursor = at + 4 + vendor;
  if (cursor + 4 > data.length) return comments;
  const count = data.readUInt32LE(cursor);
  cursor += 4;
  for (let index = 0; index < count && cursor + 4 <= data.length; index += 1) {
    const length = data.readUInt32LE(cursor);
    cursor += 4;
    if (cursor + length > data.length) break;
    const comment = data.toString("utf8", cursor, cursor + length);
    cursor += length;
    const equals = comment.indexOf("=");
    if (equals > 0) comments.set(comment.slice(0, equals).toUpperCase(), comment.slice(equals + 1));
  }
  return comments;
}

function fromComments(comments: Map<string, string>, rate: number | undefined): Pick<LoopTags, "start" | "end" | "source"> {
  const start = comments.has("LOOPSTART") ? parseLoopTag(comments.get("LOOPSTART")!, rate) : undefined;
  let end = comments.has("LOOPEND") ? parseLoopTag(comments.get("LOOPEND")!, rate) : undefined;
  if (end === undefined && start !== undefined && comments.has("LOOPLENGTH")) {
    const length = parseLoopTag(comments.get("LOOPLENGTH")!, rate);
    if (length !== undefined && length > 0) end = start + length;
  }
  return {...(start === undefined ? {} : {start}), ...(end === undefined ? {} : {end}),
    source: start !== undefined || end !== undefined ? "comments" : null};
}

/** The first packets of an Ogg stream (enough to reach the comment header), joined across pages. */
function oggPackets(data: Buffer, wanted: number): Buffer[] {
  const packets: Buffer[] = [];
  let current: Buffer[] = [];
  let at = 0;
  while (at + 27 <= data.length && packets.length < wanted) {
    if (data.toString("latin1", at, at + 4) !== "OggS") break;
    const segments = data[at + 26]!;
    const table = data.subarray(at + 27, at + 27 + segments);
    let cursor = at + 27 + segments;
    for (const size of table) {
      current.push(data.subarray(cursor, cursor + size));
      cursor += size;
      if (size < 255) {
        packets.push(Buffer.concat(current));
        current = [];
        if (packets.length >= wanted) break;
      }
    }
    at = cursor;
  }
  return packets;
}

export async function readLoopTags(path: string): Promise<LoopTags> {
  const handle = await open(path, "r");
  try {
    const head = await readAt(handle, 0, 12);
    const magic = head.toString("latin1", 0, 4);
    if (magic === "RIFF" && head.toString("latin1", 8, 12) === "WAVE") {
      const size = (await handle.stat()).size;
      let rate: number | undefined;
      let loop: {start: number; end: number} | undefined;
      for (let offset = 12; offset + 8 <= size;) {
        const header = await readAt(handle, offset, 8);
        if (header.length < 8) break;
        const id = header.toString("latin1", 0, 4);
        const length = header.readUInt32LE(4);
        if (id === "fmt " && length >= 8) rate = (await readAt(handle, offset + 8 + 4, 4)).readUInt32LE(0);
        if (id === "smpl" && length >= 36) {
          const body = await readAt(handle, offset + 8, Math.min(length, 36 + 24 * 64));
          const loops = body.readUInt32LE(28);
          for (let index = 0; index < loops; index += 1) {
            const at = 36 + index * 24;
            if (at + 24 > body.length) break;
            if (body.readUInt32LE(at + 4) !== 0) continue;
            const start = body.readUInt32LE(at + 8);
            const end = body.readUInt32LE(at + 12) + 1;
            if (end > start) {
              loop = {start, end};
              break;
            }
          }
        }
        offset += 8 + length + (length % 2);
      }
      return {format: "wav", ...(rate ? {sampleRate: rate} : {}), ...(loop ?? {}), source: loop ? "smpl" : null};
    }
    if (magic === "fLaC") {
      let rate: number | undefined;
      let comments = new Map<string, string>();
      for (let offset = 4; ;) {
        const header = await readAt(handle, offset, 4);
        if (header.length < 4) break;
        const last = (header[0]! & 0x80) !== 0;
        const type = header[0]! & 0x7f;
        const length = header.readUIntBE(1, 3);
        if (type === 0) {
          const info = await readAt(handle, offset + 4, 18);
          // 20 bits of sample rate after the block and frame sizes (10 bytes).
          rate = (info[10]! << 12) | (info[11]! << 4) | (info[12]! >> 4);
        } else if (type === 4) {
          comments = vorbisComments(await readAt(handle, offset + 4, length));
        }
        offset += 4 + length;
        if (last) break;
      }
      return {format: "flac", ...(rate ? {sampleRate: rate} : {}), ...fromComments(comments, rate)};
    }
    if (magic === "OggS") {
      const [identification, comment] = oggPackets(await readAt(handle, 0, 1024 * 1024), 2);
      if (identification?.toString("latin1", 0, 8) === "OpusHead") {
        // Opus always decodes at 48 kHz; its loop samples count at that rate.
        const comments = comment?.toString("latin1", 0, 8) === "OpusTags" ? vorbisComments(comment, 8) : new Map<string, string>();
        return {format: "opus", sampleRate: 48000, ...fromComments(comments, 48000)};
      }
      if (identification && identification[0] === 1 && identification.toString("latin1", 1, 7) === "vorbis") {
        const rate = identification.readUInt32LE(12);
        const comments = comment && comment[0] === 3 && comment.toString("latin1", 1, 7) === "vorbis" ? vorbisComments(comment, 7) : new Map<string, string>();
        return {format: "ogg", sampleRate: rate, ...fromComments(comments, rate)};
      }
      return {format: "ogg", source: null};
    }
    return {format: "other", source: null};
  } finally {
    await handle.close();
  }
}
