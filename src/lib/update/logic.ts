// What the Studio's self-update decides, without Tauri or React: comparing
// versions, reading a release the shell found, when to check, when an update
// must wait, and the steps from "idle" to "applying". The store
// (lib/update/store.ts) feeds it what happens; tests/update covers it.

// --- Versions -----------------------------------------------------------------

interface Version {
  core: [number, number, number];
  pre: (string | number)[];
}

const versionPattern = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u;

function parseVersion(text: string): Version | null {
  const match = versionPattern.exec(text.trim());
  if (!match) return null;
  const pre = match[4] ? match[4].split(".").map((part) => (/^\d+$/u.test(part) ? Number(part) : part)) : [];
  return {core: [Number(match[1]), Number(match[2]), Number(match[3])], pre};
}

/** Whether `text` is a version number such as 0.2.0 or 1.0.0-beta.1 (a leading v is fine). */
export function isVersion(text: unknown): text is string {
  return typeof text === "string" && parseVersion(text) !== null;
}

/** Semantic-version order: negative when `a` comes first. A version that cannot be read sorts first. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return left ? 1 : right ? -1 : 0;
  for (let index = 0; index < 3; index += 1) {
    const difference = left.core[index]! - right.core[index]!;
    if (difference !== 0) return Math.sign(difference);
  }
  // A pre-release comes before its release.
  if (left.pre.length === 0 || right.pre.length === 0) return Math.sign(right.pre.length - left.pre.length);
  for (let index = 0; index < Math.max(left.pre.length, right.pre.length); index += 1) {
    const x = left.pre[index];
    const y = right.pre[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return Math.sign(x - y);
    if (typeof x === "number") return -1;
    if (typeof y === "number") return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** Whether `candidate` is a newer version than `current` (false when either cannot be read). */
export function isNewer(candidate: string, current: string): boolean {
  return isVersion(candidate) && isVersion(current) && compareVersions(candidate, current) > 0;
}

// --- Releases -----------------------------------------------------------------

/** What the Studio can do about updates: install them itself, say that one exists, or nothing. */
export type UpdateMode = "install" | "notify" | "off";

export interface UpdateSupport {
  current: string;
  mode: UpdateMode;
  /** Why the mode is not "install" (development, no-key, package, macos, unbundled, browser). */
  reason: string | null;
  /** Where the Studio is downloaded by hand. */
  downloadPage: string | null;
  /** The running version's full release notes. */
  notesPage: string | null;
}

export interface Release {
  version: string;
  /** Release notes as the manifest has them (may be empty). */
  notes: string;
  /** Seconds since 1970. */
  date: number | null;
  /** The release's full notes. */
  page: string | null;
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function seconds(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return Math.floor(parsed / 1000);
  }
  return null;
}

/**
 * A release from the shell's answer (`{version, notes, date, page}`) or from a
 * latest.json (`{version, notes, pub_date, page}`); null when it has no
 * readable version.
 */
export function parseRelease(value: unknown): Release | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!isVersion(record.version)) return null;
  return {
    version: record.version.trim().replace(/^v/u, ""),
    notes: typeof record.notes === "string" ? record.notes.trim() : "",
    date: seconds(record.date ?? record.pub_date),
    page: httpUrl(record.page),
  };
}

/** The shell's description of what this build can do; anything unreadable is "off". */
export function parseSupport(value: unknown): UpdateSupport {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const mode = record.mode === "install" || record.mode === "notify" ? record.mode : "off";
  return {
    current: typeof record.current === "string" ? record.current : "",
    mode,
    reason: typeof record.reason === "string" ? record.reason : mode === "off" ? "unknown" : null,
    downloadPage: httpUrl(record.downloadPage),
    notesPage: httpUrl(record.notesPage),
  };
}

/**
 * Release notes cut down for a small popover: Markdown headings and blank
 * lines skipped, bullets, emphasis and link targets dropped, at most `max` lines.
 */
