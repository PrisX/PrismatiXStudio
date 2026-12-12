// Whether the WASM Preview the bridge found can draw this project: the
// engine's own rule (checkPreviewContract from the Authoring SDK, vendored as
// src/lib/story/sdk/preview-compatibility.js): the protocol and schema this
// Studio speaks, a memory surface (worker-safe drawing), and the engine line
// (major.minor) of the project's CLI. The same line draws: a patch or
// prerelease apart is PXPREVIEW-VERSION-002 (info), a version that cannot be
// read PXPREVIEW-VERSION-003 (warning); another line is refused,
// PXPREVIEW-VERSION-001, naming the older side. A contract with no format
// is an older or unknown build (PXPREVIEW-VERSION-004, engine 18b95150):
// shown with a warning when it speaks this Studio's protocol, else refused
// as its own problem (rebuild the preview). Pure; the bridge applies the
// same rule when it picks a folder (bridge/methods-preview.ts), and the client
// checks the contract again after loading, since the files may change in between.

import {checkPreviewContract, previewCompatibility} from "../story/sdk/preview-compatibility.js";
import {parseSemVer} from "../story/sdk/version-range.js";
import {protocolVersion, schemaRevision} from "./protocol.ts";

export interface PreviewContract {
  /** "PrismatiXPreviewContract"; missing in a contract from an older or unknown build. */
  format?: string | null;
  schemaRevision: number;
  protocolVersion: number;
  engineVersion?: string;
  engineCommit?: string;
  emscriptenVersion?: string;
  surfaces?: string[];
  /** The sample data version the module reads (one UI screen with sample data, engine df796dae on); absent before. */
  uiSampleDataVersion?: number;
  /** The stock screens `uiScreen` may name (engine b9676d33 adds the HUD's input, confirm, auto, skip and hidden states). */
  uiScreens?: string[];
  /** Controls beyond the protocol's own: `debug` is the Story debugger (engine 967ec80d). */
  controls?: string[];
  /** The Story debugger's protocol revision, when the module has one. */
  storyDebugProtocol?: number;
}

/** What preview.runtime answers (bridge/methods-preview.ts). */
export type RuntimeLookup =
  | {ok: true; dir: string; module: string; wasm: string; contract: PreviewContract; source: string; engineVersion: string | null; moduleBytes: number; wasmBytes: number; mtime: number}
  | {ok: false; reason: "missing"; engineVersion: string | null; searched: string[]}
  | {ok: false; reason: "version" | "protocol" | "surface" | "unknownBuild"; engineVersion: string | null; found: {dir: string; engineVersion: string | null; protocolVersion: number; schemaRevision: number}; searched: string[]};

/** Which side is behind: the preview module (the engine the Studio draws with) or the project's packages. */
export type OlderSide = "preview" | "project";

export type VersionProblem =
  | {kind: "missing"; searched: string[]}
  /** PXPREVIEW-VERSION-001: another engine line. */
  | {kind: "version"; preview: string | null; project: string | null; dir: string; older: OlderSide}
  | {kind: "protocol"; preview: number; studio: number; dir: string}
  | {kind: "surface"; dir: string}
  /** PXPREVIEW-VERSION-004, refused: no format, and it does not speak this Studio's protocol or surface. */
  | {kind: "unknownBuild"; dir: string};

/** A preview that draws, with something to say about its version. */
export type VersionNotice =
  /** PXPREVIEW-VERSION-002: the same line, another patch or prerelease. */
  | {code: "PXPREVIEW-VERSION-002"; preview: string; project: string; older: OlderSide}
  /** PXPREVIEW-VERSION-003: a version that cannot be read (`side`'s). */
  | {code: "PXPREVIEW-VERSION-003"; preview: string; project: string; side: OlderSide}
  /** PXPREVIEW-VERSION-004: an older or unknown build (no format) that speaks this Studio's protocol. */
  | {code: "PXPREVIEW-VERSION-004"};

const studio = (engineVersion: string | null) => ({protocolVersion, schemaRevision, surface: "memory", projectEngineVersion: engineVersion});

