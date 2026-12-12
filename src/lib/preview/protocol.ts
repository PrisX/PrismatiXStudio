// The engine's Preview protocol as the Studio speaks it to the WASM Preview
// (PrismatiXEngine Engine/Preview/PreviewProtocol.*): request envelopes,
// the events the module drains, and what they mean for a host. Pure: no DOM,
// no bridge, so the worker, the main-thread fallback and tests share it.

import {binaryIdentity, isBinaryDocument} from "./compiled.ts";

export const protocolName = "PrismatiXPreviewProtocol";
export const protocolVersion = 1;
export const schemaRevision = 1;

export interface PreviewIdentity {
  sessionId: string;
  documentId: string;
  revision: number;
}

export interface PreviewEnvelope extends PreviewIdentity {
  protocol: typeof protocolName;
  schemaRevision: number;
  protocolVersion: number;
  type: "apply" | "patch" | "control";
  requestId: string;
  payload: Record<string, unknown>;
}

let requestCounter = 0;

export function envelope(type: PreviewEnvelope["type"], identity: PreviewIdentity, payload: Record<string, unknown>): PreviewEnvelope {
  requestCounter += 1;
  return {
    protocol: protocolName, schemaRevision, protocolVersion, type,
    sessionId: identity.sessionId, requestId: `studio-${requestCounter}`,
    documentId: identity.documentId, revision: identity.revision, payload,
  };
}

/** What an apply may carry besides the game: one UI screen with sample data, and the project's engine version. */
export interface ApplyScreen {
  /** A compiled screen document shown instead of the story (without `uiScreen`: as the title). */
  uiScene?: unknown;
  uiComponents?: unknown[];
  /** Which screen it is: title, hud, dialogue, choice, nvl, save, load, backlog, gallery, settings, licenses or a project route. */
  uiScreen?: string;
  /** PrismatiXUiSampleData: what the screen shows (lib/screens/engine-sample.ts). */
  uiSampleData?: unknown;
  /** The UI language: a tag, or {locale, strings?, fonts?}. */
  uiLocale?: unknown;
  /** The project's CLI version: the module applies the engine-line rule too. */
  projectEngineVersion?: string;
}

/**
 * `apply` for a compiled game: its Runtime IR text, and a UI scene to show
 * instead of the story; with `uiScreen` that screen holds still on its sample
 * data in `uiLocale` (docs/studio-preview.md "One screen" in the engine).
 */
export function applyEnvelope(identity: PreviewIdentity, input: {runtimeIr: string} & ApplyScreen): PreviewEnvelope {
  return envelope("apply", identity, {
    runtimeIr: input.runtimeIr,
    ...(input.uiScene ? {uiScene: input.uiScene, uiComponents: input.uiComponents ?? []} : {}),
    ...(input.uiScreen ? {uiScreen: input.uiScreen} : {}),
    ...(input.uiScreen && input.uiSampleData ? {uiSampleData: input.uiSampleData} : {}),
    ...(input.uiLocale ? {uiLocale: input.uiLocale} : {}),
    ...(input.projectEngineVersion ? {projectEngineVersion: input.projectEngineVersion} : {}),
  });
}

/**
 * `patch`: the next revision of the applied game. When only the text of Story
 * lines changed the engine swaps it in where the story stands, keeping the
 * position and everything played so far; otherwise it starts the story again.
 */
export function patchEnvelope(identity: PreviewIdentity, runtimeIr: string): PreviewEnvelope {
  return envelope("patch", identity, {runtimeIr});
}

/**
 * Whether two compiled games have the same Story structure: the same
 * operations, in order, of the same kinds and Story lines. Only then can a
 * patch keep the story where it is (the engine checks again).
 */
export function sameStoryStructure(before: {operations: readonly {kind: string; sourceId?: string}[]},
  after: {operations: readonly {kind: string; sourceId?: string}[]}): boolean {
  if (before.operations.length !== after.operations.length) return false;
  return before.operations.every((operation, index) => {
    const next = after.operations[index]!;
    return operation.kind === next.kind && operation.sourceId !== undefined && operation.sourceId === next.sourceId;
  });
}

/** Whether an apply patched the running story in place (its state event says so). */
export function patchedInPlace(events: readonly PreviewEvent[]): boolean {
  return events.some((event) => event.type === "state" && event.reloadPlan === "inPlaceRuntimeIrPatch");
}

export function controlEnvelope(identity: PreviewIdentity, command: string, payload: Record<string, unknown> = {}): PreviewEnvelope {
  return envelope("control", identity, {...payload, command});
}

