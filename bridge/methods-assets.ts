// Asset workspace methods: reading media headers (image size, transparency,
// audio length, font family) without decoding, expanding dropped folders,
// copying and moving many files in one request, and cheap fingerprints for
// duplicate detection. Merged into the bridge by server.ts.

import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {copyFile, mkdir, open, readdir, rename, stat, type FileHandle} from "node:fs/promises";
import path from "node:path";
import {readLoopTags} from "./audio-loop.ts";

type Handler = (params: never, context: unknown) => unknown;

function toPosix(value: string) {
  return value.replaceAll("\\", "/");
}

function requireAbsolute(value: unknown, name = "path"): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
}

async function uniqueDestination(file: string, taken: Set<string>) {
  const free = (candidate: string) => !existsSync(candidate) && !taken.has(candidate.toLowerCase());
  if (free(file)) return file;
  const extension = path.extname(file);
  const stem = file.slice(0, file.length - extension.length);
  for (let index = 2; ; index += 1) {
    const candidate = `${stem}-${index}${extension}`;
    if (free(candidate)) return candidate;
  }
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(Math.max(0, length));
  const {bytesRead} = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/** Runs `worker` over `items` with at most `limit` in flight. */
async function pool<T, R>(items: readonly T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]!);
    }
  };
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, run));
  return results;
}

// Images ---------------------------------------------------------------------

interface ImageInfo {
  width?: number;
  height?: number;
  alpha?: boolean;
}

function probePng(head: Buffer): ImageInfo {
  if (head.length < 33 || head.readUInt32BE(0) !== 0x89504e47) return {};
  const width = head.readUInt32BE(16);
  const height = head.readUInt32BE(20);
  const colorType = head[25]!;
  let alpha = colorType === 4 || colorType === 6;
  if (!alpha) {
    let offset = 8;
    while (offset + 8 <= head.length) {
      const length = head.readUInt32BE(offset);
      const type = head.toString("latin1", offset + 4, offset + 8);
      if (type === "tRNS") {
        alpha = true;
        break;
      }
      if (type === "IDAT" || type === "IEND") break;
      offset += 12 + length;
    }
  }
  return {width, height, alpha};
}

