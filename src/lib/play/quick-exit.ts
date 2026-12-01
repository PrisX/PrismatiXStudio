// A game that closes right after it starts says so: an exit within a few
// seconds of the Player starting (or of the run starting, when the Player
// never said it started) that the author did not ask for is never a silent
// "stopped". No React: node tests run it.

export const quickExitMs = 3000;

export interface RunTimes {
  /** When the run was started (ms). */
  startedAt: number | null;
  /** When the Player reported it was running, if it did (ms). */
  playerAt: number | null;
  /** When the process exited (ms). */
  exitedAt: number;
  /** The author stopped it. */
  stopped: boolean;
  /** The exit code (null: ended by a signal). */
  code: number | null;
}

/** Whether to tell the author the game closed right after starting. */
export function isQuickExit(run: RunTimes): boolean {
  if (run.stopped) return false;
  const from = run.playerAt ?? run.startedAt;
  if (from === null) return false;
  return run.exitedAt - from <= quickExitMs;
}

/** The time the Player reported starting, from the run's log (the CLI's run.player / PXCLI1313 lines). */
export function playerStartedAt(log: readonly {at: number; text: string}[], since: number): number | null {
  const line = log.find((entry) => entry.at >= since && /run\.player|PXCLI1313/u.test(entry.text));
  return line ? line.at : null;
}
