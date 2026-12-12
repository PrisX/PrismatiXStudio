// The starter content's file access through the bridge (lib/library/
// starter-content.ts, templates.ts), for New project. It runs right after
// `prismatix create` has installed the engine packages, when a slow machine
// is at its busiest: every call is one that is safe to repeat (a read, a
// whole-file write, `ids --sync --write`), so one that does not reach the
// bridge, or a sync cut off by its time limit, is tried again a moment later
// (lib/host/retry.ts) before New project reports the step as failed.

import {cli, fs} from "@/lib/host/bridge";
import {timeoutError, withRetry, type RetryOptions} from "@/lib/host/retry";
import type {LibraryFiles} from "./library-files.ts";
import type {StarterIo} from "./starter-content.ts";

/** How long `ids --sync --write` may take on a slow disk before it counts as cut off. */
export const syncIdsTimeoutMs = 300_000;

export function bridgeStarterIo(library: LibraryFiles, retry: RetryOptions = {}): StarterIo {
  const again = <T>(work: () => Promise<T>) => withRetry(work, retry);
  return {
    read: (path) => again(async () => {
      const found = await fs.stat(path);
      return found.exists ? fs.read(path) : null;
    }),
    write: (path, text) => again(async () => void await fs.write(path, text)),
    writeBytes: (path, bytes) => again(async () => void await fs.writeBytes(path, new Blob([bytes as Uint8Array<ArrayBuffer>]))),
    library,
    syncIds: (root) => again(async () => {
      const synced = await cli.exec(["ids", root, "--sync", "--write", "--json"], {projectRoot: root, timeoutMs: syncIdsTimeoutMs});
      // No exit code: the command ran into its time limit (the bridge stopped it).
      if (synced.code === null) throw timeoutError(`prismatix ids --sync --write did not finish in ${syncIdsTimeoutMs / 1000} s`);
      if (synced.code !== 0) throw new Error(synced.stderr.trim().split("\n").pop() || "prismatix ids --sync --write failed");
    }),
    uuid: () => crypto.randomUUID(),
  };
}
