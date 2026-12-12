// The engine view's problems and notes in the author's words (messages/preview.ts):
// why it is not shown, what its version rule says, and what the engine said of
// a screen's sample data, UI language and words (the Screens editor's notes).
// Pure apart from reading the message table, so tests can word every code.

import type {preview} from "@/lib/i18n/messages/preview";
import type {PreviewDiagnostic} from "./protocol.ts";
import {noticeMessage, problemMessage, type OlderSide, type VersionNotice, type VersionProblem} from "./version.ts";

export type PreviewKey = keyof typeof preview.zh;
export type PreviewT = (key: PreviewKey, values?: Record<string, string | number>) => string;

/** Why the engine view is not shown: what to update when it is the version; one plain line otherwise (details in a development build). */
/** An engine failure in one line: its message and what it is about (a binding's data path, a sample field), when it says. */
export function failureLine(diagnostic: PreviewDiagnostic | undefined, fallback: string): string {
  if (!diagnostic) return fallback;
  const about = diagnostic.source?.property || diagnostic.details;
  return about && !diagnostic.message.includes(about) ? `${diagnostic.message} (${about})` : diagnostic.message;
}

export function unavailableLine(t: PreviewT, problem: VersionProblem, development = import.meta.env?.DEV === true): string {
  const message = problemMessage(problem);
  // The hint on a line of its own (each language ends its own sentences).
  const said = `${t(message.key, message.values)}\n${t(`${message.key}.hint` as PreviewKey, message.values)}`;
  // Another version, or an older or unknown build: the author can act on it, so it is said in full.
  if (problem.kind === "version" || problem.kind === "unknownBuild") return said;
  return development ? `${t("unavailable.plain")} (${said})` : t("unavailable.plain");
}

/** A version notice of a preview that draws: what it is, and what to do if the picture differs from the game. */
export function noticeLine(t: PreviewT, notice: VersionNotice): string {
  const message = noticeMessage(notice);
  return `${t(message.key, message.values)}\n${t(`${message.key}.hint` as PreviewKey, message.values)}`;
}

/** One thing the engine said of the screen it draws, worded: `key`/`values`, and `hint` when there is something to do. */
export interface EngineNote {
  code: string;
  severity: "info" | "warning" | "error";
  /** The author's words; null: only the engine's own message is known (`detail`). */
  key: PreviewKey | null;
  values: Record<string, string>;
  hint: {key: PreviewKey; values: Record<string, string>} | null;
  /** The engine's own message, behind 詳細. */
  detail: string;
}

/** The codes the Screens editor words (the engine's sample data, UI language, version and words of a screen). */
export const notedCodes = [
  "PXPREVIEW-SAMPLE-001", "PXPREVIEW-SAMPLE-002", "PXPREVIEW-SAMPLE-003", "PXPREVIEW-SAMPLE-004",
  "PXWASM-LOCALE-002", "PXWASM-PROTOCOL-011", "PXWASM-PROTOCOL-012", "PXWASM-PROTOCOL-013", "PXWASM-PROTOCOL-014",
  "PXPREVIEW-VERSION-001", "PXPREVIEW-VERSION-002", "PXPREVIEW-VERSION-003", "PXUI2124",
  // A HUD state the screen cannot show (engine b9676d33): no name field, nothing asked before an operation.
  "PXPREVIEW-HUD-001", "PXPREVIEW-HUD-002",
] as const;

const severityOf = (value: string): EngineNote["severity"] => (value === "error" || value === "fatal" ? "error" : value === "warning" ? "warning" : "info");

function versionDetails(item: PreviewDiagnostic): {preview: string; project: string; older: OlderSide | "none"} {
  try {
    const details = JSON.parse(item.details ?? "{}") as {previewEngineVersion?: unknown; projectEngineVersion?: unknown; older?: unknown};
    return {
      preview: typeof details.previewEngineVersion === "string" ? details.previewEngineVersion : "",
      project: typeof details.projectEngineVersion === "string" ? details.projectEngineVersion : "",
      older: details.older === "preview" || details.older === "project" ? details.older : "none",
    };
  } catch {
    return {preview: "", project: "", older: "none"};
  }
}

