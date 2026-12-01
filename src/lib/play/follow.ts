import {parseStoryText} from "../story/parse.ts";

// Play follows the author's edits: while the real game is on screen, each
// completed save reloads it in place (src/lib/play.ts does the reload; this
// file decides when, and where the game opens). Saves close together are
// one reload; a reload never overlaps another, and a save during one is
// reloaded right after it. A build that fails leaves the open game as it
// was: the CLI reloads nothing then, and the state says "failed" until the
// next save builds.

/**
 * off: following is turned off; idle: nothing saved since the game opened;
 * waiting: a save is waiting out the pause; reloading: the game is being
 * rebuilt and reloaded; current: it shows the last save; failed: the last
 * save did not build, the game shows what it showed before.
 */
export type FollowState = "off" | "idle" | "waiting" | "reloading" | "current" | "failed";

/** What a follow reload came to: "skipped" when the game could not follow after all (it closed meanwhile). */
export type FollowOutcome = "reloaded" | "failed" | "skipped";

export interface FollowHost {
  /** Whether the open game can follow now: the real game, started here, on screen. */
  canFollow(): boolean;
  /** True while saves are still being written or another build runs: wait another pause. */
  busy(): boolean;
  /** Reloads the game with what was saved. */
  reload(): Promise<FollowOutcome>;
  onState(state: FollowState): void;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
}

export const followPauseMs = 800;

export class EditFollower {
  private host: FollowHost;
  private pauseMs: number;
  private timer: unknown = null;
  private running = false;
  /** A save completed while a reload ran: reload once more after it. */
  private again = false;
  private on: boolean;
  state: FollowState;

  constructor(host: FollowHost, options: {enabled?: boolean; pauseMs?: number} = {}) {
    this.host = host;
    this.pauseMs = options.pauseMs ?? followPauseMs;
    this.on = options.enabled ?? true;
    this.state = this.on ? "idle" : "off";
  }

  get enabled(): boolean {
    return this.on;
  }

  private set(state: FollowState) {
    if (this.state === state) return;
    this.state = state;
    this.host.onState(state);
  }

  private arm() {
    if (this.timer !== null) this.host.clearTimer(this.timer);
    this.timer = this.host.setTimer(() => {
      this.timer = null;
      void this.fire();
    }, this.pauseMs);
  }

  /**
   * A save completed (or a file changed on disk). False when the game does
   * not follow it (following is off, or no game can follow now).
   */
  saved(): boolean {
    if (!this.on) return false;
    if (this.running) {
      this.again = true;
      return true;
    }
    if (!this.host.canFollow()) return false;
    this.set("waiting");
    this.arm();
    return true;
  }

  private async fire() {
    if (!this.on) return;
    if (!this.host.canFollow()) {
      this.set("idle");
      return;
    }
    if (this.host.busy()) {
      this.arm();
      return;
    }
    this.running = true;
    this.again = false;
    this.set("reloading");
    let outcome: FollowOutcome;
    try {
      outcome = await this.host.reload();
    } catch {
      outcome = "failed";
    }
    this.running = false;
    if (!this.on) return;
    if (this.again && this.host.canFollow()) {
      this.again = false;
      this.set("waiting");
      this.arm();
      return;
    }
    this.set(outcome === "reloaded" ? "current" : outcome === "failed" ? "failed" : "idle");
  }

  /** Turns following on or off; off drops a reload that was waiting (one already running finishes). */
  setEnabled(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    if (!on) {
      this.cancel();
      this.set("off");
    } else this.set("idle");
  }

  /**
   * The game was started, reloaded or stopped by hand: a waiting reload is
   * dropped (Play itself saved and built everything), and the state starts over.
   */
  reset() {
    this.cancel();
    if (this.on) this.set("idle");
  }

  private cancel() {
    if (this.timer !== null) this.host.clearTimer(this.timer);
    this.timer = null;
    this.again = false;
  }
}

/**
 * Whether an edit of a Story changed only displayed text: the same blocks,
 * line for line, with only dialogue and narration text (and comments)
 * different. Anything else (a line added or removed, a command, a label, a
 * choice, a speaker changed) moves what the lines mean.
 */
export function textOnlyEdit(before: string, after: string): boolean {
  if (before === after) return true;
  let a: ReturnType<typeof parseStoryText>;
  let b: ReturnType<typeof parseStoryText>;
  try {
    a = parseStoryText(before);
    b = parseStoryText(after);
  } catch {
    return false;
  }
  if (a.blocks.length !== b.blocks.length) return false;
  return a.blocks.every((left, at) => {
    const right = b.blocks[at]!;
    if (left.kind !== right.kind || left.lines.length !== right.lines.length) return false;
    switch (left.kind) {
      case "blank":
      case "comment":
      case "narration":
        return true;
      case "dialogue":
        return right.kind === "dialogue" && left.speaker === right.speaker && JSON.stringify(left.options) === JSON.stringify(right.options);
      case "speaker":
        return right.kind === "speaker" && left.speaker === right.speaker && left.texts.length === right.texts.length;
      default:
        return left.lines.join("\n") === right.lines.join("\n");
    }
  });
}

/**
 * Where a follow reload opens the game. `at` is where Play last opened it
 * (`scene:line`, `scene:label`, a scene, or null for the title). After a
 * text-only edit of its scene, the same line; after a structural one, line
 * numbers may point elsewhere, so the scene starts over. A label survives
 * either.
 */
export function followTarget(at: string | null, sceneTextOnly: boolean): string | undefined {
  if (!at) return undefined;
  const colon = at.lastIndexOf(":");
  if (colon < 0) return at;
  const place = at.slice(colon + 1);
  if (!/^\d+$/u.test(place) || sceneTextOnly) return at;
  return at.slice(0, colon);
}
