// What a `prismatix create` run is doing, as an event the page can follow
// (`proc.phase`): New project shows the step that really runs, not a guess.
// create copies the starter into a hidden folder beside the target (a few
// seconds), then installs the engine packages with npm or pnpm (the long
// part: half a minute or more on a hard disk). Run without a terminal it
// prints one line on stderr when that install starts,
// "Preparing the project's pinned PrismatiX tools with npm…" (the engine's
// starter.ts installDependencies); that line is the event. The engine prints
// no structured progress for create yet.

export type CreatePhase = "template" | "install";

const installStarts = /Preparing the project's pinned PrismatiX tools with \S+/u;

/**
 * Follows one create run's stderr: `push` each chunk as it comes; it answers
 * the phase the run has just entered, once, or null. A line split across
 * chunks still counts.
 */
export function createPhaseWatcher(): {push(chunk: string): CreatePhase | null} {
  let tail = "";
  let installing = false;
  return {
    push(chunk) {
      if (installing) return null;
      const text = tail + chunk;
      tail = text.slice(-120);
      if (!installStarts.test(text)) return null;
      installing = true;
      return "install";
    },
  };
}
