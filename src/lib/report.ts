import {shell} from "@/lib/host/bridge";
import {isTauri} from "@/lib/host/native";

// "Report a problem": one text with what helps find a problem (versions,
// system, language, the end of the Studio's log, the page's own recent
// errors) that the author reads in full before it leaves the computer, and
// copies or saves themselves. Nothing is uploaded. Paths carry the user's
// name, so the home folder can be replaced with "~".
//
// The page's errors (console.error, crashes caught by an error boundary,
// unhandled rejections) also go to studio.log, so a log sent later has them.

export interface ReportInput {
  versions: string;
  /** e.g. "windows 10.0.26100 (x64)". */
  system: string;
  /** The Studio's language and the system's. */
  locale: string;
  /** The end of studio.log; null when it cannot be read (a browser session). */
  log: string | null;
  /** The page's recent errors, oldest first. */
  errors: readonly string[];
  /** The open project's folder, if any. */
  project: string | null;
  at: Date;
}

/** Lines of `log` the bridge wrote ("[bridge] …" and "bridge: …"). */
export function bridgeLines(log: string): string[] {
  return log.split("\n").filter((line) => /^\S+ \S+ (?:\[bridge\]|bridge:)/u.test(line));
}

export function buildReport(input: ReportInput, options: {logLines?: number; bridgeLines?: number} = {}): string {
  const log = input.log?.replace(/\r\n/gu, "\n").trimEnd() ?? null;
  const logLines = log ? log.split("\n").slice(-(options.logLines ?? 200)) : [];
  const bridge = log ? bridgeLines(log).slice(-(options.bridgeLines ?? 80)) : [];
  return [
    "PrismatiX Studio problem report",
    `Made ${input.at.toISOString()}`,
    "",
    "== Versions ==",
    input.versions,
    "",
    "== System ==",
    input.system,
    `Language: ${input.locale}`,
    `Project: ${input.project ?? "none open"}`,
    "",
    `== Recent errors in the window (${input.errors.length}) ==`,
    ...(input.errors.length ? input.errors : ["none"]),
    "",
    `== Bridge (last ${bridge.length} lines) ==`,
    ...(log === null ? ["not available"] : bridge.length ? bridge : ["none"]),
    "",
    `== studio.log (last ${logLines.length} lines) ==`,
    ...(log === null ? ["not available"] : logLines),
    "",
  ].join("\n");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/**
 * `text` with the home folder replaced by "~", however it is written: with
 * forward slashes, back slashes, the doubled back slashes of JSON, encoded
 * in a URL (%3A, %2F, %5C), or as a Windows short name (C:\Users\ANNSMI~1).
 * Case is ignored on Windows paths (C:\Users\Ann and c:/users/ann are the
 * same). Bridge tokens in URLs and headers are hidden as well.
 */
export function redactHome(text: string, home: string | null | undefined): string {
  const scrubbed = hideSecrets(text);
  const clean = home?.replace(/[\\/]+$/u, "");
  if (!clean || clean.length < 3) return scrubbed;
  const parts = clean.split(/[\\/]+/u).filter(Boolean);
  const drive = /^[A-Za-z]:$/u.test(parts[0] ?? "");
  const separator = "(?:\\\\\\\\|[\\\\/]|%2F|%5C)+";
  const part = (value: string, index: number) => {
    // The drive's colon may be encoded too.
    if (index === 0 && drive) return `${escapeRegExp(value[0]!)}(?::|%3A)`;
    const encoded = encodeURIComponent(value);
    return encoded === value ? escapeRegExp(value) : `(?:${escapeRegExp(value)}|${escapeRegExp(encoded)})`;
  };
  const leading = clean.startsWith("/") ? separator : "";
  const parent = parts.slice(0, -1).map(part);
  const name = parts.at(-1)!;
  // The 8.3 short name Windows may hand out: the first six letters of the name, "~" and a number.
  const shortName = drive ? `|${escapeRegExp(name.replace(/[^A-Za-z0-9]/gu, "").slice(0, 6))}~\\d+` : "";
  const full = leading + [...parent, `(?:${part(name, parts.length - 1)}${shortName})`].join(separator);
  return scrubbed.replace(new RegExp(`${full}(?=$|[\\\\/"'\\s:;,)\\]&%])`, drive ? "giu" : "gu"), "~");
}

/** Bridge tokens (a URL's `token=`, the x-bridge-token header) replaced by "[hidden]". */
export function hideSecrets(text: string): string {
  return text
    .replace(/([?&](?:token|access_token)=)[^&\s"'<>)\]]+/giu, "$1[hidden]")
    .replace(/(x-bridge-token["']?\s*[:=]\s*["']?)[^"'\s,}]+/giu, "$1[hidden]");
}

// The page's errors ----------------------------------------------------------------

const recentErrors: string[] = [];
const maxErrors = 50;

/** The page's errors since it loaded (the last fifty). */
export function pageErrors(): readonly string[] {
  return recentErrors;
}

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}${value.stack ? `\n${value.stack.split("\n").slice(1, 6).join("\n")}` : ""}`;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

let sent = 0;
let windowStart = 0;

async function toLog(line: string) {
  if (!isTauri()) return;
  // At most sixty lines a minute: a loop of errors must not flood the log.
  const now = Date.now();
  if (now - windowStart > 60_000) {
    windowStart = now;
    sent = 0;
  }
  if ((sent += 1) > 60) return;
  const {invoke} = await import("@tauri-apps/api/core");
  await invoke("log_line", {message: line}).catch(() => undefined);
}

/** Notes an error of the page: kept for a report and written to studio.log. */
export function noteError(...values: unknown[]) {
  // A file URL carries the bridge's token: it never reaches the log or a report.
  const line = hideSecrets(values.map(describe).join(" "));
  recentErrors.push(`${new Date().toISOString()} ${line}`);
  if (recentErrors.length > maxErrors) recentErrors.shift();
  void toLog(line);
}

let installed = false;

/** Sends console.error, uncaught errors and unhandled rejections to studio.log (once per page). */
export function forwardErrorsToLog() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const original = console.error.bind(console);
  console.error = (...values: unknown[]) => {
    original(...values);
    noteError(...values);
  };
  window.addEventListener("error", (event) => noteError("uncaught", event.error ?? event.message));
  window.addEventListener("unhandledrejection", (event) => noteError("unhandled rejection", event.reason));
}

// The log file ---------------------------------------------------------------------

/** Where the logs are and the end of studio.log; null outside the desktop app. */
export async function logTail(maxBytes = 96 * 1024): Promise<{folder: string | null; tail: string} | null> {
  if (!isTauri()) return null;
  const {invoke} = await import("@tauri-apps/api/core");
  return invoke<{folder: string | null; tail: string}>("log_info", {maxBytes}).catch(() => null);
}

/** Opens the folder studio.log is in; false when it is not known. */
export async function openLogsFolder(): Promise<boolean> {
  const info = await logTail(0);
  if (!info?.folder) return false;
  await shell.open(info.folder);
  return true;
}