export function shortNotes(notes: string, max = 5): {lines: string[]; more: boolean} {
  const lines = notes
    .split(/\r?\n/u)
    .filter((line) => !/^\s{0,3}#{1,6}\s/u.test(line))
    .map((line) => line
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+/u, "")
      .replace(/\*\*|__|`/gu, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
      .trim())
    .filter((line) => line.length > 0);
  return {lines: lines.slice(0, max), more: lines.length > max};
}

// --- When to check --------------------------------------------------------------

/** The first automatic check waits this long after the Studio starts. */
export const startupDelayMs = 2 * 60_000;
/** Automatic checks run at most this often. */
export const checkIntervalMs = 24 * 60 * 60_000;

/** When the next automatic check may run. */
export function nextCheckAt(startedAt: number, lastCheckedAt: number | null, now: number): number {
  const afterStart = startedAt + startupDelayMs;
  // A clock set back makes the last check look like the future: it does not hold checks off.
  if (lastCheckedAt === null || !Number.isFinite(lastCheckedAt) || lastCheckedAt > now) return afterStart;
  return Math.max(afterStart, lastCheckedAt + checkIntervalMs);
}

/** What the author is doing that an update must not interrupt. */
export interface Work {
  /** A game (or the live Preview) is starting or running. */
  playing: boolean;
  /** Build, pack, release or other Ship tasks running. */
  tasks: number;
  /** Open files whose save failed or that conflict with the disk. */
  unsaved: number;
}

export type Hold = "unsaved" | "play" | "task";

/** Why an update must wait now, or null when it may go ahead. */
export function holdFor(work: Work): Hold | null {
  if (work.unsaved > 0) return "unsaved";
  if (work.playing) return "play";
  if (work.tasks > 0) return "task";
  return null;
}

/** Whether an automatic check may run now. */
export function autoCheckDue(options: {now: number; startedAt: number; lastCheckedAt: number | null; enabled: boolean; mode: UpdateMode; phase: Phase; work: Work}): boolean {
  if (!options.enabled || options.mode === "off") return false;
  if (options.phase !== "idle" && options.phase !== "available") return false;
  if (holdFor(options.work) !== null) return false;
  return options.now >= nextCheckAt(options.startedAt, options.lastCheckedAt, options.now);
}

// --- Steps ----------------------------------------------------------------------

export type UpdateState =
  | {phase: "idle"}
  /** `release`: what was found before this check, kept if the check fails. */
  | {phase: "checking"; manual: boolean; release: Release | null}
  | {phase: "available"; release: Release}
  | {phase: "downloading"; release: Release; received: number; total: number | null}
  | {phase: "ready"; release: Release}
  | {phase: "applying"; release: Release};

export type Phase = UpdateState["phase"];

export type UpdateEvent =
  | {type: "check"; manual: boolean}
  | {type: "found"; release: Release}
  | {type: "none"}
  | {type: "checkFailed"}
  | {type: "download"}
  | {type: "progress"; received: number; total: number | null}
  | {type: "downloaded"}
  | {type: "downloadFailed"}
  | {type: "apply"}
  /** Applying stopped before anything was installed (saving failed, Play started, the install failed). */
  | {type: "held"};

export const initialUpdateState: UpdateState = {phase: "idle"};

/** The next state; an event that does not fit the current step changes nothing. */
export function reduceUpdate(state: UpdateState, event: UpdateEvent): UpdateState {
  switch (event.type) {
    case "check":
      if (state.phase === "idle") return {phase: "checking", manual: event.manual, release: null};
      if (state.phase === "available") return {phase: "checking", manual: event.manual, release: state.release};
      return state;
    case "found":
      return state.phase === "checking" ? {phase: "available", release: event.release} : state;
    case "none":
      return state.phase === "checking" ? {phase: "idle"} : state;
    case "checkFailed":
      if (state.phase !== "checking") return state;
      return state.release ? {phase: "available", release: state.release} : {phase: "idle"};
    case "download":
      return state.phase === "available" ? {phase: "downloading", release: state.release, received: 0, total: null} : state;
    case "progress":
      return state.phase === "downloading" ? {...state, received: event.received, total: event.total} : state;
    case "downloaded":
      return state.phase === "downloading" ? {phase: "ready", release: state.release} : state;
    case "downloadFailed":
      return state.phase === "downloading" ? {phase: "available", release: state.release} : state;
    case "apply":
      return state.phase === "ready" ? {phase: "applying", release: state.release} : state;
    case "held":
      return state.phase === "applying" ? {phase: "ready", release: state.release} : state;
  }
}

/** The release the indicator shows, in any step after one was found. */
export function shownRelease(state: UpdateState): Release | null {
  if (state.phase === "idle") return null;
  return state.release;
}

/** Download progress from 0 to 1, or null when the size is unknown. */
export function downloadFraction(state: UpdateState): number | null {
  if (state.phase !== "downloading" || !state.total) return null;
  return Math.min(1, Math.max(0, state.received / state.total));
}
