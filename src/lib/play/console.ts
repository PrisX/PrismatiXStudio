// Turns the Preview's terminal output into readable console entries: CLI
// diagnostics (`error PXSTORY1199 (Story/main.pxstory:20:1): ...`), Preview
// host log lines (`[time] [PrismatiXPreviewHost] [info] ...`), CLI progress,
// and NDJSON records when a command runs with --json.

export type ConsoleLevel = "error" | "warning" | "info" | "debug" | "studio";
export type ConsoleSource = "cli" | "host" | "studio" | "text";

export interface ConsoleEntry {
  id: number;
  at: number;
  stream: "stdout" | "stderr" | "studio";
  /** The raw line. */
  text: string;
  level: ConsoleLevel;
  source: ConsoleSource;
  message: string;
  code?: string;
  /** Project-relative path, as the CLI prints it. */
  file?: string;
  line?: number;
  column?: number;
  /** What to do: a record's hint, or the indented hint lines that followed a diagnostic. */
  detail?: string;
  /** A record's details: shown one click away (every record has a hint since engine bfd31802). */
  details?: string;
}

let counter = 0;

const diagnosticLine = /^(error|warning|information|info) (PX[A-Z]*\d+)(?: \((.+?)\))?: (.*)$/u;
const hostLine = /^\[\d{4}-\d{2}-\d{2} [\d:.]+\] \[([^\]]+)\] \[(\w+)\] (.*)$/u;

function splitLocation(location: string | undefined): {file?: string; line?: number; column?: number} {
  if (!location || location === ".") return {};
  const match = /^(.*?):(\d+)(?::(\d+))?$/u.exec(location);
  if (!match) return {file: location};
  return {file: match[1], line: Number(match[2]), column: match[3] ? Number(match[3]) : undefined};
}

function levelOf(value: string | undefined): ConsoleLevel {
  const lowered = (value ?? "").toLowerCase();
  if (lowered === "error" || lowered === "critical" || lowered === "fatal" || lowered === "err") return "error";
  if (lowered === "warning" || lowered === "warn") return "warning";
  if (lowered === "debug" || lowered === "trace") return "debug";
  return "info";
}

export function parseConsoleLine(text: string, stream: ConsoleEntry["stream"], at = Date.now()): ConsoleEntry {
  const base = {id: ++counter, at, stream, text};
  if (stream === "studio") return {...base, level: "studio", source: "studio", message: text};
  const trimmed = text.trim();

  const diagnostic = diagnosticLine.exec(trimmed);
  if (diagnostic) {
    return {
      ...base, level: levelOf(diagnostic[1]), source: "cli", code: diagnostic[2], message: diagnostic[4]!,
      ...splitLocation(diagnostic[3]),
    };
  }

  const host = hostLine.exec(trimmed);
  if (host) return {...base, level: levelOf(host[2]), source: "host", message: host[3]!};

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const record = JSON.parse(trimmed) as Record<string, unknown>;
      const span = record.span as {path?: string; start?: {line?: number; column?: number}} | undefined;
      const level = typeof record.severity === "string" ? levelOf(record.severity)
        : typeof record.level === "string" ? levelOf(record.level) : "debug";
      return {
        ...base,
        level: record.event === "progress" && level === "info" ? "debug" : level,
        // Extension output the CLI forwards while the game runs is the game's own.
        source: record.protocol || record.event === "run.extension" ? "host" : "cli",
        code: typeof record.code === "string" ? record.code : undefined,
        message: typeof record.message === "string" ? record.message : typeof record.type === "string" ? record.type : trimmed,
        file: span?.path ?? (typeof record.path === "string" ? record.path : undefined),
        line: span?.start?.line,
        column: span?.start?.column,
        detail: typeof record.hint === "string" && record.hint.trim() !== "" ? record.hint : undefined,
        details: typeof record.details === "string" && record.details.trim() !== "" ? record.details : undefined,
      };
    } catch {
      // Not a record after all; show the text.
    }
  }

  const loose = /\b(PX[A-Z]*\d{3,})\b/u.exec(trimmed);
  const lowered = trimmed.toLowerCase();
  const level: ConsoleLevel = /^(error|fatal)\b|\berror:/u.test(lowered) ? "error"
    : /^warn(ing)?\b/u.test(lowered) ? "warning"
    : stream === "stderr" && loose ? "warning" : "info";
  return {...base, level, source: "text", message: trimmed, code: loose?.[1]};
}

/**
 * Splits streamed chunks into whole lines per stream, so a line that arrives
 * in two chunks is parsed once.
 */
export class LineSplitter {
  private partial = new Map<string, string>();

  push(stream: string, chunk: string): string[] {
    const text = (this.partial.get(stream) ?? "") + chunk;
    const lines = text.split(/\r?\n/u);
    this.partial.set(stream, lines.pop() ?? "");
    return lines;
  }

  flush(stream: string): string[] {
    const rest = this.partial.get(stream) ?? "";
    this.partial.delete(stream);
    return rest ? [rest] : [];
  }
}

/** Appends lines, folding a diagnostic's indented hint lines into it. */
export function appendEntries(log: ConsoleEntry[], lines: string[], stream: ConsoleEntry["stream"], max: number): ConsoleEntry[] {
  if (lines.length === 0) return log;
  const next = log.slice();
  for (const line of lines) {
    if (line.trim() === "") continue;
    const previous = next[next.length - 1];
    if (/^\s{2,}\S/u.test(line) && previous && previous.source === "cli" && previous.code && previous.stream === stream) {
      next[next.length - 1] = {...previous, detail: previous.detail ? `${previous.detail}\n${line.trim()}` : line.trim()};
      continue;
    }
    next.push(parseConsoleLine(line, stream));
  }
  return next.length > max ? next.slice(next.length - max) : next;
}
