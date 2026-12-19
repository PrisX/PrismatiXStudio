// "New extension" (workspaces/extensions/Dialogs.tsx): the author says what it
// adds (Story commands, screen actions, asset types) and the Studio makes it
// as `prismatix extension create` does (engine docs/studio-extensions.md):
//   - commands and actions are the game side (`--command a,b`, `--action c`);
//   - asset types are the Studio side (`--side studio`, or `both` with a
//     game side), which classifies files by name without any code; the
//     Studio then lists the type in `studio.contributes.assetTypes`.
// Without a CLI only a JavaScript game side can be written here, from the
// same shapes. No React and no bridge: node tests run it against the CLI.
// Or the author picks a purpose and the CLI starts from the engine's template
// for it (`--template`, engine 140898e5), written so it plays as created.

import {engineRangeFor, fullSafety, namespaceFor, type ExtensionManifest} from "./manifest.ts";

/** The engine's templates (`prismatix extension create --template`), in the order the dialog offers them. */
export const extensionTemplates = ["command", "screen", "hud", "effect", "text-tag", "native"] as const;
export type ExtensionTemplate = typeof extensionTemplates[number];

export interface NewExtensionChoice {
  id: string;
  /** A purpose's template, or undefined for the author's own list of what it adds. */
  template?: ExtensionTemplate;
  folder: string;
  language: "typescript" | "javascript";
  /** Story command names (without the namespace), or null when it adds none. */
  commands: string[] | null;
  /** Screen (UI) action names, or null. */
  actions: string[] | null;
  /** An asset type for the Studio side, or null. */
  asset: {name: string; pattern: string} | null;
}

/** A command or action name: what follows `<namespace>.`. */
export const declarationName = /^[A-Za-z][A-Za-z0-9_]*$/u;

/** Comma- or space-separated names, trimmed, without repeats. */
export function namesOf(text: string): string[] {
  return [...new Set(text.split(/[\s,，、]+/u).map((name) => name.trim()).filter(Boolean))];
}

export type ChoiceProblem = "none" | "names" | "pattern" | "assetsNeedCli" | "templateNeedsCli";

/** What keeps the choice from being created, or null. */
export function choiceProblem(choice: NewExtensionChoice, hasCli: boolean): ChoiceProblem | null {
  if (choice.template) return hasCli ? null : "templateNeedsCli";
  if (!choice.commands && !choice.actions && !choice.asset) return "none";
  for (const list of [choice.commands, choice.actions])
    if (list && (list.length === 0 || list.some((name) => !declarationName.test(name)))) return "names";
  if (choice.asset && !assetPattern(choice.asset.pattern)) return "pattern";
  if (choice.asset && !hasCli) return "assetsNeedCli";
  return null;
}

/** A file-name glob the engine accepts for an asset type: `*` and `?`, no folders. */
export function assetPattern(pattern: string): boolean {
  const value = pattern.trim();
  return value !== "" && value.length <= 128 && !/[\\/]/u.test(value) && /[^*?.]/u.test(value);
}

/** Which sides it has. */
export function sideOf(choice: Pick<NewExtensionChoice, "commands" | "actions" | "asset">): "game" | "studio" | "both" {
  const game = choice.commands !== null || choice.actions !== null;
  return game && choice.asset ? "both" : game ? "game" : "studio";
}

/** `prismatix extension create` for the choice. */
export function createArgs(choice: NewExtensionChoice, root: string): string[] {
  // A template is TypeScript and says what it adds itself.
  if (choice.template) return ["extension", "create", choice.id, "--template", choice.template, "--dir", choice.folder, "--project", root, "--json"];
  return ["extension", "create", choice.id, "--lang", choice.language === "typescript" ? "ts" : "js", "--dir", choice.folder,
    ...(choice.commands ? ["--command", choice.commands.join(",")] : []),
    ...(choice.actions ? ["--action", choice.actions.join(",")] : []),
    "--side", sideOf(choice), "--project", root, "--json"];
}

