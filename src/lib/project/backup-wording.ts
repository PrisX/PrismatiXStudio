// What a failed backup or restore says (bridge/backup.ts refuses with a code
// and details): one line in the author's language, then whether anything
// was left behind. The bridge's own text stays behind "Details".

import {formatBytes} from "@/lib/assets/format";
import type {Translate as Translator} from "@/lib/i18n";
import type {appBasics} from "@/lib/i18n/messages/app";

type Translate = Translator<keyof typeof appBasics.zh>;

interface Failure {
  code?: unknown;
  data?: Record<string, unknown>;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const first = (value: unknown) => (Array.isArray(value) && typeof value[0] === "string" ? value[0] : "");

/** The one line for a failed backup (or copy to share); null when it was cancelled (nothing to report but that). */
export function backupFailureLine(error: unknown, t: Translate): string | null {
  const {code, data} = (error ?? {}) as Failure;
  switch (code) {
    case "cancelled": return null;
    case "cannot-write": return `${t("backup.error.cannot-write", {path: text(data?.path)})} ${t("backup.nothingLeft")}`;
    case "disk-full": return `${t("backup.error.disk-full")} ${t("backup.nothingLeft")}`;
    case "not-a-project": return t("backup.error.not-a-project");
    default: return null;
  }
}

/** The one line for a failed restore, and whether the half-made folder was removed; null line when the code is not one of the known refusals. */
export function restoreFailureLine(error: unknown, t: Translate): string | null {
  const {code, data} = (error ?? {}) as Failure;
  const pair = Array.isArray(data?.pairs) && Array.isArray(data.pairs[0]) ? data.pairs[0] as string[] : [];
  let line: string | null;
  switch (code) {
    case "cancelled": return t("restore.cancelled");
    case "not-a-backup": line = t("restore.error.not-a-backup"); break;
    case "damaged": line = t("restore.error.damaged"); break;
    case "unsupported": line = t("restore.error.unsupported"); break;
    case "suspicious": line = t("restore.error.suspicious"); break;
    case "overlapping": line = t("restore.error.overlapping"); break;
    case "unsafe-names": line = t("restore.error.unsafe-names", {name: first(data?.names)}); break;
    case "duplicate-names": line = t("restore.error.duplicate-names", {name: first(data?.names)}); break;
    case "names-collide": line = t("restore.error.names-collide", {a: pair[0] ?? "", b: pair[1] ?? ""}); break;
    case "too-many-files": line = t("restore.error.too-many-files", {count: Number(data?.count ?? 0)}); break;
    case "no-room": line = t("restore.error.no-room", {needed: formatBytes(Number(data?.needed ?? 0)), free: formatBytes(Number(data?.free ?? 0))}); break;
    case "cannot-write": line = t("restore.error.cannot-write", {path: text(data?.path ?? data?.folder)}); break;
    case "disk-full": line = t("restore.error.disk-full"); break;
    default: line = null;
  }
  if (line === null) return null;
  // Refused before anything was written, or written and taken back.
  if (data?.removed === true) return `${line} ${t("restore.removed")}`;
  if (data?.folder === undefined) return `${line} ${t("restore.nothingWritten")}`;
  return line;
}