export function contractProblem(contract: PreviewContract, engineVersion: string | null, dir = ""): VersionProblem | null {
  const check = checkPreviewContract(contract, studio(engineVersion));
  if (check.compatible) return null;
  if (check.problem === "unknownBuild") return {kind: "unknownBuild", dir};
  if (check.problem === "format" || check.problem === "protocol") return {kind: "protocol", preview: contract.protocolVersion, studio: protocolVersion, dir};
  if (check.problem === "surface") return {kind: "surface", dir};
  return {kind: "version", preview: contract.engineVersion ?? null, project: engineVersion, dir, older: check.older === "project" ? "project" : "preview"};
}

/** What a preview that draws says about its version (none when both are the same). */
export function contractNotice(contract: PreviewContract, engineVersion: string | null): VersionNotice | null {
  const check = checkPreviewContract(contract, studio(engineVersion));
  const preview = contract.engineVersion ?? "";
  const project = engineVersion ?? "";
  if (!check.compatible) return null;
  if (check.code === "PXPREVIEW-VERSION-002") return {code: check.code, preview, project, older: check.older === "project" ? "project" : "preview"};
  // The SDK names the preview's version first when both cannot be read.
  if (check.code === "PXPREVIEW-VERSION-003") return {code: check.code, preview, project, side: parseSemVer(preview) === undefined ? "preview" : "project"};
  if (check.code === "PXPREVIEW-VERSION-004") return {code: check.code};
  return null;
}

export function lookupProblem(lookup: RuntimeLookup): VersionProblem | null {
  if (lookup.ok) return contractProblem(lookup.contract, lookup.engineVersion, lookup.dir);
  switch (lookup.reason) {
    case "missing": return {kind: "missing", searched: lookup.searched};
    case "version": {
      const check = previewCompatibility(lookup.found.engineVersion ?? "", lookup.engineVersion);
      return {kind: "version", preview: lookup.found.engineVersion, project: lookup.engineVersion, dir: lookup.found.dir, older: check.older === "project" ? "project" : "preview"};
    }
    case "protocol": return {kind: "protocol", preview: lookup.found.protocolVersion, studio: protocolVersion, dir: lookup.found.dir};
    case "surface": return {kind: "surface", dir: lookup.found.dir};
    case "unknownBuild": return {kind: "unknownBuild", dir: lookup.found.dir};
  }
}

/** The engine line of a version ("0.1.3" → "0.1"), as the fixes name it. */
export function engineLine(version: string | null): string {
  const match = /^[vV]?(\d+)\.(\d+)\./u.exec(version ?? "");
  return match ? `${match[1]}.${match[2]}` : version ?? "?";
}

type ProblemKey = "problem.missing" | "problem.version.previewOlder" | "problem.version.projectOlder" | "problem.protocol" | "problem.surface" | "problem.unknownBuild";

/** The i18n key (messages/preview.ts) and values that explain a problem; `${key}.hint` is what to do. */
export function problemMessage(problem: VersionProblem): {key: ProblemKey; values: Record<string, string | number>} {
  switch (problem.kind) {
    case "missing": return {key: "problem.missing", values: {}};
    case "version": {
      const values = {preview: problem.preview ?? "?", project: problem.project ?? "?"};
      return problem.older === "preview"
        ? {key: "problem.version.previewOlder", values: {...values, line: engineLine(problem.project)}}
        : {key: "problem.version.projectOlder", values: {...values, line: engineLine(problem.preview)}};
    }
    case "protocol": return {key: "problem.protocol", values: {preview: problem.preview, studio: problem.studio}};
    case "surface": return {key: "problem.surface", values: {}};
    case "unknownBuild": return {key: "problem.unknownBuild", values: {}};
  }
}

type NoticeKey = "notice.sameLine.previewOlder" | "notice.sameLine.projectOlder" | "notice.unread.preview" | "notice.unread.project" | "notice.unknownBuild";

/** The i18n key and values of a notice; `${key}.hint` is what to do if the picture differs from the Player. */
export function noticeMessage(notice: VersionNotice): {key: NoticeKey; values: Record<string, string>} {
  if (notice.code === "PXPREVIEW-VERSION-004") return {key: "notice.unknownBuild", values: {}};
  if (notice.code === "PXPREVIEW-VERSION-002")
    return {key: notice.older === "preview" ? "notice.sameLine.previewOlder" : "notice.sameLine.projectOlder", values: {preview: notice.preview, project: notice.project, line: engineLine(notice.preview)}};
  return {key: notice.side === "preview" ? "notice.unread.preview" : "notice.unread.project", values: {version: (notice.side === "preview" ? notice.preview : notice.project) || "?"}};
}
