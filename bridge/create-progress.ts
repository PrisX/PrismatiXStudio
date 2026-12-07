// What a `prismatix create` run is doing, as an event the page can follow
// (`proc.phase`): New project shows the step that really runs, not a guess.
// create copies the starter into a hidden folder beside the target (a few
// seconds), then installs the engine packages with npm or pnpm (the long
// part: half a minute or more on a hard disk).
//
// The Studio runs create with --json. An engine from 0.1.0 on writes progress
// records on stderr (code PXCLI1505, docs/cli.md "Progress records"):
// `create-template` once the starter is copied, then `create-install` with
// done false when the install starts and done true when it has finished.
// Those records are the events. An older engine (0.1.0-rc.2, which the
// installed Studio carried) writes none; there the install starts with its
// one readable line, "Preparing the project's pinned PrismatiX tools with
// npm…" (the engine's starter.ts installDependencies), which is still read
// as long as no record has come. stderr also carries npm's and pnpm's own
// output: anything that is not a JSON record is skipped.

export type CreatePhase = "template" | "install";

const installStarts = /Preparing the project's pinned PrismatiX tools with \S+/u;
const createProgress = "PXCLI1505";

/** The phase a create progress record says the run has entered, or null for any other line. */
export function createRecordPhase(line: string): CreatePhase | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{") || !trimmed.includes(createProgress)) return null;
  let record: unknown;
  try {
    record = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!record || typeof record !== "object") return null;
  const {code, phase, done} = record as {code?: unknown; phase?: unknown; done?: unknown};
  if (code !== createProgress) return null;
  if (phase === "create-install" && done !== true) return "install";
  if (phase === "create-template") return "template";
  return null;
}

/**
 * Follows one create run's stderr: `push` each chunk as it comes; it answers
 * the phase the run has just entered, once, or null. A line split across
 * chunks still counts.
 */
export function createPhaseWatcher(): {push(chunk: string): CreatePhase | null} {
  let pending = "";
  let tail = "";
  let installing = false;
  /** The engine writes records: its readable line is not needed. */
  let structured = false;
  return {
    push(chunk) {
      if (installing) return null;
      pending += chunk;
      const lines = pending.split(/\r?\n/u);
      pending = lines.pop() ?? "";
      // A line far longer than any record (a package manager's progress bar) is not kept whole.
      if (pending.length > 64 * 1024) pending = "";
      for (const line of lines) {
        const phase = createRecordPhase(line);
        if (phase === null) continue;
        structured = true;
        if (phase === "install") {
          installing = true;
          return "install";
        }
      }
      if (structured) return null;
      const text = tail + chunk;
      tail = text.slice(-120);
      if (!installStarts.test(text)) return null;
      installing = true;
      return "install";
    },
  };
}
