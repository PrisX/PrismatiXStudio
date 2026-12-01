// Back up a project to one dated .zip, and restore a backup into a new
// folder. Written for hobbyists whose whole game is one folder: nothing to
// install, one file to keep or send.
//
// A backup holds the project's own files: never node_modules (its packages
// are junctions into the engine), the .prismatix cache, the build output
// (dist/ and any other folder the caller names) or the Studio's trash. The
// walk never follows a symbolic link or a Windows junction, so nothing
// outside the project is ever read. Files stream through the zip writer
// (a 200 MB video is never held in memory). Names are UTF-8 (Chinese and
// Japanese file names survive), and archives or files past 4 GB use ZIP64.
//
// Every backup carries a small marker with a random id, and this machine's
// Studio keeps the ids of the backups it made: a restore of one of those is
// "made here" (the Studio may trust it as it trusts a project it created);
// any other backup opens as an untrusted project. A restore always unpacks
// into a new folder, never over an existing one, and refuses entries that
// would land outside it.

import {createReadStream, createWriteStream, type WriteStream} from "node:fs";
import {lstat, mkdir, open, readdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {randomBytes} from "node:crypto";
import path from "node:path";
import {createDeflateRaw, createInflateRaw, crc32} from "node:zlib";
import {settingsDirectory} from "./trust.ts";

export const markerName = ".prismatix-backup.json";

/** Top-level folders a backup leaves out (case-insensitive). */
export const excludedTop = ["node_modules", ".prismatix", ".prismatix-studio", "dist"];

/** Extensions already compressed: stored as they are (deflating them again only costs time). */
const storedExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".ogg", ".opus", ".mp3", ".m4a", ".aac", ".flac",
  ".mp4", ".webm", ".mkv", ".mov", ".zip", ".7z", ".woff", ".woff2", ".pxgame"]);

export interface BackupEntry {
  /** Path inside the project, "/" separated. */
  name: string;
  /** Absolute path on disk. */
  path: string;
  size: number;
  mtime: Date;
}

/**
 * The files a backup of `root` holds, in a stable order. Symbolic links and
 * junctions are skipped (never followed); so are the excluded top-level
 * folders and `extraExcludes` (paths relative to the root, "/" separated).
 */
export async function backupEntries(root: string, extraExcludes: readonly string[] = []): Promise<{entries: BackupEntry[]; skippedLinks: string[]}> {
  const excluded = new Set([...excludedTop, ...extraExcludes].map((item) => item.replace(/^\/+|\/+$/gu, "").toLowerCase()).filter(Boolean));
  const entries: BackupEntry[] = [];
  const skippedLinks: string[] = [];
  const walk = async (directory: string, relative: string) => {
    const items = await readdir(directory, {withFileTypes: true});
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const item of items) {
      const rel = relative ? `${relative}/${item.name}` : item.name;
      if (excluded.has(rel.toLowerCase())) continue;
      const full = path.join(directory, item.name);
      // lstat: a junction or symbolic link is reported as a link and is never entered.
      const info = await lstat(full);
      if (info.isSymbolicLink() || item.isSymbolicLink()) {
        skippedLinks.push(rel);
        continue;
      }
      if (info.isDirectory()) await walk(full, rel);
      else if (info.isFile()) entries.push({name: rel, path: full, size: info.size, mtime: info.mtime});
    }
  };
  await walk(root, "");
  return {entries, skippedLinks};
}

// Writing ---------------------------------------------------------------------------------

const u32Max = 0xffffffff;