function probeJpeg(head: Buffer): ImageInfo {
  if (head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8) return {};
  let offset = 2;
  while (offset + 9 < head.length) {
    if (head[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = head[offset + 1]!;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = head.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return {height: head.readUInt16BE(offset + 5), width: head.readUInt16BE(offset + 7), alpha: false};
    offset += 2 + length;
  }
  return {alpha: false};
}

function probeWebp(head: Buffer): ImageInfo {
  if (head.length < 30 || head.toString("latin1", 0, 4) !== "RIFF" || head.toString("latin1", 8, 12) !== "WEBP") return {};
  const chunk = head.toString("latin1", 12, 16);
  if (chunk === "VP8 ") return {width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff, alpha: false};
  if (chunk === "VP8L") {
    const bits = head.readUInt32LE(21);
    return {width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, alpha: ((bits >> 28) & 1) === 1};
  }
  if (chunk === "VP8X") {
    return {width: 1 + head.readUIntLE(24, 3), height: 1 + head.readUIntLE(27, 3), alpha: (head[20]! & 0x10) !== 0};
  }
  return {};
}

function probeGif(head: Buffer): ImageInfo {
  if (head.length < 10 || head.toString("latin1", 0, 3) !== "GIF") return {};
  return {width: head.readUInt16LE(6), height: head.readUInt16LE(8), alpha: true};
}

function probeBmp(head: Buffer): ImageInfo {
  if (head.length < 30 || head.toString("latin1", 0, 2) !== "BM") return {};
  return {width: head.readInt32LE(18), height: Math.abs(head.readInt32LE(22)), alpha: head.readUInt16LE(28) === 32};
}

function probeSvg(head: Buffer): ImageInfo {
  const text = head.toString("utf8");
  const tag = /<svg\b[^>]*>/iu.exec(text)?.[0];
  if (!tag) return {};
  const number = (name: string) => {
    const value = new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(px)?["']`, "iu").exec(tag)?.[1];
    return value ? Math.round(Number(value)) : undefined;
  };
  let width = number("width");
  let height = number("height");
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/iu.exec(tag)?.[1]?.trim().split(/[\s,]+/u).map(Number);
  if ((!width || !height) && viewBox && viewBox.length === 4) {
    width ??= Math.round(viewBox[2]!);
    height ??= Math.round(viewBox[3]!);
  }
  return {width, height};
}

// Audio ----------------------------------------------------------------------

interface AudioInfo {
  duration?: number;
  sampleRate?: number;
  channels?: number;
}

function probeWav(head: Buffer): AudioInfo {
  if (head.length < 12 || head.toString("latin1", 0, 4) !== "RIFF" || head.toString("latin1", 8, 12) !== "WAVE") return {};
  let offset = 12;
  let byteRate = 0;
  let sampleRate: number | undefined;
  let channels: number | undefined;
  while (offset + 8 <= head.length) {
    const id = head.toString("latin1", offset, offset + 4);
    const size = head.readUInt32LE(offset + 4);
    if (id === "fmt " && offset + 24 <= head.length) {
      channels = head.readUInt16LE(offset + 10);
      sampleRate = head.readUInt32LE(offset + 12);
      byteRate = head.readUInt32LE(offset + 16);
    } else if (id === "data") {
      return {duration: byteRate > 0 ? size / byteRate : undefined, sampleRate, channels};
    }
    offset += 8 + size + (size % 2);
  }
  return {sampleRate, channels};
}

async function probeOgg(handle: FileHandle, head: Buffer, size: number): Promise<AudioInfo> {
  if (head.toString("latin1", 0, 4) !== "OggS") return {};
  let rate = 0;
  let preSkip = 0;
  let channels: number | undefined;
  const vorbis = head.indexOf("\x01vorbis", 0, "latin1");
  const opus = head.indexOf("OpusHead", 0, "latin1");
  if (vorbis >= 0 && vorbis + 16 <= head.length) {
    channels = head[vorbis + 11];
    rate = head.readUInt32LE(vorbis + 12);
  } else if (opus >= 0 && opus + 16 <= head.length) {
    channels = head[opus + 9];
    preSkip = head.readUInt16LE(opus + 10);
    rate = 48000;
  } else return {};
  const tailLength = Math.min(size, 65536);
  const tail = await readAt(handle, size - tailLength, tailLength);
  let index = tail.lastIndexOf("OggS", tail.length - 1, "latin1");
  while (index >= 0 && index + 14 > tail.length) index = tail.lastIndexOf("OggS", index - 1, "latin1");
  if (index < 0) return {sampleRate: opus >= 0 ? undefined : rate, channels};
  const granule = Number(tail.readBigInt64LE(index + 6));
  const samples = Math.max(0, granule - preSkip);
  return {duration: rate > 0 ? samples / rate : undefined, sampleRate: opus >= 0 ? undefined : rate, channels};
}

function probeFlac(head: Buffer): AudioInfo {
  if (head.length < 26 || head.toString("latin1", 0, 4) !== "fLaC") return {};
  const sampleRate = (head[18]! << 12) | (head[19]! << 4) | (head[20]! >> 4);
  const channels = ((head[20]! >> 1) & 7) + 1;
  const total = (head[21]! & 0x0f) * 2 ** 32 + head.readUInt32BE(22);
  return {duration: sampleRate > 0 ? total / sampleRate : undefined, sampleRate, channels};
}

const mp3Bitrates = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

function probeMp3(head: Buffer, size: number): AudioInfo {
  let offset = 0;
  if (head.toString("latin1", 0, 3) === "ID3" && head.length > 10) {
    offset = 10 + ((head[6]! & 0x7f) << 21 | (head[7]! & 0x7f) << 14 | (head[8]! & 0x7f) << 7 | (head[9]! & 0x7f));
  }
  for (; offset + 4 < head.length; offset += 1) {
    if (head[offset] !== 0xff || (head[offset + 1]! & 0xe0) !== 0xe0) continue;
    const versionBits = (head[offset + 1]! >> 3) & 3;
    const layerBits = (head[offset + 1]! >> 1) & 3;
    const bitrateIndex = head[offset + 2]! >> 4;
    const rateIndex = (head[offset + 2]! >> 2) & 3;
    if (versionBits === 1 || layerBits !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) continue;
    const mpeg1 = versionBits === 3;
    const baseRate = [44100, 48000, 32000][rateIndex]!;
    const sampleRate = mpeg1 ? baseRate : versionBits === 2 ? baseRate / 2 : baseRate / 4;
    const mono = (head[offset + 3]! >> 6) === 3;
    const channels = mono ? 1 : 2;
    const samplesPerFrame = mpeg1 ? 1152 : 576;
    const xingOffset = offset + 4 + (mpeg1 ? (mono ? 17 : 32) : (mono ? 9 : 17));
    const tag = head.toString("latin1", xingOffset, xingOffset + 4);
    if ((tag === "Xing" || tag === "Info") && xingOffset + 12 <= head.length && (head.readUInt32BE(xingOffset + 4) & 1) === 1) {
      const frames = head.readUInt32BE(xingOffset + 8);
      return {duration: (frames * samplesPerFrame) / sampleRate, sampleRate, channels};
    }
    const vbri = offset + 36;
    if (head.toString("latin1", vbri, vbri + 4) === "VBRI" && vbri + 18 <= head.length) {
      const frames = head.readUInt32BE(vbri + 14);
      return {duration: (frames * samplesPerFrame) / sampleRate, sampleRate, channels};
    }
    const kbps = (mpeg1 ? mp3Bitrates.v1 : mp3Bitrates.v2)[bitrateIndex]!;
    return {duration: ((size - offset) * 8) / (kbps * 1000), sampleRate, channels};
  }
  return {};
}

// MP4 / M4A / MOV: walk boxes to moov, then read mvhd and the first visual tkhd.
async function probeMp4(handle: FileHandle, size: number): Promise<AudioInfo & ImageInfo> {
  let offset = 0;
  while (offset + 8 <= size) {
    const header = await readAt(handle, offset, 16);
    if (header.length < 8) break;
    let boxSize = header.readUInt32BE(0);
    const type = header.toString("latin1", 4, 8);
    let headerSize = 8;
    if (boxSize === 1 && header.length >= 16) {
      boxSize = Number(header.readBigUInt64BE(8));
      headerSize = 16;
    } else if (boxSize === 0) boxSize = size - offset;
    if (boxSize < headerSize) break;
    if (type === "moov") {
      const moov = await readAt(handle, offset + headerSize, Math.min(boxSize - headerSize, 16 * 1024 * 1024));
      return parseMoov(moov);
    }
    offset += boxSize;
  }
  return {};
}

function parseMoov(moov: Buffer): AudioInfo & ImageInfo {
  const result: AudioInfo & ImageInfo = {};
  const walk = (buffer: Buffer, start: number, end: number) => {
    let offset = start;
    while (offset + 8 <= end) {
      const boxSize = buffer.readUInt32BE(offset);
      const type = buffer.toString("latin1", offset + 4, offset + 8);
      if (boxSize < 8 || offset + boxSize > end) break;
      const body = offset + 8;
      if (type === "mvhd") {
        const version = buffer[body]!;
        const timescale = version === 1 ? buffer.readUInt32BE(body + 20) : buffer.readUInt32BE(body + 12);
        const duration = version === 1 ? Number(buffer.readBigUInt64BE(body + 24)) : buffer.readUInt32BE(body + 16);
        if (timescale > 0) result.duration = duration / timescale;
      } else if (type === "tkhd" && result.width === undefined) {
        const version = buffer[body]!;
        const at = body + (version === 1 ? 88 : 76);
        if (at + 8 <= offset + boxSize) {
          const width = buffer.readUInt32BE(at) / 65536;
          const height = buffer.readUInt32BE(at + 4) / 65536;
          if (width > 0 && height > 0) {
            result.width = Math.round(width);
            result.height = Math.round(height);
          }
        }
      } else if (type === "trak" || type === "mdia" || type === "minf") walk(buffer, body, offset + boxSize);
      offset += boxSize;
    }
  };
  walk(moov, 0, moov.length);
  return result;
}

// Fonts ----------------------------------------------------------------------

async function probeFont(handle: FileHandle, head: Buffer): Promise<{family?: string; fullName?: string}> {
  let base = 0;
  if (head.toString("latin1", 0, 4) === "ttcf" && head.length >= 16) base = head.readUInt32BE(12);
  if (base + 12 > head.length) return {};
  const tables = head.readUInt16BE(base + 4);
  for (let index = 0; index < tables; index += 1) {
    const record = base + 12 + index * 16;
    if (record + 16 > head.length) return {};
    if (head.toString("latin1", record, record + 4) !== "name") continue;
    const tableOffset = head.readUInt32BE(record + 8);
    const tableLength = Math.min(head.readUInt32BE(record + 12), 256 * 1024);
    const table = await readAt(handle, tableOffset, tableLength);
    if (table.length < 6) return {};
    const count = table.readUInt16BE(2);
    const strings = table.readUInt16BE(4);
    const names = new Map<number, {score: number; value: string}>();
    for (let item = 0; item < count; item += 1) {
      const at = 6 + item * 12;
      if (at + 12 > table.length) break;
      const platform = table.readUInt16BE(at);
      const language = table.readUInt16BE(at + 4);
      const nameId = table.readUInt16BE(at + 6);
      const length = table.readUInt16BE(at + 8);
      const start = strings + table.readUInt16BE(at + 10);
      if ((nameId !== 1 && nameId !== 4) || start + length > table.length) continue;
      let value: string;
      if (platform === 3 || platform === 0) {
        const swapped = Buffer.from(table.subarray(start, start + (length & ~1)));
        swapped.swap16();
        value = swapped.toString("utf16le");
      } else value = table.toString("latin1", start, start + length);
      const score = (platform === 3 ? 2 : 1) + (language === 0x409 || language === 0 ? 1 : 0);
      const existing = names.get(nameId);
      if (!existing || score > existing.score) names.set(nameId, {score, value});
    }
    return {family: names.get(1)?.value, fullName: names.get(4)?.value};
  }
  return {};
}

// Probe ----------------------------------------------------------------------

export interface ProbeResult {
  path: string;
  size: number;
  mtime: number;
  width?: number;
  height?: number;
  alpha?: boolean;
  duration?: number;
  sampleRate?: number;
  channels?: number;
  family?: string;
  fullName?: string;
  error?: string;
}

async function probe(file: string): Promise<ProbeResult> {
  const normalized = toPosix(file);
  let handle: FileHandle | undefined;
  try {
    const info = await stat(file);
    const result: ProbeResult = {path: normalized, size: info.size, mtime: info.mtimeMs};
    const extension = path.extname(file).toLowerCase();
    handle = await open(file, "r");
    const headSize = extension === ".jpg" || extension === ".jpeg" ? 512 * 1024 : 128 * 1024;
    const head = await readAt(handle, 0, Math.min(info.size, headSize));
    switch (extension) {
      case ".png": Object.assign(result, probePng(head)); break;
      case ".jpg": case ".jpeg": Object.assign(result, probeJpeg(head)); break;
      case ".webp": Object.assign(result, probeWebp(head)); break;
      case ".gif": Object.assign(result, probeGif(head)); break;
      case ".bmp": Object.assign(result, probeBmp(head)); break;
      case ".svg": Object.assign(result, probeSvg(head)); break;
      case ".wav": Object.assign(result, probeWav(head)); break;
      case ".ogg": case ".opus": Object.assign(result, await probeOgg(handle, head, info.size)); break;
      case ".flac": Object.assign(result, probeFlac(head)); break;
      case ".mp3": Object.assign(result, probeMp3(head, info.size)); break;
      case ".m4a": case ".mp4": case ".mov": Object.assign(result, await probeMp4(handle, info.size)); break;
      case ".ttf": case ".otf": case ".ttc": Object.assign(result, await probeFont(handle, head)); break;
      default: break;
    }
    if (result.duration !== undefined && !Number.isFinite(result.duration)) delete result.duration;
    return result;
  } catch (error) {
    return {path: normalized, size: 0, mtime: 0, error: (error as Error).message};
  } finally {
    await handle?.close();
  }
}

async function fingerprint(file: string): Promise<string | null> {
  let handle: FileHandle | undefined;
  try {
    const info = await stat(file);
    handle = await open(file, "r");
    const hash = createHash("sha1");
    hash.update(String(info.size));
    const chunk = 64 * 1024;
    hash.update(await readAt(handle, 0, Math.min(chunk, info.size)));
    if (info.size > chunk) hash.update(await readAt(handle, Math.max(chunk, info.size - chunk), Math.min(chunk, info.size - chunk)));
    return hash.digest("hex");
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

// Scanning dropped files and folders ----------------------------------------------

const skippedNames = new Set([".DS_Store", "Thumbs.db", "desktop.ini", "__MACOSX", ".git", "node_modules"]);

export interface ScannedFile {
  path: string;
  /** Path below the dropped item's parent (keeps the dropped folder's name). */
  rel: string;
  size: number;
  mtime: number;
}

async function scanSources(sources: string[], limit: number) {
  const files: ScannedFile[] = [];
  let truncated = false;
  const walk = async (directory: string, base: string) => {
    let entries;
    try {
      entries = await readdir(directory, {withFileTypes: true});
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= limit) {
        truncated = true;
        return;
      }
      if (skippedNames.has(entry.name) || entry.name.startsWith(".")) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full, base);
      else if (entry.isFile()) {
        try {
          const info = await stat(full);
          files.push({path: toPosix(full), rel: toPosix(path.relative(base, full)), size: info.size, mtime: info.mtimeMs});
        } catch {
          // Unreadable entries are left out of the import.
        }
      }
    }
  };
  for (const source of sources) {
    const absolute = requireAbsolute(source, "source");
    let info;
    try {
      info = await stat(absolute);
    } catch {
      continue;
    }
    if (info.isDirectory()) await walk(absolute, path.dirname(absolute));
    else files.push({path: toPosix(absolute), rel: path.basename(absolute), size: info.size, mtime: info.mtimeMs});
  }
  return {files, truncated};
}

export const methods: Record<string, Handler> = {
  /** Header facts for media files: dimensions, transparency, duration, font family. */
  "assets.probe": async (params: {paths: string[]}) => pool(params.paths.map((item) => requireAbsolute(item)), 16, probe),
  /** A music file's own loop points (Ogg/Opus/FLAC comments, WAV smpl), as the engine reads them. */
  "assets.loopPoints": async (params: {path: string}) => readLoopTags(requireAbsolute(params.path)),

  /** Expands dropped files and folders into a flat list (folders keep their name in `rel`). */
  "assets.scan": async (params: {sources: string[]; limit?: number}) => scanSources(params.sources, params.limit ?? 200_000),

  /** Size plus the first and last 64 KiB, hashed: equal fingerprints are almost surely equal files. */
  "assets.fingerprint": async (params: {paths: string[]}) => {
    const paths = params.paths.map((item) => requireAbsolute(item));
    const values = await pool(paths, 8, fingerprint);
    return Object.fromEntries(params.paths.map((item, index) => [item, values[index] ?? null]));
  },

  /** Copies files to exact destinations, never overwriting (a taken name gets -2, -3...). */
  "assets.copyMany": async (params: {items: {from: string; to: string}[]}) => {
    const taken = new Set<string>();
    const results: {from: string; path?: string; error?: string}[] = [];
    for (const item of params.items) {
      try {
        const from = requireAbsolute(item.from, "from");
        const to = await uniqueDestination(requireAbsolute(item.to, "to"), taken);
        taken.add(to.toLowerCase());
        await mkdir(path.dirname(to), {recursive: true});
        await copyFile(from, to);
        results.push({from: item.from, path: toPosix(to)});
      } catch (error) {
        results.push({from: item.from, error: (error as Error).message});
      }
    }
    return results;
  },

  /** Moves files or folders; a destination that exists is refused, not overwritten. */
  "assets.moveMany": async (params: {items: {from: string; to: string}[]}) => {
    const results: {from: string; path?: string; error?: string}[] = [];
    for (const item of params.items) {
      try {
        const from = requireAbsolute(item.from, "from");
        const to = requireAbsolute(item.to, "to");
        if (existsSync(to) && from.toLowerCase() !== to.toLowerCase()) throw Object.assign(new Error(`${toPosix(to)} already exists`), {code: "exists"});
        await mkdir(path.dirname(to), {recursive: true});
        await rename(from, to);
        results.push({from: item.from, path: toPosix(to)});
      } catch (error) {
        results.push({from: item.from, error: (error as Error).message});
      }
    }
    return results;
  },

  /** Moves many project files into the project's trash in one step (one Undo). */
  "assets.trashMany": async (params: {paths: string[]; projectRoot: string}) => {
    const root = requireAbsolute(params.projectRoot, "projectRoot");
    const stamp = new Date().toISOString().replaceAll(/[:.]/gu, "-");
    const results: {path: string; trashed?: string; error?: string}[] = [];
    for (const item of params.paths) {
      try {
        const target = requireAbsolute(item);
        const relative = path.relative(root, target);
        if (relative.startsWith("..") || path.isAbsolute(relative)) throw Object.assign(new Error("Only project files can be trashed"), {code: "outside-project"});
        const destination = path.join(root, ".prismatix-studio", "trash", stamp, relative);
        await mkdir(path.dirname(destination), {recursive: true});
        await rename(target, destination);
        results.push({path: item, trashed: toPosix(destination)});
      } catch (error) {
        results.push({path: item, error: (error as Error).message});
      }
    }
    return results;
  },
};
