// Back up a project to one dated .zip, and restore a backup into a new
// folder. Written for hobbyists whose whole game is one folder: nothing to
// install, one file to keep or send.
//
// Two kinds of zip:
// - a backup ("full"), for the author: every file of the project, signing
//   keys and passwords included (losing a signing keystore is worse than
//   anything), never node_modules (its packages are junctions into the
//   engine), the .prismatix cache, the build output, the Studio's trash, OS
//   junk (Thumbs.db, desktop.ini, .DS_Store) or, unless asked, .git;
// - a copy to share ("share"): the same without .git, key-like files, the
//   files the Ship targets sign with, .env files and the per-user Studio
//   state; it never comes back trusted. Its package.json and
//   package-lock.json name the engine's packages by version instead of by a
//   path into the sender's Studio (bridge/engine-refs.ts).
// The walk never follows a symbolic link or a Windows junction, so nothing
// outside the project is ever read, and it leaves out the folder the zip is
// written to (by its real path, whatever its name). Files stream through the
// zip writer (a 200 MB video is never held in memory). A file that cannot be
// read (locked, gone) is skipped and reported; the backup is then marked
// incomplete. Names are UTF-8 and archives or files past 4 GB use ZIP64.
//
// Trust: this Studio keeps, in its own settings folder (never in the zip or
// the project), a record of every backup it wrote: its id, the SHA-256 of the
// finished zip, whether the project was trusted then and with which engine.
// A restore trusts the new folder only when the zip's hash matches such a
// record of a trusted project, and restores that engine choice. Anything
// else (another machine's backup, a shared copy, a zip changed in any way)
// opens untrusted with the usual question.
//
// A restore checks the whole zip before it writes anything: names that are
// unsafe on any system, duplicates or names that differ only by case or
// Unicode form, entries that overlap, sizes that do not add up or cannot fit
// on the disk. It always unpacks into a new folder, never over an existing
// one; on any failure (or Cancel) that half-made folder is removed.

import {createReadStream, createWriteStream} from "node:fs";
import {lstat, mkdir, open, readdir, readFile, realpath, rename, rm, statfs, writeFile, type FileHandle} from "node:fs/promises";
import {createHash, randomBytes} from "node:crypto";
import path from "node:path";
import {Transform, Writable, type TransformCallback} from "node:stream";
import {pipeline} from "node:stream/promises";
import {createDeflateRaw, createInflateRaw, crc32} from "node:zlib";
import {projectTrustInfo, settingsDirectory, type ProjectEngineChoice} from "./trust.ts";
import {sharedPackageText} from "./engine-refs.ts";

export const markerName = ".prismatix-backup.json";

export type BackupKind = "full" | "share";

/** Top-level folders every zip leaves out (case-insensitive): engine junctions, caches, build output. */
export const excludedTop = ["node_modules", ".prismatix", "dist"];
/** Inside .prismatix, what a full backup keeps: the copies `prismatix ids` makes before it changes save identities. */
const keptPrismatix = /^identity-backup-/iu;
/** Files no project needs, wherever they are (OS junk). */
const junkNames = new Set(["thumbs.db", "ehthumbs.db", "desktop.ini", ".ds_store"]);
/** What the Studio keeps for the project in .prismatix-studio and a shared copy carries (asset tags and library choices, Story map and Screen flow layouts). */
const sharedStudioFiles = new Set(["assets.json", "flow.json", "gameflow.json"]);

/** Whether a file name looks like a key, a certificate store or a password file. */
export function keyLike(name: string): boolean {
  const base = name.split("/").pop()!.toLowerCase();
  return /^\.env(\..*)?$/u.test(base) || /\.(pem|key|p12|pfx|jks|keystore)$/u.test(base) || /private[-_ .]?key/u.test(base);
}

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

export interface SkippedFile {
  name: string;
  /** The system's code (EBUSY, ENOENT, EPERM…). */
  reason: string;
}

const isWindows = process.platform === "win32";
const fold = (value: string) => (isWindows ? value.replaceAll("\\", "/").toLowerCase() : value.replaceAll("\\", "/")).replace(/\/+$/u, "");

function failure(code: string, message: string, data?: Record<string, unknown>): Error {
  return Object.assign(new Error(message), {code}, data ? {data} : {});
}

function cancelled(): Error {
  return failure("cancelled", "Cancelled");
}

function checkSignal(signal?: AbortSignal) {
  if (signal?.aborted) throw cancelled();
}

/** The files the Ship targets sign with (prismatix.json: keystores, certificates, signing keys), relative to the project, folded. */
async function identityFiles(root: string): Promise<Set<string>> {
  const found = new Set<string>();
  let manifest: unknown;
  try {
    manifest = JSON.parse(await readFile(path.join(root, "prismatix.json"), "utf8"));
  } catch {
    return found;
  }
  const add = (value: string) => {
    const absolute = path.resolve(root, value);
    const relative = path.relative(root, absolute);
    if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) found.add(fold(relative.split(path.sep).join("/")));
  };
  const visit = (value: unknown, signing: boolean) => {
    if (typeof value === "string") {
      if (signing) add(value);
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const named = /keystore|certificate|cert(ificate)?file|signing|privatekey|identity/iu.test(key);
      if (Array.isArray(item)) item.forEach((each) => visit(each, signing || named));
      else if (item && typeof item === "object") visit(item, signing || named);
      else if (typeof item === "string" && (named || (signing && /^(path|file)$/iu.test(key)))) add(item);
    }
  };
  visit(manifest, false);
  return found;
}

