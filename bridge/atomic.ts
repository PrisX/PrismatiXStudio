// Atomic file writes: the bytes go to a temporary file beside the target,
// which is renamed over it once complete, so a reader (the game, git, an
// editor) never sees half a file.
//
// The temporary file is a hidden `.<name>.<random>.pxtmp` in the target's own
// folder (the same volume, so the rename is atomic). The watcher and the UI
// recognise the suffix and ignore it. On Windows the rename fails with
// EPERM/EBUSY/EACCES for a moment while antivirus, OneDrive, an indexer or an
// editor holds the target open; it is retried a few times with backoff.

import {randomBytes} from "node:crypto";
import {mkdir, rename, rm, writeFile} from "node:fs/promises";
import path from "node:path";

export const temporarySuffix = ".pxtmp";

/** A fresh temporary path beside `file`; never the same twice. */
export function temporaryPathFor(file: string): string {
  return path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(6).toString("hex")}${temporarySuffix}`);
}

/**
 * True for a temporary file of an atomic write, ours (`.pxtmp`) or the older
 * `<file>.<pid>.<stamp>.tmp` spelling, so a change to one is never mistaken
 * for a project change.
 */
export function isTemporaryPath(value: string): boolean {
  const name = value.replaceAll("\\", "/").split("/").pop() ?? "";
  return name.endsWith(temporarySuffix) || /\.\d+\.[0-9a-z]+\.tmp$/u.test(name);
}

/** Errors a rename on Windows gives while another program has the file open. */
const transientCodes = new Set(["EPERM", "EBUSY", "EACCES", "EAGAIN", "UNKNOWN"]);

export function isTransientRenameError(error: unknown): boolean {
  return transientCodes.has((error as NodeJS.ErrnoException | null)?.code ?? "");
}

/** Waits before each retry; about 2.5 s in all before giving up. */
export const renameRetryDelays = [20, 50, 100, 200, 400, 700, 1000];

export interface RenameOptions {
  delays?: readonly number[];
  rename?: (from: string, to: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** rename(), retried while the failure looks like another program holding the file. */
export async function renameWithRetry(from: string, to: string, options: RenameOptions = {}): Promise<void> {
  const delays = options.delays ?? renameRetryDelays;
  const move = options.rename ?? rename;
  const sleep = options.sleep ?? wait;
  for (let attempt = 0; ; attempt += 1) {
    try {
      await move(from, to);
      return;
    } catch (error) {
      if (attempt >= delays.length || !isTransientRenameError(error)) throw error;
      await sleep(delays[attempt]!);
    }
  }
}

export async function writeAtomic(file: string, data: string | Buffer, options: RenameOptions = {}): Promise<void> {
  await mkdir(path.dirname(file), {recursive: true});
  const temporary = temporaryPathFor(file);
  try {
    await writeFile(temporary, data, {flag: "wx"});
    await renameWithRetry(temporary, file, options);
  } catch (error) {
    await rm(temporary, {force: true}).catch(() => undefined);
    throw error;
  }
}