function dosTime(date: Date): {time: number; date: number} {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

interface Written {
  name: Buffer;
  method: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
  time: number;
  date: number;
}

class ZipWriter {
  private offset = 0;
  private readonly written: Written[] = [];
  private readonly out: WriteStream;
  constructor(out: WriteStream) {
    this.out = out;
  }

  private async write(chunk: Buffer): Promise<void> {
    this.offset += chunk.length;
    if (!this.out.write(chunk)) await new Promise<void>((resolve, reject) => {
      const done = () => {
        this.out.off("error", fail);
        resolve();
      };
      const fail = (error: Error) => {
        this.out.off("drain", done);
        reject(error);
      };
      this.out.once("drain", done);
      this.out.once("error", fail);
    });
  }

  /** Adds one entry from a stream of its bytes. */
  async add(name: string, source: AsyncIterable<Buffer>, mtime: Date, store: boolean): Promise<void> {
    const encoded = Buffer.from(name, "utf8");
    const method = store ? 0 : 8;
    const {time, date} = dosTime(mtime);
    const offset = this.offset;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    // Bit 3: sizes and CRC follow in a data descriptor; bit 11: the name is UTF-8.
    header.writeUInt16LE(0x0808, 6);
    header.writeUInt16LE(method, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt16LE(encoded.length, 26);
    await this.write(header);
    await this.write(encoded);

    let crc = 0;
    let size = 0;
    let compressed = 0;
    if (store) {
      for await (const chunk of source) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        compressed += chunk.length;
        await this.write(chunk);
      }
    } else {
      const deflate = createDeflateRaw({level: 6});
      const pump = (async () => {
        for await (const chunk of deflate as AsyncIterable<Buffer>) {
          compressed += chunk.length;
          await this.write(chunk);
        }
      })();
      for await (const chunk of source) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        if (!deflate.write(chunk)) await new Promise<void>((resolve) => deflate.once("drain", resolve));
      }
      deflate.end();
      await pump;
    }
    const large = size >= u32Max || compressed >= u32Max;
    const descriptor = Buffer.alloc(large ? 24 : 16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc >>> 0, 4);
    if (large) {
      descriptor.writeBigUInt64LE(BigInt(compressed), 8);
      descriptor.writeBigUInt64LE(BigInt(size), 16);
    } else {
      descriptor.writeUInt32LE(compressed, 8);
      descriptor.writeUInt32LE(size, 12);
    }
    await this.write(descriptor);
    this.written.push({name: encoded, method, crc: crc >>> 0, compressed, size, offset, time, date});
  }

  async finish(): Promise<number> {
    const start = this.offset;
    for (const entry of this.written) {
      const zip64: Buffer[] = [];
      if (entry.size >= u32Max) zip64.push(u64(entry.size));
      if (entry.compressed >= u32Max) zip64.push(u64(entry.compressed));
      if (entry.offset >= u32Max) zip64.push(u64(entry.offset));
      const extra = zip64.length > 0 ? Buffer.concat([u16pair(0x0001, zip64.length * 8), ...zip64]) : Buffer.alloc(0);
      const record = Buffer.alloc(46);
      record.writeUInt32LE(0x02014b50, 0);
      record.writeUInt16LE(zip64.length > 0 ? 45 : 20, 4);
      record.writeUInt16LE(zip64.length > 0 ? 45 : 20, 6);
      record.writeUInt16LE(0x0808, 8);
      record.writeUInt16LE(entry.method, 10);
      record.writeUInt16LE(entry.time, 12);
      record.writeUInt16LE(entry.date, 14);
      record.writeUInt32LE(entry.crc, 16);
      record.writeUInt32LE(Math.min(entry.compressed, u32Max), 20);
      record.writeUInt32LE(Math.min(entry.size, u32Max), 24);
      record.writeUInt16LE(entry.name.length, 28);
      record.writeUInt16LE(extra.length, 30);
      record.writeUInt32LE(Math.min(entry.offset, u32Max), 42);
      await this.write(record);
      await this.write(entry.name);
      if (extra.length > 0) await this.write(extra);
    }
    const size = this.offset - start;
    const count = this.written.length;
    if (count >= 0xffff || start >= u32Max || size >= u32Max) {
      const recordAt = this.offset;
      const eocd64 = Buffer.alloc(56);
      eocd64.writeUInt32LE(0x06064b50, 0);
      eocd64.writeBigUInt64LE(44n, 4);
      eocd64.writeUInt16LE(45, 12);
      eocd64.writeUInt16LE(45, 14);
      eocd64.writeBigUInt64LE(BigInt(count), 24);
      eocd64.writeBigUInt64LE(BigInt(count), 32);
      eocd64.writeBigUInt64LE(BigInt(size), 40);
      eocd64.writeBigUInt64LE(BigInt(start), 48);
      await this.write(eocd64);
      const locator = Buffer.alloc(20);
      locator.writeUInt32LE(0x07064b50, 0);
      locator.writeBigUInt64LE(BigInt(recordAt), 8);
      locator.writeUInt32LE(1, 16);
      await this.write(locator);
    }
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(Math.min(count, 0xffff), 8);
    eocd.writeUInt16LE(Math.min(count, 0xffff), 10);
    eocd.writeUInt32LE(Math.min(size, u32Max), 12);
    eocd.writeUInt32LE(Math.min(start, u32Max), 16);
    await this.write(eocd);
    await new Promise<void>((resolve, reject) => this.out.end((error?: Error | null) => (error ? reject(error) : resolve())));
    return this.offset;
  }
}

