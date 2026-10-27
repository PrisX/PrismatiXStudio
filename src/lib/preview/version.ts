// Whether the WASM Preview the bridge found can draw this project: the same
// protocol as this Studio, a memory surface (worker-safe drawing), and the
// engine version the project's CLI is. Pure; the bridge applies the same rule
// when it picks a folder (bridge/methods-preview.ts), and the client checks the
// contract again after loading, since the files may change in between.

import {protocolVersion, schemaRevision} from "./protocol.ts";

export interface PreviewContract {
  format: string;
  schemaRevision: number;
  protocolVersion: number;
  engineVersion?: string;
  engineCommit?: string;
  emscriptenVersion?: string;
  surfaces?: string[];
}

/** What preview.runtime answers (bridge/methods-preview.ts). */
export type RuntimeLookup =
  | {ok: true; dir: string; module: string; wasm: string; contract: PreviewContract; source: string; engineVersion: string | null; moduleBytes: number; wasmBytes: number; mtime: number}
  | {ok: false; reason: "missing"; engineVersion: string | null; searched: string[]}
  | {ok: false; reason: "version" | "protocol" | "surface"; engineVersion: string | null; found: {dir: string; engineVersion: string | null; protocolVersion: number; schemaRevision: number}; searched: string[]};

export type VersionProblem =
  | {kind: "missing"; searched: string[]}
  | {kind: "version"; preview: string | null; project: string | null; dir: string}
  | {kind: "protocol"; preview: number; studio: number; dir: string}
  | {kind: "surface"; dir: string};

export function contractProblem(contract: PreviewContract, engineVersion: string | null, dir = ""): VersionProblem | null {
  if (contract.format !== "PrismatiXPreviewContract" || contract.protocolVersion !== protocolVersion || contract.schemaRevision !== schemaRevision)
    return {kind: "protocol", preview: contract.protocolVersion, studio: protocolVersion, dir};
  if (!contract.surfaces?.includes("memory")) return {kind: "surface", dir};
  if (engineVersion && contract.engineVersion !== engineVersion)
    return {kind: "version", preview: contract.engineVersion ?? null, project: engineVersion, dir};
  return null;
}

export function lookupProblem(lookup: RuntimeLookup): VersionProblem | null {
  if (lookup.ok) return contractProblem(lookup.contract, lookup.engineVersion, lookup.dir);
  switch (lookup.reason) {
    case "missing": return {kind: "missing", searched: lookup.searched};
    case "version": return {kind: "version", preview: lookup.found.engineVersion, project: lookup.engineVersion, dir: lookup.found.dir};
    case "protocol": return {kind: "protocol", preview: lookup.found.protocolVersion, studio: protocolVersion, dir: lookup.found.dir};
    case "surface": return {kind: "surface", dir: lookup.found.dir};
  }
}

/** The i18n key (messages/preview.ts) and values that explain a problem and its fix. */
export function problemMessage(problem: VersionProblem): {key: "problem.missing" | "problem.version" | "problem.protocol" | "problem.surface"; values: Record<string, string | number>} {
  switch (problem.kind) {
    case "missing": return {key: "problem.missing", values: {}};
    case "version": return {key: "problem.version", values: {preview: problem.preview ?? "?", project: problem.project ?? "?"}};
    case "protocol": return {key: "problem.protocol", values: {preview: problem.preview, studio: problem.studio}};
    case "surface": return {key: "problem.surface", values: {}};
  }
}
