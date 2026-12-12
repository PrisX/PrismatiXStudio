import {pathToFileURL} from "node:url";
import {methods as core, type BridgeContext} from "./methods.ts";

// Motion workspace methods: .pxmotion, .pxeffect, .pxtimeline and .pxanim
// documents validated by the project's own Authoring SDK (the same one
// `prismatix validate` runs), returning diagnostics and canonical JSON.

type Locate = (params: {projectRoot?: string}, context: BridgeContext) => Promise<{sdk: string | null}>;

interface Diagnostic {
  severity?: string;
  code?: string;
  message?: string;
  details?: string;
  path?: string;
  location?: string;
  [key: string]: unknown;
}

interface SdkResult<T> {
  valid: boolean;
  value?: T;
  diagnostics: readonly Diagnostic[];
}

type Sdk = {
  defineMotion?: (input: unknown) => SdkResult<unknown>;
  serializeMotion?: (input: unknown) => SdkResult<string>;
  validateDocument?: (contract: string, value: unknown, path?: string) => SdkResult<unknown>;
  serializeDocument?: (contract: string, value: unknown) => SdkResult<string>;
  validateSemantics?: (contract: string, value: unknown, path?: string) => readonly Diagnostic[];
  authoringSdkVersion?: string;
};

const cache = new Map<string, Promise<Sdk | null>>();

async function loadSdk(projectRoot: string | undefined, context: BridgeContext): Promise<Sdk | null> {
  const located = await (core["cli.locate"] as unknown as Locate)({projectRoot}, context);
  if (!located.sdk) return null;
  const href = pathToFileURL(located.sdk).href;
  if (!cache.has(href)) cache.set(href, import(href).then((module) => module as Sdk).catch(() => null));
  return cache.get(href)!;
}

function plain(diagnostics: readonly Diagnostic[] | undefined): Diagnostic[] {
  return (diagnostics ?? []).map((item) => ({...item}));
}

// The documents the SDK checks here: the motion family, and an extension manifest (the Extensions editor's engine check).
const contracts = new Set(["motion", "effect", "timeline", "animation", "extension"]);

export const methods = {
  /**
   * Validates a .pxmotion document through defineMotion/serializeMotion.
   * `document` is the editor's JSON (format/schemaRevision are ignored and
   * re-added by the SDK). Returns the canonical text when valid.
   */
  "motion.validate": async (params: {projectRoot?: string; document: Record<string, unknown>}, context: BridgeContext) => {
    const sdk = await loadSdk(params.projectRoot, context);
    if (!sdk?.serializeMotion) return {available: false, valid: null, diagnostics: [], canonical: null, version: null};
    const {format: _format, schemaRevision: _revision, ...input} = params.document ?? {};
    let result: SdkResult<string>;
    try {
      result = sdk.serializeMotion(input);
    } catch (error) {
      return {available: true, valid: false, canonical: null, version: sdk.authoringSdkVersion ?? null,
        diagnostics: [{severity: "error", code: "PXSTUDIO-MOTION", message: (error as Error).message}]};
    }
    return {
      available: true,
      valid: result.valid,
      diagnostics: plain(result.diagnostics),
      canonical: result.valid ? result.value ?? null : null,
      version: sdk.authoringSdkVersion ?? null,
    };
  },

  /** Contract + semantic validation of an effect, timeline, animation, motion or extension document. */
  "motion.validateDocument": async (params: {projectRoot?: string; contract: string; document: unknown; path?: string}, context: BridgeContext) => {
    if (!contracts.has(params.contract)) throw Object.assign(new Error(`Unknown contract ${params.contract}`), {code: "bad-contract"});
    const sdk = await loadSdk(params.projectRoot, context);
    if (!sdk?.validateDocument) return {available: false, valid: null, diagnostics: [], canonical: null};
    try {
      const checked = sdk.validateDocument(params.contract, params.document, params.path);
      const semantic = checked.valid && sdk.validateSemantics ? plain(sdk.validateSemantics(params.contract, params.document, params.path)) : [];
      const diagnostics = [...plain(checked.diagnostics), ...semantic.filter((item) => !checked.diagnostics.some((existing) => existing.code === item.code && existing.message === item.message))];
      const valid = checked.valid && !diagnostics.some((item) => item.severity === "error");
      const canonical = valid && sdk.serializeDocument ? sdk.serializeDocument(params.contract, params.document) : null;
      return {available: true, valid, diagnostics, canonical: canonical?.valid ? canonical.value ?? null : null};
    } catch (error) {
      return {available: true, valid: false, canonical: null,
        diagnostics: [{severity: "error", code: "PXSTUDIO-MOTION", message: (error as Error).message}]};
    }
  },
};