function u64(value: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value));
  return buffer;
}

function u16pair(a: number, b: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt16LE(a, 0);
  buffer.writeUInt16LE(b, 2);
  return buffer;
}

async function* once(buffer: Buffer): AsyncIterable<Buffer> {
  yield buffer;
}

/** "雨停之後 2026-12-01 1530.zip": the project's name and when, safe for any file system. */
export function backupFileName(project: string, at: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const safe = project.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, " ").replace(/\s+/gu, " ").trim().replace(/[. ]+$/u, "") || "project";
  return `${safe} ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}${pad(at.getMinutes())}.zip`;
}

async function knownBackups(): Promise<string[]> {
  try {
    const value = JSON.parse(await readFile(path.join(settingsDirectory(), "backups.json"), "utf8")) as {ids?: unknown};
    return Array.isArray(value.ids) ? value.ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

async function rememberBackup(id: string): Promise<void> {
  const ids = [...(await knownBackups()), id].slice(-2000);
  await mkdir(settingsDirectory(), {recursive: true});
  await writeFile(path.join(settingsDirectory(), "backups.json"), JSON.stringify({ids}), "utf8");
}

export interface BackupResult {
  /** The zip written (absolute). */
  path: string;
  files: number;
  bytes: number;
  skippedLinks: string[];
}

/**
 * Writes a backup of `root` into `folder` (made if needed). Excludes the
 * folder itself when it is inside the project. The zip is written under a
 * temporary name and renamed when complete, so a cancelled or failed backup
 * never leaves a half-written zip with the final name.
 */
export async function writeBackup(options: {root: string; folder: string; project: string; extraExcludes?: string[]; now?: Date}): Promise<BackupResult> {
  const root = path.resolve(options.root);
  const folder = path.resolve(options.folder);
  const inside = path.relative(root, folder);
  const extra = [...(options.extraExcludes ?? [])];
  if (inside && !inside.startsWith("..") && !path.isAbsolute(inside)) extra.push(inside.split(path.sep).join("/"));
  const {entries, skippedLinks} = await backupEntries(root, extra);
  await mkdir(folder, {recursive: true});
  let target = path.join(folder, backupFileName(options.project, options.now ?? new Date()));
  for (let n = 2; await exists(target); n += 1) target = target.replace(/( \d+)?\.zip$/u, ` ${n}.zip`);
  const partial = `${target}.partial`;
  const id = randomBytes(16).toString("hex");
  const writer = new ZipWriter(createWriteStream(partial));
  try {
    await writer.add(markerName, once(Buffer.from(JSON.stringify({format: "PrismatiXBackup", version: 1, id, project: options.project, made: new Date().toISOString()}))), new Date(), false);
    for (const entry of entries) {
      const store = storedExtensions.has(path.extname(entry.name).toLowerCase());
      await writer.add(entry.name, createReadStream(entry.path, {highWaterMark: 1 << 20}), entry.mtime, store);
    }
    const bytes = await writer.finish();
    await rename(partial, target);
    await rememberBackup(id);
    return {path: target.split(path.sep).join("/"), files: entries.length, bytes, skippedLinks};
  } catch (error) {
    await rm(partial, {force: true}).catch(() => undefined);
    throw error;
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch {
    return false;
  }
}

// Reading ---------------------------------------------------------------------------------

export interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
  directory: boolean;
}

/** The entries of a zip, from its central directory (ZIP64 aware). */
export async function readZipEntries(file: string): Promise<ZipEntry[]> {
  const handle = await open(file, "r");
  try {
    const {size} = await handle.stat();
    const tail = Math.min(size, 65557);
    const buffer = Buffer.alloc(tail);
    await handle.read(buffer, 0, tail, size - tail);
    let at = -1;
    for (let index = tail - 22; index >= 0; index -= 1) {
      if (buffer.readUInt32LE(index) === 0x06054b50) {
        at = index;
        break;
      }
    }
    if (at < 0) throw Object.assign(new Error("This file is not a zip backup"), {code: "not-a-backup"});
    let count = buffer.readUInt16LE(at + 10);
    let cdSize = buffer.readUInt32LE(at + 12);
    let cdOffset = buffer.readUInt32LE(at + 16);
    if (count === 0xffff || cdSize === u32Max || cdOffset === u32Max) {
      const locatorAt = at - 20;
      if (locatorAt >= 0 && buffer.readUInt32LE(locatorAt) === 0x07064b50) {
        const recordAt = Number(buffer.readBigUInt64LE(locatorAt + 8));
        const record = Buffer.alloc(56);
        await handle.read(record, 0, 56, recordAt);
        if (record.readUInt32LE(0) !== 0x06064b50) throw new Error("The zip's ZIP64 record is damaged");
        count = Number(record.readBigUInt64LE(32));
        cdSize = Number(record.readBigUInt64LE(40));
        cdOffset = Number(record.readBigUInt64LE(48));
      }
    }
    const directory = Buffer.alloc(cdSize);
    await handle.read(directory, 0, cdSize, cdOffset);
    const entries: ZipEntry[] = [];
    let position = 0;
    for (let index = 0; index < count; index += 1) {
      if (directory.readUInt32LE(position) !== 0x02014b50) throw new Error("The zip's directory is damaged");
      const flags = directory.readUInt16LE(position + 8);
      const method = directory.readUInt16LE(position + 10);
      const crc = directory.readUInt32LE(position + 16);
      let compressed = directory.readUInt32LE(position + 20);
      let entrySize = directory.readUInt32LE(position + 24);
      const nameLength = directory.readUInt16LE(position + 28);
      const extraLength = directory.readUInt16LE(position + 30);
      const commentLength = directory.readUInt16LE(position + 32);
      let offset = directory.readUInt32LE(position + 42);
      const nameBytes = directory.subarray(position + 46, position + 46 + nameLength);
      const name = flags & 0x0800 ? nameBytes.toString("utf8") : nameBytes.toString("latin1");
      let extra = position + 46 + nameLength;
      const extraEnd = extra + extraLength;
      while (extra + 4 <= extraEnd) {
        const id = directory.readUInt16LE(extra);
        const length = directory.readUInt16LE(extra + 2);
        if (id === 0x0001) {
          let field = extra + 4;
          if (entrySize === u32Max) {
            entrySize = Number(directory.readBigUInt64LE(field));
            field += 8;
          }
          if (compressed === u32Max) {
            compressed = Number(directory.readBigUInt64LE(field));
            field += 8;
          }
          if (offset === u32Max) offset = Number(directory.readBigUInt64LE(field));
        }
        extra += 4 + length;
      }
      entries.push({name, method, crc, compressed, size: entrySize, offset, directory: name.endsWith("/")});
      position = extraEnd + commentLength;
    }
    return entries;
  } finally {
    await handle.close();
  }
}

/** The path an entry unpacks to inside `destination`, or null when it would land outside it (or is not a plain relative path). */
export function safeEntryPath(destination: string, name: string): string | null {
  const normalized = name.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/u.test(normalized) || normalized.split("/").some((part) => part === "..")) return null;
  const target = path.resolve(destination, ...normalized.split("/").filter(Boolean));
  const relative = path.relative(destination, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return target;
}

async function extract(file: string, entry: ZipEntry, target: string): Promise<void> {
  const handle = await open(file, "r");
  let start: number;
  try {
    const header = Buffer.alloc(30);
    await handle.read(header, 0, 30, entry.offset);
    if (header.readUInt32LE(0) !== 0x04034b50) throw new Error(`The zip entry ${entry.name} is damaged`);
    start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally {
    await handle.close();
  }
  await mkdir(path.dirname(target), {recursive: true});
  const out = createWriteStream(target, {flags: "wx"});
  let crc = 0;
  const input = entry.compressed === 0 ? once(Buffer.alloc(0)) : createReadStream(file, {start, end: start + entry.compressed - 1, highWaterMark: 1 << 20});
  const source: AsyncIterable<Buffer> = entry.method === 0 ? input : (() => {
    if (entry.method !== 8) throw new Error(`The zip entry ${entry.name} uses a compression this Studio does not read`);
    const inflate = createInflateRaw();
    void (async () => {
      try {
        for await (const chunk of input) if (!inflate.write(chunk)) await new Promise<void>((resolve) => inflate.once("drain", resolve));
        inflate.end();
      } catch (error) {
        inflate.destroy(error as Error);
      }
    })();
    return inflate as AsyncIterable<Buffer>;
  })();
  try {
    for await (const chunk of source) {
      crc = crc32(chunk, crc);
      if (!out.write(chunk)) await new Promise<void>((resolve) => out.once("drain", resolve));
    }
  } finally {
    await new Promise<void>((resolve) => out.end(() => resolve()));
  }
  if ((crc >>> 0) !== entry.crc) throw new Error(`The zip entry ${entry.name} is damaged (its checksum does not match)`);
}

export interface RestoreResult {
  /** The new project folder (absolute, "/" separated). */
  root: string;
  files: number;
  /** A backup this machine's Studio made (its id is one it wrote). */
  madeHere: boolean;
  /** The project's name from the marker, when the backup has one. */
  project: string | null;
}

/**
 * Unpacks a backup into a new folder `name` under `parent` (" 2", " 3"…
 * when the name is taken): never over an existing folder. Refuses entries
 * outside the folder and links. On failure the half-made folder is removed
 * (it was made here and holds only what this restore wrote).
 */
export async function restoreBackup(options: {zip: string; parent: string; name: string}): Promise<RestoreResult> {
  const zip = path.resolve(options.zip);
  const entries = await readZipEntries(zip);
  const base = options.name.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, " ").replace(/\s+/gu, " ").trim().replace(/[. ]+$/u, "") || "project";
  let destination = path.join(path.resolve(options.parent), base);
  for (let n = 2; await exists(destination); n += 1) destination = path.join(path.resolve(options.parent), `${base} ${n}`);
  await mkdir(destination, {recursive: false}).catch(async (error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    await mkdir(path.dirname(destination), {recursive: true});
    await mkdir(destination);
  });
  let marker: {id?: unknown; project?: unknown} | null = null;
  let files = 0;
  try {
    for (const entry of entries) {
      if (entry.name === markerName) {
        const target = path.join(destination, markerName);
        await extract(zip, entry, target);
        try {
          marker = JSON.parse(await readFile(target, "utf8")) as {id?: unknown; project?: unknown};
        } catch {
          marker = null;
        }
        await rm(target, {force: true});
        continue;
      }
      const target = safeEntryPath(destination, entry.name);
      if (!target) throw Object.assign(new Error(`The backup holds a path outside its folder: ${entry.name}`), {code: "unsafe-entry"});
      if (entry.directory) {
        await mkdir(target, {recursive: true});
        continue;
      }
      await extract(zip, entry, target);
      files += 1;
    }
  } catch (error) {
    await rm(destination, {recursive: true, force: true}).catch(() => undefined);
    throw error;
  }
  const ids = await knownBackups();
  const madeHere = typeof marker?.id === "string" && ids.includes(marker.id);
  return {root: destination.split(path.sep).join("/"), files, madeHere, project: typeof marker?.project === "string" ? marker.project : null};
}
