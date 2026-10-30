// What Play does next, without the store or the bridge (src/lib/play.ts uses
// it; tests/play/flow.test.ts checks it). The real game stays open between
// Plays: `prismatix run --dev --keep-open` starts it, closing its window
// only hides it, and the next Play reloads it in place with what changed
// (`prismatix run --dev --reuse-only`, in the warm CLI worker), which skips
// starting a Player. When the change needs a new Player the reload says so
// (exit code 3) and Play starts one.

export type PlayMode = "game" | "live";

/**
 * idle: nothing played yet; starting: building or reloading; running: the
 * game or the Preview is on screen; ready: the game's window was closed but
 * the game is kept open for the next Play; exited: it ended.
 */
export type PlayStatus = "idle" | "starting" | "running" | "ready" | "exited";

/** Exit code of `run --reuse-only` when no open game can be reloaded. */
export const reuseUnavailable = 3;

export interface PlayRequest {
  mode: PlayMode;
  at?: string;
  route?: string;
}

/** The command line of a Play: the real game kept open, or the live Preview. */
export function playArgs(root: string, request: PlayRequest): string[] {
  if (request.mode === "live")
    return ["dev", root, ...(request.route ? ["--route", request.route] : request.at ? ["--at", request.at] : [])];
  return ["run", root, "--dev", "--keep-open", ...(request.at ? ["--at", request.at] : []), "--json"];
}

/** Reloads the open game at `at` (its title without one); never starts a Player. */
export function reloadArgs(root: string, at?: string): string[] {
  return ["run", root, "--dev", "--reuse-only", ...(at ? ["--at", at] : []), "--json"];
}

/**
 * Whether a Play can reload the game that is open: the real game, started
 * by this Studio and still there (on screen or kept open).
 */
export function canReload(current: {mode: PlayMode; status: PlayStatus; processId: string | null}, request: PlayRequest): boolean {
  return request.mode === "game" && current.mode === "game" && current.processId !== null &&
    (current.status === "running" || current.status === "ready");
}

/** What a reload's exit code means for Play. */
export function reloadOutcome(code: number | null): "reloaded" | "restart" | "failed" {
  if (code === 0) return "reloaded";
  // The open game cannot take the change (or is gone): start a new one.
  if (code === reuseUnavailable) return "restart";
  // The build failed: the open game stays as it was and the problem is shown.
  return "failed";
}

/**
 * The open game's window as the CLI reports it (a `run.player` record with
 * phase hidden or shown); null for every other line.
 */
export function windowChange(line: string): "hidden" | "shown" | null {
  if (!line.includes("\"run.player\"")) return null;
  try {
    const record = JSON.parse(line.slice(line.indexOf("{"))) as {event?: unknown; phase?: unknown};
    if (record.event !== "run.player") return null;
    return record.phase === "hidden" || record.phase === "shown" ? record.phase : null;
  } catch {
    return null;
  }
}

/**
 * Whether Play may be brought up to date in the background now. Not while a
 * game is being built or reloaded (the same artifact folder); an open game is
 * fine: the CLI leaves its package alone and the next Play reloads it.
 */
export function prepareAllowed(status: PlayStatus): boolean {
  return status !== "starting";
}