export interface WalkResult {
  entries: BackupEntry[];
  skippedLinks: string[];
  /** Folders or files that could not be listed or looked at. */
  skipped: SkippedFile[];
  /** Key-like files the zip holds (a full backup). */
  secrets: string[];
  /** What a copy to share left out on purpose (beyond what every zip leaves out). */
  leftOut: string[];
}

/**
 * The files a zip of `root` holds, in a stable order. Symbolic links and
 * junctions are skipped (never followed); so are the excluded folders, OS
 * junk, `extraExcludes` (paths relative to the root, "/" separated) and the
 * folders in `excludeReal` (real paths: the folder the zip goes to).
 */
export async function backupEntries(root: string, options: {kind?: BackupKind; includeGit?: boolean; extraExcludes?: readonly string[]; excludeReal?: readonly string[]} = {}): Promise<WalkResult> {
  const kind = options.kind ?? "full";
  const realRoot = await realpath(root);
  const excluded = new Set([...excludedTop, ...(options.extraExcludes ?? [])].map((item) => item.replace(/^\/+|\/+$/gu, "").toLowerCase()).filter(Boolean));
  const excludeReal = new Set((options.excludeReal ?? []).map(fold));
  const identities = await identityFiles(realRoot);
  const result: WalkResult = {entries: [], skippedLinks: [], skipped: [], secrets: [], leftOut: []};
  const walk = async (directory: string, relative: string) => {
    let items;
    try {
      items = await readdir(directory, {withFileTypes: true});
    } catch (error) {
      result.skipped.push({name: relative || ".", reason: String((error as NodeJS.ErrnoException).code ?? "unreadable")});
      return;
    }
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const item of items) {
      const rel = relative ? `${relative}/${item.name}` : item.name;
      const lower = rel.toLowerCase();
      const parts = lower.split("/");
      if (excluded.has(lower)) {
        // .prismatix is a cache, but the copies `prismatix ids` keeps of earlier save identities are not.
        if (lower !== ".prismatix" || kind !== "full") continue;
      }
      if (parts[0] === ".prismatix" && parts.length === 2 && !keptPrismatix.test(item.name)) continue;
      if (junkNames.has(item.name.toLowerCase())) continue;
      if (lower === ".prismatix-studio/trash") continue;
      if (lower === ".git" && (kind === "share" || !options.includeGit)) {
        if (kind === "share") result.leftOut.push(".git/");
        continue;
      }
      const full = path.join(directory, item.name);
      if (excludeReal.has(fold(full))) continue;
      // lstat: a junction or symbolic link is reported as a link and is never entered.
      let info;
      try {
        info = await lstat(full);
      } catch (error) {
        result.skipped.push({name: rel, reason: String((error as NodeJS.ErrnoException).code ?? "unreadable")});
        continue;
      }
      if (info.isSymbolicLink() || item.isSymbolicLink()) {
        result.skippedLinks.push(rel);
        continue;
      }
      if (info.isDirectory()) {
        await walk(full, rel);
        continue;
      }
      if (!info.isFile()) continue;
      const secret = keyLike(rel) || identities.has(fold(rel));
      if (kind === "share") {
        // Per-user Studio state stays home; asset tags and the map layouts travel with the project.
        if (parts[0] === ".prismatix-studio" && !(parts.length === 2 && sharedStudioFiles.has(parts[1]!))) {
          result.leftOut.push(rel);
          continue;
        }
        if (secret) {
          result.leftOut.push(rel);
          continue;
        }
      } else if (secret) result.secrets.push(rel);
      result.entries.push({name: rel, path: full, size: info.size, mtime: info.mtime});
    }
  };
  await walk(realRoot, "");
  return result;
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

/**
 * Writes a zip through a file handle at known positions, so an entry whose
 * source fails part-way (a file locked or removed while it was read) is
 * taken back: the next entry is written over it and the file is cut to its
 * real end when it is finished.
 */
class ZipWriter {
  private offset = 0;
  private readonly written: Written[] = [];
  private readonly handle: FileHandle;
  private readonly signal?: AbortSignal;
  constructor(handle: FileHandle, signal?: AbortSignal) {
    this.handle = handle;
    this.signal = signal;
  }

  private async write(chunk: Buffer): Promise<void> {
    let done = 0;
    while (done < chunk.length) {
      const {bytesWritten} = await this.handle.write(chunk, done, chunk.length - done, this.offset);
      done += bytesWritten;
      this.offset += bytesWritten;
    }
  }