function noteOf(item: PreviewDiagnostic): Omit<EngineNote, "code" | "severity" | "detail"> {
  const none = {key: null, values: {}, hint: null};
  switch (item.code) {
    case "PXPREVIEW-SAMPLE-001": return {key: "note.sample.format", values: {}, hint: null};
    case "PXPREVIEW-HUD-001": return {key: "note.hud.noInput", values: {}, hint: {key: "note.hud.noInputHint", values: {}}};
    case "PXPREVIEW-HUD-002": {
      const operation = /asks nothing before (\S+):/u.exec(String(item.message ?? ""))?.[1] ?? "";
      return {key: "note.hud.noConfirm", values: {operation}, hint: {key: "note.hud.noConfirmHint", values: {}}};
    }
    case "PXPREVIEW-SAMPLE-002": return {key: "note.sample.newer", values: {}, hint: {key: "note.sample.newer.hint", values: {}}};
    case "PXPREVIEW-SAMPLE-003": return {key: "note.sample.field", values: {field: item.source?.property ?? ""}, hint: null};
    case "PXPREVIEW-SAMPLE-004": {
      const path = /: (.+)$/u.exec(item.message)?.[1] ?? item.source?.property ?? "";
      return {key: "note.sample.picture", values: {path}, hint: {key: "note.sample.picture.hint", values: {}}};
    }
    case "PXWASM-LOCALE-002": {
      const locale = /Localization\/([^/]+)\.json$/u.exec(item.source?.path ?? "")?.[1] ?? /no (\S+) strings/u.exec(item.message)?.[1] ?? "";
      return {key: "note.locale.noStrings", values: {locale}, hint: {key: "note.locale.noStrings.hint", values: {locale}}};
    }
    case "PXWASM-PROTOCOL-011": case "PXWASM-PROTOCOL-012": case "PXWASM-PROTOCOL-013": case "PXWASM-PROTOCOL-014":
      return {key: "note.refused", values: {}, hint: {key: "note.refused.hint", values: {}}};
    case "PXPREVIEW-VERSION-001": {
      const {preview, project, older} = versionDetails(item);
      if (older === "none") return none;
      const message = problemMessage({kind: "version", preview, project, dir: "", older});
      const values = Object.fromEntries(Object.entries(message.values).map(([name, value]) => [name, String(value)]));
      return {key: message.key, values, hint: {key: `${message.key}.hint` as PreviewKey, values}};
    }
    case "PXPREVIEW-VERSION-002": case "PXPREVIEW-VERSION-003": {
      const {preview, project, older} = versionDetails(item);
      const notice: VersionNotice = item.code === "PXPREVIEW-VERSION-002"
        ? {code: item.code, preview, project, older: older === "project" ? "project" : "preview"}
        : {code: item.code, preview, project, side: /version of the preview\b/u.test(item.message) ? "preview" : "project"};
      const message = noticeMessage(notice);
      return {key: message.key, values: message.values, hint: {key: `${message.key}.hint` as PreviewKey, values: message.values}};
    }
    case "PXUI2124": {
      const key = item.details && /^(?:stockText|strings)\./u.test(item.details) ? item.details : /no words for (\S+):/u.exec(item.message)?.[1] ?? "";
      return {key: "note.words", values: {key}, hint: key.startsWith("strings.")
        ? {key: "note.words.stringsHint", values: {key: key.slice("strings.".length)}}
        : {key: "note.words.stockHint", values: {}}};
    }
    default: return none;
  }
}

/** What the engine said of a screen it was asked to draw, worded where the Studio knows the code; the same note once. */
export function engineNotes(diagnostics: readonly PreviewDiagnostic[]): EngineNote[] {
  const notes: EngineNote[] = [];
  const seen = new Set<string>();
  for (const item of diagnostics) {
    if (!item || typeof item.code !== "string") continue;
    const note = {code: item.code, severity: severityOf(String(item.severity)), detail: String(item.message ?? ""), ...noteOf(item)};
    const identity = `${note.code}|${note.key}|${JSON.stringify(note.values)}|${note.key ? "" : note.detail}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    notes.push(note);
  }
  // Errors first, then warnings, then what is only said.
  const rank = {error: 0, warning: 1, info: 2};
  return notes.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