/** The files `create` writes for the choice (shown before it runs). */
export function plannedFiles(choice: NewExtensionChoice): string[] {
  const at = (name: string) => `${choice.folder}/${name}`;
  // A template's own files (its screen, effect or C source) come with these.
  if (choice.template) return [at(`${choice.id}.pxextension`), at("main.ts"), at("tsconfig.json"), at("prismatix-extension.d.ts")];
  const side = sideOf(choice);
  const ts = choice.language === "typescript";
  return [
    at(`${choice.id}.pxextension`),
    ...(side !== "studio" ? [at(ts ? "main.ts" : "main.js"), ...(ts ? [at("tsconfig.json"), at("prismatix-extension.d.ts")] : [])] : []),
    // A Studio-only side has the tsconfig.json to itself; beside a game side it is tsconfig.studio.json.
    ...(side !== "game" ? (ts ? [at("studio.ts"), at(side === "studio" ? "tsconfig.json" : "tsconfig.studio.json"), at("dist/studio.js")] : [at("studio.js")]) : []),
  ];
}

/**
 * Where to go once a template is made: its screen's card and the place its HUD
 * element fills on the screens home (an extension's screens are its package's,
 * drawn there), its effect in the effects editor; null: the extension itself.
 */
export function openAfterCreate(template: ExtensionTemplate | undefined, created: readonly string[],
  manifest?: {ui?: {routes?: Record<string, unknown>}; slots?: {slot?: unknown}[]}): {workspace: "screens" | "motion"; rel?: string; item?: string} | null {
  if (template === "screen") {
    const route = Object.keys(manifest?.ui?.routes ?? {})[0];
    if (route) return {workspace: "screens", item: `home:pack-screen-${route}`};
  }
  if (template === "hud") {
    const slot = manifest?.slots?.find((item) => typeof item.slot === "string")?.slot as string | undefined;
    if (slot) return {workspace: "screens", item: `home:place-${slot}`};
  }
  if (template === "effect") {
    const effect = created.find((file) => file.endsWith(".pxeffect"));
    if (effect) return {workspace: "motion", rel: effect};
  }
  return null;
}

/** An asset type id from its name: letters and digits, else `type`. */
export function assetTypeId(name: string): string {
  const id = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 48);
  return /^[a-z0-9]/u.test(id) ? id : "type";
}

/** The manifest with the asset type listed in its Studio side (kept once by id). */
export function withAssetType(manifest: ExtensionManifest, asset: {name: string; pattern: string}): ExtensionManifest {
  if (!manifest.studio) return manifest;
  const contributes = manifest.studio.contributes ?? {};
  const list = contributes.assetTypes ?? [];
  const id = assetTypeId(asset.name);
  if (list.some((item) => item.id === id)) return manifest;
  const entry = {id, displayName: asset.name.trim() || id, patterns: [asset.pattern.trim()]};
  return {...manifest, studio: {...manifest.studio, contributes: {...contributes, assetTypes: [...list, entry]}}};
}

/** The game-side manifest written without a CLI (JavaScript only), in the shapes `create` writes. */
export function manifestFor(choice: NewExtensionChoice, entry: string, engineVersion: string): ExtensionManifest {
  const ns = namespaceFor(choice.id);
  const commands = (choice.commands ?? []).map((name) => ({id: `${ns}.${name}`, displayName: name, await: false, rollback: "reversible" as const,
    capabilities: ["runtime"], parameters: []}));
  const actions = (choice.actions ?? []).map((name) => ({id: `${ns}.${name}`, displayName: name, reentry: "ignoreWhileRunning" as const,
    capabilities: ["ui"], parameters: []}));
  return {
    format: "PrismatiXExtension", schemaRevision: 1, language: "javascript", id: choice.id, version: "1.0.0",
    requiredEngineVersion: engineRangeFor(engineVersion), entry,
    capabilities: [...(commands.length > 0 ? ["runtime"] : []), ...(actions.length > 0 ? ["ui"] : [])],
    safety: {...fullSafety}, commands, actions,
  };
}