  /** Adds one entry from a stream of its bytes; when the source fails, nothing of the entry stays and the error is thrown. */
  async add(name: string, source: AsyncIterable<Buffer>, mtime: Date, store: boolean): Promise<void> {
    const encoded = Buffer.from(name, "utf8");
    const method = store ? 0 : 8;
    const {time, date} = dosTime(mtime);
    const offset = this.offset;
    try {
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      // Bit 3: sizes and CRC follow in a data descriptor; bit 11: the name is UTF-8.
      header.writeUInt16LE(0x0808, 6);
      header.writeUInt16LE(method, 8);
      header.writeUInt16LE(time, 10);
      header.writeUInt16LE(date, 12);
      header.writeUInt16LE(encoded.length, 26);
      await this.write(Buffer.concat([header, encoded]));

      let crc = 0;
      let size = 0;
      let compressed = 0;
      if (store) {
        for await (const chunk of source) {
          checkSignal(this.signal);
          crc = crc32(chunk, crc);
          size += chunk.length;
          compressed += chunk.length;
          await this.write(chunk);
        }
      } else {
        const deflate = createDeflateRaw({level: 6});
        const collected: Buffer[] = [];
        deflate.on("data", (chunk: Buffer) => collected.push(chunk));
        const flush = async () => {
          while (collected.length > 0) {
            const chunk = collected.shift()!;
            compressed += chunk.length;
            await this.write(chunk);
          }
        };
        const ended = new Promise<void>((resolve, reject) => {
          deflate.once("end", resolve);
          deflate.once("error", reject);
        });
        try {
          for await (const chunk of source) {
            checkSignal(this.signal);
            crc = crc32(chunk, crc);
            size += chunk.length;
            await new Promise<void>((resolve, reject) => deflate.write(chunk, (error) => (error ? reject(error) : resolve())));
            await flush();
          }
          deflate.end();
          await ended;
          await flush();
        } finally {
          deflate.destroy();
        }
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
    } catch (error) {
      // Taken back: the next entry starts where this one did.
      this.offset = offset;
      throw error;
    }
  }

  async finish(): Promise<number> {
    const start = this.offset;
    const records: Buffer[] = [];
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
      records.push(record, entry.name, extra);
      if (records.length > 3000) await this.write(Buffer.concat(records.splice(0)));
    }
    if (records.length > 0) await this.write(Buffer.concat(records));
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
    // An entry taken back at the end may have left bytes past the real end.
    await this.handle.truncate(this.offset);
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

/** The bytes of an open file, 1 MB at a time; read errors are thrown to the caller. */
async function* chunksOf(handle: FileHandle): AsyncIterable<Buffer> {
  for (;;) {
    const buffer = Buffer.allocUnsafe(1 << 20);
    const {bytesRead} = await handle.read(buffer, 0, buffer.length, null);
    if (bytesRead === 0) return;
    yield buffer.subarray(0, bytesRead);
  }
}

const safeName = (value: string) => value.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, " ").replace(/\s+/gu, " ").trim().replace(/[. ]+$/u, "");
const pad = (value: number) => String(value).padStart(2, "0");

/**
 * "雨停之後 2026-12-01 1530.zip": the project's name and when, safe for any
 * file system. `taken` > 0 when that name is taken: the seconds are added
 * ("… 153045.zip"), then a number after them ("… 153045 2.zip").
 */
export function backupFileName(project: string, at: Date, taken = 0): string {
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}${pad(at.getMinutes())}`;
  const name = `${safeName(project) || "project"} ${stamp}`;
  if (taken === 0) return `${name}.zip`;
  const seconds = `${name}${pad(at.getSeconds())}`;
  return taken === 1 ? `${seconds}.zip` : `${seconds} ${taken}.zip`;
}

// The record of the backups this Studio wrote ---------------------------------------------

export interface BackupRecord {
  id: string;
  /** SHA-256 of the finished zip (hex). */
  sha256: string;
  kind: BackupKind;
  /** Whether the project was trusted when it was backed up, and with which engine. */
  trusted: boolean;
  engine: ProjectEngineChoice | null;
  /** Some files could not be read and are missing from it. */
  incomplete: boolean;
  project: string;
  at: number;
}

const recordsFile = () => path.join(settingsDirectory(), "backups.json");
const maxRecords = 2000;

/** The backups this Studio wrote (a backup not listed here restores untrusted). */
export async function backupRecords(): Promise<BackupRecord[]> {
  try {
    const value = JSON.parse(await readFile(recordsFile(), "utf8")) as {records?: unknown};
    return Array.isArray(value.records) ? value.records.filter((item): item is BackupRecord =>
      !!item && typeof item === "object" && typeof (item as BackupRecord).sha256 === "string" && typeof (item as BackupRecord).id === "string") : [];
  } catch {
    return [];
  }
}

async function rememberBackup(record: BackupRecord): Promise<void> {
  const records = [...(await backupRecords()), record].slice(-maxRecords);
  await mkdir(settingsDirectory(), {recursive: true});
  const file = recordsFile();
  const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(temporary, JSON.stringify({version: 1, records}), "utf8");
  await rename(temporary, file);
}

async function sha256Of(file: string, signal?: AbortSignal): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, {highWaterMark: 1 << 20, signal})) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** A failure to write, in words the page can say: the disk is full, or the place cannot be written. */
function writeFailure(error: unknown, where: string): Error {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "cancelled" || (error as Error)?.name === "AbortError") return cancelled();
  if (code === "ENOSPC") return failure("disk-full", `There is no room left on the disk for ${where}`, {path: where});
  if (code === "EPERM" || code === "EACCES" || code === "EISDIR" || code === "EROFS" || code === "ENOTDIR" || code === "EEXIST" || code === "EINVAL" || code === "ENOENT") {
    return failure("cannot-write", `${where} cannot be written (${code})`, {path: where, reason: code});
  }
  return error instanceof Error ? error : new Error(String(error));
}

export interface BackupResult {
  /** The zip written (absolute). */
  path: string;
  files: number;
  bytes: number;
  skippedLinks: string[];
  /** Files that could not be read: the backup is incomplete without them. */
  skipped: SkippedFile[];
  incomplete: boolean;
  /** Key-like files a full backup holds (it should not be shared). */
  secrets: string[];
  /** What a copy to share left out. */
  leftOut: string[];
}

/**
 * Writes a zip of `root` into `folder` (made if needed). The folder itself is
 * left out when it is inside the project. The zip is written under a
 * temporary name and renamed when complete, so a cancelled or failed backup
 * never leaves a half-written zip with the final name (nor the temporary one).
 */
export async function writeBackup(options: {
  root: string; folder: string; project: string; kind?: BackupKind; includeGit?: boolean; fileLabel?: string;
  extraExcludes?: string[]; now?: Date; signal?: AbortSignal;
}): Promise<BackupResult> {
  const kind = options.kind ?? "full";
  const root = path.resolve(options.root);
  const folder = path.resolve(options.folder);
  try {
    await mkdir(folder, {recursive: true});
  } catch (error) {
    throw writeFailure(error, folder.split(path.sep).join("/"));
  }
  const realFolder = await realpath(folder).catch(() => folder);
  checkSignal(options.signal);
  const walk = await backupEntries(root, {kind, includeGit: options.includeGit, extraExcludes: options.extraExcludes, excludeReal: [realFolder, folder]});
  const now = options.now ?? new Date();
  const label = options.fileLabel ?? options.project;
  let target = path.join(folder, backupFileName(label, now));
  for (let n = 1; await exists(target); n += 1) target = path.join(folder, backupFileName(label, now, n));
  const partial = `${target}.partial`;
  const id = randomBytes(16).toString("hex");
  const skipped = [...walk.skipped];
  let handle: FileHandle | null = null;
  const where = target.split(path.sep).join("/");
  try {
    try {
      handle = await open(partial, "w");
    } catch (error) {
      throw writeFailure(error, where);
    }
    const writer = new ZipWriter(handle, options.signal);
    const marker = {format: "PrismatiXBackup", version: 2, kind, id, project: options.project, made: new Date().toISOString()};
    try {
      await writer.add(markerName, once(Buffer.from(JSON.stringify(marker))), new Date(), false);
    } catch (error) {
      throw writeFailure(error, where);
    }
    let files = 0;
    for (const entry of walk.entries) {
      checkSignal(options.signal);
      const store = storedExtensions.has(path.extname(entry.name).toLowerCase());
      if (kind === "share" && (entry.name === "package.json" || entry.name === "package-lock.json")) {
        // The engine's packages by version, not by a path into this computer's Studio.
        const text = await readFile(entry.path, "utf8").catch(() => null);
        if (text !== null) {
          try {
            await writer.add(entry.name, once(Buffer.from(sharedPackageText(entry.name, text), "utf8")), entry.mtime, store);
            files += 1;
          } catch (error) {
            throw writeFailure(error, where);
          }
          continue;
        }
      }
      let source: FileHandle;
      try {
        source = await open(entry.path, "r");
      } catch (error) {
        // Locked by another program, removed meanwhile, not readable: skipped, reported, the rest goes on.
        skipped.push({name: entry.name, reason: String((error as NodeJS.ErrnoException).code ?? "unreadable")});
        continue;
      }
      let readError: NodeJS.ErrnoException | null = null;
      const reading = async function* () {
        try {
          yield* chunksOf(source);
        } catch (error) {
          readError = error as NodeJS.ErrnoException;
          throw error;
        }
      };
      try {
        await writer.add(entry.name, reading(), entry.mtime, store);
        files += 1;
      } catch (error) {
        if (!readError) throw writeFailure(error, where);
        skipped.push({name: entry.name, reason: String((readError as NodeJS.ErrnoException).code ?? "unreadable")});
      } finally {
        await source.close().catch(() => undefined);
      }
    }
    let bytes: number;
    try {
      bytes = await writer.finish();
      await handle.close();
      handle = null;
      await rename(partial, target);
    } catch (error) {
      throw writeFailure(error, where);
    }
    const incomplete = skipped.length > 0;
    // Only a backup for the author is ever recorded; a copy to share never restores trusted.
    if (kind === "full") {
      const trust = await projectTrustInfo(root).catch(() => null);
      await rememberBackup({
        id, sha256: await sha256Of(target), kind, incomplete, project: options.project, at: Date.now(),
        trusted: trust?.state === "trusted", engine: trust?.state === "trusted" ? trust.engine : null,
      });
    }
    return {path: where, files, bytes, skippedLinks: walk.skippedLinks, skipped, incomplete, secrets: walk.secrets, leftOut: walk.leftOut};
  } catch (error) {
    await handle?.close().catch(() => undefined);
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
  /** The name's bytes as stored. */
  raw: Buffer;
  /** The name is flagged UTF-8 (or carries a Unicode path field). */
  utf8: boolean;
  method: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
  directory: boolean;
}

export interface ZipDirectory {
  entries: ZipEntry[];
  /** Where the central directory starts: every entry's data lies before it. */
  directoryOffset: number;
  fileSize: number;
}

/** The entries of a zip, from its central directory (ZIP64 aware). */
export async function readZipDirectory(file: string): Promise<ZipDirectory> {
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
    if (at < 0) throw failure("not-a-backup", "This file is not a zip backup");
    let count = buffer.readUInt16LE(at + 10);
    let cdSize = buffer.readUInt32LE(at + 12);
    let cdOffset = buffer.readUInt32LE(at + 16);
    if (count === 0xffff || cdSize === u32Max || cdOffset === u32Max) {
      const locatorAt = at - 20;
      if (locatorAt >= 0 && buffer.readUInt32LE(locatorAt) === 0x07064b50) {
        const recordAt = Number(buffer.readBigUInt64LE(locatorAt + 8));
        const record = Buffer.alloc(56);
        await handle.read(record, 0, 56, recordAt);
        if (record.readUInt32LE(0) !== 0x06064b50) throw failure("damaged", "The zip's ZIP64 record is damaged");
        count = Number(record.readBigUInt64LE(32));
        cdSize = Number(record.readBigUInt64LE(40));
        cdOffset = Number(record.readBigUInt64LE(48));
      }
    }
    if (count > maxEntries) throw failure("too-many-files", `The backup holds ${count} files`, {count, limit: maxEntries});
    if (cdOffset + cdSize > size || cdSize > 512 * 1024 * 1024) throw failure("damaged", "The zip's directory is damaged");
    const directory = Buffer.alloc(cdSize);
    await handle.read(directory, 0, cdSize, cdOffset);
    const entries: ZipEntry[] = [];
    let position = 0;
    for (let index = 0; index < count; index += 1) {
      if (position + 46 > directory.length || directory.readUInt32LE(position) !== 0x02014b50) throw failure("damaged", "The zip's directory is damaged");
      const flags = directory.readUInt16LE(position + 8);
      const method = directory.readUInt16LE(position + 10);
      const crc = directory.readUInt32LE(position + 16);
      let compressed = directory.readUInt32LE(position + 20);
      let entrySize = directory.readUInt32LE(position + 24);
      const nameLength = directory.readUInt16LE(position + 28);
      const extraLength = directory.readUInt16LE(position + 30);
      const commentLength = directory.readUInt16LE(position + 32);
      let offset = directory.readUInt32LE(position + 42);
      const raw = Buffer.from(directory.subarray(position + 46, position + 46 + nameLength));
      let unicodePath: string | null = null;
      let extra = position + 46 + nameLength;
      const extraEnd = extra + extraLength;
      if (extraEnd + commentLength > directory.length) throw failure("damaged", "The zip's directory is damaged");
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
        } else if (id === 0x7075 && length > 5) {
          // Info-ZIP Unicode Path: the name in UTF-8, valid while it matches the stored name's CRC.
          const nameCrc = directory.readUInt32LE(extra + 5);
          if ((crc32(raw) >>> 0) === nameCrc) unicodePath = directory.subarray(extra + 9, extra + 4 + length).toString("utf8");
        }
        extra += 4 + length;
      }
      const utf8 = (flags & 0x0800) !== 0 || unicodePath !== null;
      const name = unicodePath ?? raw.toString(utf8 ? "utf8" : "latin1");
      entries.push({name, raw, utf8, method, crc, compressed, size: entrySize, offset, directory: name.endsWith("/")});
      position = extraEnd + commentLength;
    }
    return {entries, directoryOffset: cdOffset, fileSize: size};
  } finally {
    await handle.close();
  }
}

/** The entries of a zip, from its central directory (ZIP64 aware). */
export async function readZipEntries(file: string): Promise<ZipEntry[]> {
  return (await readZipDirectory(file)).entries;
}

// Names -----------------------------------------------------------------------------------

/** Names Windows reserves for devices, whatever the extension (CON, CON.txt, COM1.png…). */
const reservedDevice = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$|clock\$)$/iu;

/**
 * Why one part of a path cannot be a file or folder name on every system, or
 * null when it can. Checked on every platform, so a backup restores the same
 * everywhere.
 */
export function unsafeSegment(segment: string): string | null {
  if (/[\u0000-\u001f\u007f]/u.test(segment)) return "control";
  if (/[:<>"|?*]/u.test(segment)) return "character";
  if (/[. ]$/u.test(segment)) return "trailing";
  if (reservedDevice.test(segment.split(".")[0]!.trimEnd())) return "device";
  if (segment.normalize("NFC").trim() === "") return "empty";
  return null;
}

/**
 * The path an entry unpacks to inside `destination`, or null when it would
 * land outside it, is not a plain relative path, or has a part no system can
 * take (a drive, a device name, a stream, a name ending in a dot or space).
 * Empty parts and "." are dropped.
 */
export function safeEntryPath(destination: string, name: string): string | null {
  const normalized = name.replaceAll("\\", "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/u.test(normalized)) return null;
  const parts = normalized.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.length === 0 || parts.some((part) => part === ".." || unsafeSegment(part) !== null)) return null;
  const target = path.resolve(destination, ...parts);
  const relative = path.relative(destination, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return target;
}

/** The name as it lands on a case-insensitive disk that does not tell Unicode forms apart. */
const collisionKey = (name: string) => name.replaceAll("\\", "/").split("/").filter((part) => part !== "" && part !== ".").join("/").normalize("NFC").toLowerCase();

export const nameEncodings = ["utf-8", "shift_jis", "gbk", "big5"] as const;
export type NameEncoding = (typeof nameEncodings)[number];

/**
 * How plausible `bytes` are as a name an author typed in `encoding`, from 0
 * to 1: by the region of each double-byte character (kana and the common
 * ideographs score high; extension regions, rare ideographs and half-width
 * katakana, the usual signs of a wrong guess, score low).
 */
function plausibility(bytes: Buffer, encoding: Exclude<NameEncoding, "utf-8">): number {
  let total = 0;
  let count = 0;
  for (let at = 0; at < bytes.length; count += 1) {
    const lead = bytes[at]!;
    if (lead < 0x80) {
      total += 1;
      at += 1;
      continue;
    }
    if (encoding === "shift_jis") {
      if (lead >= 0xa1 && lead <= 0xdf) {
        total += 0.1; // half-width katakana
        at += 1;
        continue;
      }
      total += lead === 0x82 || lead === 0x83 ? 1 : lead === 0x81 ? 0.8 : lead >= 0x88 && lead <= 0x98 ? 0.9 : (lead >= 0x99 && lead <= 0x9f) || (lead >= 0xe0 && lead <= 0xea) ? 0.5 : 0.2;
    } else if (encoding === "gbk") {
      const trail = bytes[at + 1] ?? 0;
      total += trail >= 0xa1 && lead >= 0xb0 && lead <= 0xd7 ? 1 : trail >= 0xa1 && lead >= 0xd8 && lead <= 0xf7 ? 0.7 : lead >= 0xa1 && lead <= 0xa9 ? 0.6 : 0.2;
    } else {
      total += lead >= 0xa4 && lead <= 0xc6 ? 1 : lead >= 0xc9 && lead <= 0xf9 ? 0.6 : lead >= 0xa1 && lead <= 0xa3 ? 0.6 : 0.2;
    }
    at += 2;
  }
  return count === 0 ? 1 : total / count;
}

export interface NameChoice {
  encoding: NameEncoding;
  /** A few names as they would be. */
  sample: string[];
  score: number;
}

/**
 * The encoding of the names that are not flagged UTF-8: UTF-8 when they are
 * valid UTF-8 (many tools write it without the flag), else the one of
 * Shift-JIS, GBK and Big5 that reads them plausibly. `choices` lists the
 * candidates when it is not clear (the page asks the author), `encoding` is
 * null then.
 */
export function guessNameEncoding(raw: readonly Buffer[]): {encoding: NameEncoding | null; choices: NameChoice[]} {
  const foreign = raw.filter((bytes) => bytes.some((byte) => byte >= 0x80));
  if (foreign.length === 0) return {encoding: "utf-8", choices: []};
  const choices: NameChoice[] = [];
  for (const encoding of nameEncodings) {
    const decoder = new TextDecoder(encoding, {fatal: true});
    try {
      const names = foreign.map((bytes) => decoder.decode(bytes));
      if (encoding === "utf-8") return {encoding, choices: []};
      const score = foreign.reduce((sum, bytes) => sum + plausibility(bytes, encoding), 0) / foreign.length;
      choices.push({encoding, sample: names.slice(0, 4), score});
    } catch {
      // Not this encoding.
    }
  }
  choices.sort((a, b) => b.score - a.score);
  const [best, second] = choices;
  if (best && best.score >= 0.85 && (!second || best.score - second.score >= 0.15)) return {encoding: best.encoding, choices};
  // The author picks among the plausible ones only.
  return {encoding: null, choices: choices.filter((choice) => choice.score >= (best?.score ?? 0) - 0.3)};
}

// Checking a zip before anything is written -----------------------------------------------

/** More entries than any project has (real ones have tens of thousands). */
export const maxEntries = 250_000;
/** Deflate cannot compress better than about 1032:1; a declared size beyond that is not real. */
const maxRatio = 1100;

interface PlannedEntry extends ZipEntry {
  target: string | null;
  dataStart: number;
}

export interface RestorePlan {
  entries: PlannedEntry[];
  total: number;
  marker: PlannedEntry | null;
}

/**
 * Checks a zip as a whole before a restore writes anything, and returns what
 * it will write. Refuses (with a code and details) names that cannot be made
 * on every system, duplicates and names that collide ignoring case or
 * Unicode form, entries that overlap or lie outside the data, sizes that
 * cannot be true, and a total that does not fit on the disk.
 */
export async function planRestore(zip: string, options: {destinationParent: string; encoding?: NameEncoding; freeBytes?: number}): Promise<RestorePlan> {
  const {entries, directoryOffset, fileSize} = await readZipDirectory(zip);
  // Names not flagged UTF-8: decoded as their encoding (asking when it is not clear).
  const unflagged = entries.filter((entry) => !entry.utf8);
  if (unflagged.length > 0) {
    let encoding: NameEncoding | null = options.encoding ?? null;
    if (!encoding) {
      const guess = guessNameEncoding(unflagged.map((entry) => entry.raw));
      if (!guess.encoding) {
        throw failure("names-ambiguous", "The backup's file names are in an encoding that is not clear",
          {choices: guess.choices.map(({encoding, sample}) => ({encoding, sample}))});
      }
      encoding = guess.encoding;
    }
    const decoder = new TextDecoder(encoding);
    for (const entry of unflagged) {
      entry.name = decoder.decode(entry.raw);
      entry.directory = entry.name.endsWith("/");
    }
  }
  const unsafe: string[] = [];
  const duplicates: string[] = [];
  const collisions: string[][] = [];
  const seen = new Map<string, string>();
  const files = new Set<string>();
  const folders = new Set<string>();
  const planned: PlannedEntry[] = [];
  let marker: PlannedEntry | null = null;
  let total = 0;
  for (const entry of entries) {
    if (entry.name === markerName) {
      marker = {...entry, target: null, dataStart: 0};
      continue;
    }
    if (entry.method !== 0 && entry.method !== 8) throw failure("unsupported", `The zip entry ${entry.name} uses a compression this Studio does not read`, {name: entry.name});
    if (entry.method === 0 && entry.compressed !== entry.size) throw failure("damaged", `The zip entry ${entry.name} is damaged`, {name: entry.name});
    if (entry.method === 8 && entry.size > 1024 * 1024 && entry.size / Math.max(1, entry.compressed) > maxRatio) {
      throw failure("suspicious", `The zip entry ${entry.name} claims to unpack to far more than it can`, {name: entry.name});
    }
    const target = safeEntryPath("/", entry.name) === null ? null : entry.name;
    if (target === null) {
      unsafe.push(entry.name);
      continue;
    }
    const key = collisionKey(entry.name);
    const previous = seen.get(key);
    if (previous !== undefined) {
      if (previous === entry.name) duplicates.push(entry.name);
      else collisions.push([previous, entry.name]);
      continue;
    }
    seen.set(key, entry.name);
    const parts = key.split("/");
    for (let index = 1; index < parts.length; index += 1) folders.add(parts.slice(0, index).join("/"));
    if (entry.directory) folders.add(key);
    else files.add(key);
    total += entry.directory ? 0 : entry.size;
    planned.push({...entry, target: entry.name, dataStart: 0});
  }
  // A file and a folder of the same name ("a" and "a/b").
  for (const file of files) if (folders.has(file)) collisions.push([seen.get(file)!, `${seen.get(file)!}/…`]);
  if (unsafe.length > 0) throw failure("unsafe-names", `The backup holds names that cannot be made on every system: ${unsafe.slice(0, 5).join(", ")}`, {names: unsafe.slice(0, 50), count: unsafe.length});
  if (duplicates.length > 0) throw failure("duplicate-names", `The backup holds the same name more than once: ${duplicates.slice(0, 5).join(", ")}`, {names: duplicates.slice(0, 50), count: duplicates.length});
  if (collisions.length > 0) {
    throw failure("names-collide", `The backup holds names that differ only by case or form: ${collisions.slice(0, 3).map((pair) => pair.join(" / ")).join(", ")}`,
      {pairs: collisions.slice(0, 50), count: collisions.length});
  }
  // Every entry's data inside the file, before the directory, and no two sharing bytes.
  const handle = await open(zip, "r");
  try {
    const header = Buffer.alloc(30);
    const spans: {start: number; end: number; name: string}[] = [];
    for (const entry of marker ? [...planned, marker] : planned) {
      if (entry.directory && entry.compressed === 0) continue;
      if (entry.offset + 30 > directoryOffset) throw failure("damaged", `The zip entry ${entry.name} is damaged`, {name: entry.name});
      await handle.read(header, 0, 30, entry.offset);
      if (header.readUInt32LE(0) !== 0x04034b50) throw failure("damaged", `The zip entry ${entry.name} is damaged`, {name: entry.name});
      entry.dataStart = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      const end = entry.dataStart + entry.compressed;
      if (end > directoryOffset || end > fileSize) throw failure("damaged", `The zip entry ${entry.name} is damaged`, {name: entry.name});
      spans.push({start: entry.offset, end, name: entry.name});
    }
    spans.sort((a, b) => a.start - b.start);
    for (let index = 1; index < spans.length; index += 1) {
      if (spans[index]!.start < spans[index - 1]!.end) {
        throw failure("overlapping", `The zip entries ${spans[index - 1]!.name} and ${spans[index]!.name} share their data`, {names: [spans[index - 1]!.name, spans[index]!.name]});
      }
    }
  } finally {
    await handle.close();
  }
  // Room on the disk: everything it unpacks to, and some to spare.
  const needed = total + Math.max(64 * 1024 * 1024, Math.ceil(total * 0.05));
  const free = options.freeBytes ?? await freeSpace(options.destinationParent);
  if (free !== null && needed > free) throw failure("no-room", `The backup needs ${needed} bytes; ${free} are free`, {needed, free, total});
  return {entries: planned, total, marker};
}

async function freeSpace(directory: string): Promise<number | null> {
  let current = path.resolve(directory);
  for (;;) {
    try {
      const info = await statfs(current);
      return Number(info.bavail) * Number(info.bsize);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

/** Counts, checks the CRC and stops an entry the moment it gives more than it declared. */
class Limit extends Transform {
  crc = 0;
  count = 0;
  private readonly entry: ZipEntry;
  private readonly signal?: AbortSignal;
  constructor(entry: ZipEntry, signal?: AbortSignal) {
    super();
    this.entry = entry;
    this.signal = signal;
  }
  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
    if (this.signal?.aborted) return done(cancelled());
    this.count += chunk.length;
    if (this.count > this.entry.size) return done(failure("suspicious", `The zip entry ${this.entry.name} unpacks to more than it declares`, {name: this.entry.name}));
    this.crc = crc32(chunk, this.crc);
    done(null, chunk);
  }
  override _flush(done: TransformCallback) {
    if (this.count !== this.entry.size || (this.crc >>> 0) !== this.entry.crc) {
      return done(failure("damaged", `The zip entry ${this.entry.name} is damaged (its size or checksum does not match)`, {name: this.entry.name}));
    }
    done();
  }
}

async function extractTo(zip: string, entry: PlannedEntry, output: NodeJS.WritableStream, signal?: AbortSignal): Promise<void> {
  const input = entry.compressed === 0 ? (async function* () {})() : createReadStream(zip, {start: entry.dataStart, end: entry.dataStart + entry.compressed - 1, highWaterMark: 1 << 20});
  const limit = new Limit(entry, signal);
  if (entry.method === 8 && entry.compressed > 0) await pipeline(input, createInflateRaw(), limit, output, {signal});
  else await pipeline(input, limit, output, {signal});
}

async function readMarker(zip: string, entry: PlannedEntry): Promise<{id?: unknown; project?: unknown; kind?: unknown} | null> {
  if (entry.size > 64 * 1024) return null;
  const chunks: Buffer[] = [];
  const sink = new Writable({write(chunk: Buffer, _encoding, done) {
    chunks.push(chunk);
    done();
  }});
  try {
    await extractTo(zip, entry, sink);
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as {id?: unknown; project?: unknown};
  } catch {
    return null;
  }
}

export interface RestoreResult {
  /** The new project folder (absolute, "/" separated). */
  root: string;
  files: number;
  /**
   * The project may be trusted as it was: this Studio wrote this exact zip
   * (its hash matches a record) from a project that was trusted then. Null
   * for anything else.
   */
  trust: {engine: ProjectEngineChoice} | null;
  /** The record says some files could not be read when it was made. */
  incomplete: boolean;
  /** The project's name from the marker, when the backup has one. */
  project: string | null;
}

/**
 * Unpacks a backup into a new folder `name` under `parent` (" 2", " 3"…
 * when the name is taken): never over an existing folder. The whole zip is
 * checked first (planRestore); on any failure or Cancel the half-made folder
 * is removed (it was made here and holds only what this restore wrote) and
 * the error says so (`data.removed`).
 */
export async function restoreBackup(options: {zip: string; parent: string; name: string; encoding?: NameEncoding; signal?: AbortSignal}): Promise<RestoreResult> {
  const zip = path.resolve(options.zip);
  const parent = path.resolve(options.parent);
  const hash = await sha256Of(zip, options.signal).catch((error) => {
    throw (error as Error)?.name === "AbortError" ? cancelled() : failure("not-a-backup", `${zip} cannot be read`);
  });
  const plan = await planRestore(zip, {destinationParent: parent, encoding: options.encoding});
  checkSignal(options.signal);
  const base = safeName(options.name) || "project";
  let destination = path.join(parent, base);
  for (let n = 2; await exists(destination); n += 1) destination = path.join(parent, `${base} ${n}`);
  const where = destination.split(path.sep).join("/");
  try {
    await mkdir(parent, {recursive: true});
    await mkdir(destination);
  } catch (error) {
    throw writeFailure(error, where);
  }
  let files = 0;
  try {
    for (const entry of plan.entries) {
      checkSignal(options.signal);
      const target = safeEntryPath(destination, entry.target!);
      if (!target) throw failure("unsafe-names", `The backup holds a path outside its folder: ${entry.name}`, {names: [entry.name], count: 1});
      if (entry.directory) {
        await mkdir(target, {recursive: true});
        continue;
      }
      await mkdir(path.dirname(target), {recursive: true});
      await extractTo(zip, entry, createWriteStream(target, {flags: "wx"}), options.signal);
      files += 1;
    }
  } catch (error) {
    const removed = await rm(destination, {recursive: true, force: true, maxRetries: 3}).then(() => true, () => false);
    const reason = (error as {code?: string})?.code;
    const known = ["cancelled", "suspicious", "damaged", "unsafe-names"].includes(String(reason));
    const wrapped = known ? error as Error & {data?: Record<string, unknown>} : writeFailure(error, where) as Error & {data?: Record<string, unknown>};
    wrapped.data = {...(wrapped.data ?? {}), removed, folder: where};
    throw wrapped;
  }
  const marker = plan.marker ? await readMarker(zip, plan.marker) : null;
  const record = (await backupRecords()).find((item) => item.sha256 === hash);
  const trust = record && record.kind === "full" && record.trusted ? {engine: record.engine === "project" ? "project" as const : "bundled" as const} : null;
  return {root: where, files, trust, incomplete: record?.incomplete ?? false, project: typeof marker?.project === "string" ? marker.project : null};
}