/** The identity a Runtime IR document carries, binary or JSON: the apply must repeat it. */
export function runtimeIdentity(runtimeIr: string | Uint8Array, sessionId: string): PreviewIdentity {
  if (typeof runtimeIr !== "string" && isBinaryDocument(runtimeIr)) {
    const {documentId, committedRevision} = binaryIdentity(runtimeIr);
    return {sessionId, documentId, revision: committedRevision};
  }
  const parsed = JSON.parse(typeof runtimeIr === "string" ? runtimeIr : new TextDecoder().decode(runtimeIr)) as {documentId?: unknown; committedRevision?: unknown};
  if (typeof parsed.documentId !== "string" || typeof parsed.committedRevision !== "number")
    throw new Error("The compiled Runtime IR has no documentId or committedRevision");
  return {sessionId, documentId: parsed.documentId, revision: parsed.committedRevision};
}

// Events -----------------------------------------------------------------------

export interface PreviewDiagnostic {
  severity: "info" | "warning" | "error" | "fatal" | string;
  code: string;
  message: string;
  category?: string;
  suggestion?: string;
  /** What to do about it, in the engine's words. */
  quickFix?: string;
  /** More about it (a version problem's versions, as JSON text; a binding's path). */
  details?: string;
  /** `property`: the field it is about (a sample data field: saves.slots[2].date). */
  source?: {documentId?: string; blockId?: string; path?: string; line?: number; property?: string};
}

/** One drained event: the envelope fields plus the event's own. */
export interface PreviewEvent {
  type: string;
  requestId?: string;
  status?: string;
  reason?: string;
  diagnostics?: PreviewDiagnostic[];
  [key: string]: unknown;
}

export function parseEvents(json: string): PreviewEvent[] {
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter((item): item is PreviewEvent => !!item && typeof item === "object" && typeof (item as PreviewEvent).type === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The Story debugger's messages among a batch of events: each `debug` event
 * of kind `storyDebug` carries an answer (`response`) or an event (`event`).
 */
export function debugMessages(events: readonly PreviewEvent[]): unknown[] {
  return events.flatMap((event) => {
    if (event.type !== "debug" || event.kind !== "storyDebug") return [];
    return event.response !== undefined ? [event.response] : event.event !== undefined ? [event.event] : [];
  });
}

export function diagnosticsOf(events: readonly PreviewEvent[]): PreviewDiagnostic[] {
  return events.flatMap((event) => event.type === "diagnostics" || event.type === "unsupported" ? event.diagnostics ?? [] : []);
}

export function errorCodes(events: readonly PreviewEvent[]): string[] {
  return diagnosticsOf(events).filter((item) => item.severity === "error" || item.severity === "fatal").map((item) => item.code);
}

/** The module could not start (no SDL, bad options): nothing else will work. */
export function crashOf(events: readonly PreviewEvent[]): {code: string; message: string} | null {
  const crash = events.find((event) => event.type === "crashed");
  return crash ? {code: String(crash.code ?? "PXWASM"), message: String(crash.message ?? "")} : null;
}

/** Where the story stands after a step: the last `runtimeFocus` of the batch. */
export interface RuntimeFocus {
  vmState: string;
  blockId: string;
  line: number;
  operationIndex: number;
  operationTotal: number;
}

export function lastFocus(events: readonly PreviewEvent[]): RuntimeFocus | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!;
    if (event.type !== "runtimeFocus") continue;
    return {
      vmState: String(event.vmState ?? ""),
      blockId: String(event.blockId ?? ""),
      line: Number(event.line ?? 0),
      operationIndex: Number(event.operationIndex ?? -1),
      operationTotal: Number(event.operationTotal ?? 0),
    };
  }
  return null;
}

// Story seek: choice paths a seek may retry with (see seek.ts). The codes are
// PreviewSession's (Engine/Preview/PreviewSession.cpp).
export const retryableSeekCodes = new Set(["PXPREVIEW1103", "PXPREVIEW1104", "PXPREVIEW1107"]);

export function seekRetryable(events: readonly PreviewEvent[]): boolean {
  return errorCodes(events).some((code) => retryableSeekCodes.has(code));
}

// Pointer input ---------------------------------------------------------------

/**
 * A point on the surface (CSS pixels from its top-left) in the game's logical
 * coordinates, as the engine letterboxes the logical screen into the window;
 * null outside the picture.
 */
export function toLogical(point: {x: number; y: number}, surface: {width: number; height: number}, logical: {width: number; height: number}): {x: number; y: number} | null {
  if (!(surface.width > 0 && surface.height > 0 && logical.width > 0 && logical.height > 0)) return null;
  const scale = Math.min(surface.width / logical.width, surface.height / logical.height);
  const left = (surface.width - logical.width * scale) / 2;
  const top = (surface.height - logical.height * scale) / 2;
  const x = (point.x - left) / scale;
  const y = (point.y - top) / scale;
  if (x < 0 || y < 0 || x > logical.width || y > logical.height) return null;
  return {x, y};
}
