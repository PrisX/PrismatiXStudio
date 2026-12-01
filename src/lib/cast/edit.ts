import {useCallback, useEffect, useMemo, useState} from "react";
import {create} from "zustand";
import {useShallow} from "zustand/react/shallow";
import {toast} from "sonner";
import {cli, fs} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {basename, dirname, join, stem, useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterExpression, CharacterInfo, ManifestCharacter} from "@/lib/project/types";
import {
  defaultAliasIndex, defaultIndex, formatCharacter, isDefaultStem, isIdentifier, parseCharacter, setDefault, uniqueKey,
} from "./character";
import {renameInStory, type Rename} from "./usage";

// Writing Cast edits through the project store, with an undo history per
// file. Character files, portraits and the manifest stay the only state.

interface History {
  past: string[];
  future: string[];
  key?: string;
  at: number;
}

export const useCastHistory = create<{histories: Record<string, History>}>(() => ({histories: {}}));

function setHistory(path: string, history: History) {
  useCastHistory.setState((state) => ({histories: {...state.histories, [path]: history}}));
}

/**
 * Replaces a document's text and records the previous text for undo. Edits
 * with the same `coalesce` key within a moment (a drag, a colour sweep) are
 * one undo step.
 */
export function writeText(path: string, next: string, options: {coalesce?: string; immediate?: boolean} = {}) {
  const project = useProject.getState();
  const current = project.documents[path]?.text;
  if (current === undefined || current === next) return;
  const history = useCastHistory.getState().histories[path] ?? {past: [], future: [], at: 0};
  const now = Date.now();
  const merge = options.coalesce !== undefined && history.key === options.coalesce && now - history.at < 1500;
  setHistory(path, {past: merge ? history.past : [...history.past, current].slice(-300), future: [], key: options.coalesce, at: now});
  project.setText(path, next, {immediate: options.immediate});
}

export function undoText(path: string): boolean {
  const history = useCastHistory.getState().histories[path];
  const current = useProject.getState().documents[path]?.text;
  if (!history || history.past.length === 0 || current === undefined) return false;
  const previous = history.past[history.past.length - 1]!;
  setHistory(path, {past: history.past.slice(0, -1), future: [current, ...history.future], at: 0});
  useProject.getState().setText(path, previous);
  return true;
}

export function redoText(path: string): boolean {
  const history = useCastHistory.getState().histories[path];
  const current = useProject.getState().documents[path]?.text;
  if (!history || history.future.length === 0 || current === undefined) return false;
  const [next, ...rest] = history.future;
  setHistory(path, {past: [...history.past, current], future: rest, at: 0});
  useProject.getState().setText(path, next!);
  return true;
}

export function useCanUndo(path: string | null | undefined) {
  // useShallow: the selector builds a new object, which must compare by value.
  return useCastHistory(useShallow((state) => {
    const history = path ? state.histories[path] : undefined;
    return {undo: (history?.past.length ?? 0) > 0, redo: (history?.future.length ?? 0) > 0};
  }));
}

// Character documents -----------------------------------------------------------

export interface CharacterHandle {
  doc: CharacterDocument | null;
  error: string | null;
  loading: boolean;
  conflict: boolean;
  /** Applies `change` to the current document and writes it. */
  update(change: (doc: CharacterDocument) => CharacterDocument, options?: {coalesce?: string; immediate?: boolean}): void;
}

export function useCharacterDocument(path: string | null | undefined): CharacterHandle {
  const document = useProject((state) => (path ? state.documents[path] : undefined));
  const loadText = useProject((state) => state.loadText);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    setError(null);
    loadText(path).catch((failure: Error) => setError(failure.message));
  }, [path, loadText]);
  const text = document?.text;
  const parsed = useMemo(() => (text === undefined ? null : parseCharacter(text)), [text]);
  const update = useCallback<CharacterHandle["update"]>((change, options) => {
    if (!path) return;
    const current = useProject.getState().documents[path]?.text;
    if (current === undefined) return;
    const {doc} = parseCharacter(current);
    if (!doc) return;
    const before = JSON.stringify(doc);
    const next = change(structuredClone(doc));
    if (JSON.stringify(next) === before) return;
    writeText(path, formatCharacter(next), options);
  }, [path]);
  return {
    doc: parsed?.doc ?? null,
    error: error ?? parsed?.error ?? null,
    loading: !!path && text === undefined && error === null,
    conflict: document?.conflict ?? false,
    update,
  };
}

/** Reads, changes and writes a character file outside React. */
export async function changeCharacter(path: string, change: (doc: CharacterDocument) => CharacterDocument, options?: {immediate?: boolean}) {
  const text = await useProject.getState().loadText(path);
  const {doc} = parseCharacter(text);
  if (!doc) throw new Error(t(cast, "error.unreadable"));
  writeText(path, formatCharacter(change(doc)), options);
}

export function manifestEntry(path: string): ManifestCharacter | undefined {
  const {manifest, root} = useProject.getState();
  return manifest?.characters?.find((entry) => join(root ?? "", entry.source) === path);
}

/** Keeps the character's `prismatix.json` entry (alias, display name) in step with its file. */
export async function syncManifest(path: string, doc: CharacterDocument) {
  const entry = manifestEntry(path);
  if (!entry) return;
  const alias = doc.aliases[0];
  const aliasChanged = alias !== undefined && entry.alias !== undefined && entry.alias !== alias;
  const aliasMissing = alias !== undefined && entry.alias === undefined && entry.id === undefined;
  const nameChanged = entry.displayName !== undefined && entry.displayName !== doc.displayName;
  if (!aliasChanged && !aliasMissing && !nameChanged) return;
  await useProject.getState().updateManifest((manifest) => ({
    ...manifest,
    characters: (manifest.characters ?? []).map((item) => item.source !== entry.source ? item : {
      ...item,
      ...(aliasChanged || aliasMissing ? {alias} : {}),
      ...(nameChanged ? {displayName: doc.displayName} : {}),
    }),
  }));
}

export async function registerCharacter(path: string, doc: CharacterDocument) {
  const {rel} = useProject.getState();
  await useProject.getState().updateManifest((manifest) => ({
    ...manifest,
    characters: [...(manifest.characters ?? []), {alias: doc.aliases[0] ?? stem(path), displayName: doc.displayName, source: rel(path)}],
  }));
}

/** The folder a character's images live in (where new ones are copied). */
export function characterFolder(doc: CharacterDocument | null, alias: string): string {
  const counts = new Map<string, number>();
  for (const expression of doc?.expressions ?? []) {
    if (!expression.assetPath) continue;
    const folder = dirname(expression.assetPath);
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best || `Assets/Characters/${alias}`;
}

/** Expressions for image files, as `prismatix add character --from` builds them. */
export function expressionsFromFiles(relPaths: readonly string[]): CharacterExpression[] {
  const sorted = [...relPaths].sort((left, right) => basename(left).localeCompare(basename(right)));
  const preferred = ["default", "normal", "neutral", "base", "idle"]
    .map((name) => sorted.find((path) => stem(path).toLowerCase() === name)).find((path) => path !== undefined) ?? sorted[0];
  const names = new Set<string>();
  return sorted.map((path) => {
    const base = stem(path);
    const name = names.has(base) ? `${base}-${path.split(".").pop()}` : base;
    names.add(name);
    return {name, aliases: path === preferred && name.toLowerCase() !== "default" ? ["default"] : [], assetPath: path, thumbnailAssetId: null};
  });
}

/** Makes the engine's default match the `default` alias (the CLI only sets the alias). */
export function alignDefault(doc: CharacterDocument): CharacterDocument {
  const marked = defaultAliasIndex(doc);
  if (marked < 0 || marked === defaultIndex(doc)) return doc;
  return setDefault(doc, marked);
}

export async function createCharacter(input: {alias: string; displayName: string; from?: string}): Promise<string> {
  const state = useProject.getState();
  const root = state.root;
  if (!root) throw new Error("no project");
  const target = join(root, `Characters/${input.alias}.pxcharacter`);
  let viaCli = false;
  // A project that is not trusted runs no CLI (lib/project/trust.ts): the character file is written here, as `add character` would.
  if (state.manifestKind === "prismatix.json" && useProject.getState().codeTrust === "trusted") {
    const args = ["add", "character", input.alias, "--name", input.displayName, "--project", root];
    if (input.from) args.push("--from", input.from);
    try {
      const result = await cli.exec(args, {projectRoot: root, timeoutMs: 60_000});
      if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim() || `prismatix add exited with ${result.code}`);
      viaCli = true;
    } catch (error) {
      if ((error as {code?: string}).code !== "no-cli") throw error;
    }
  }
  if (!viaCli) {
    if ((await fs.stat(target)).exists) throw new Error(t(cast, "error.fileExists", {path: `Characters/${input.alias}.pxcharacter`}));
    const files = input.from
      ? state.files.filter((file) => file.kind === "file" && dirname(file.path) === join(root, input.from!) && /\.(?:png|webp|jpe?g|pxportrait)$/iu.test(file.path))
        .map((file) => state.rel(file.path))
      : [];
    const doc: CharacterDocument = {format: "PrismatiXCharacter", schemaRevision: 1, revision: 1, displayName: input.displayName,
      aliases: [input.alias], expressions: expressionsFromFiles(files)};
    await fs.mkdir(dirname(target));
    await fs.write(target, formatCharacter(alignDefault(doc)));
    await registerCharacter(target, doc);
  } else {
    await useProject.getState().reload();
    const text = await fs.read(target).catch(() => null);
    const parsed = text ? parseCharacter(text).doc : null;
    if (parsed && alignDefault(parsed) !== parsed) await fs.write(target, formatCharacter(alignDefault(parsed)));
  }
  await useProject.getState().reload();
  return target;
}

export async function duplicateCharacter(info: CharacterInfo): Promise<string | null> {
  const project = useProject.getState();
  const root = project.root;
  if (!root || !info.doc) return null;
  const taken = new Set(project.characters.flatMap((character) => [...(character.doc?.aliases ?? [character.alias]), character.displayName]));
  const base = isIdentifier(`${info.alias}-copy`) ? `${info.alias}-copy` : "character-copy";
  const alias = uniqueKey(base, taken);
  let target = join(dirname(info.path), `${alias}.pxcharacter`);
  for (let counter = 2; (await fs.stat(target)).exists; counter += 1) target = join(dirname(info.path), `${alias}-${counter}.pxcharacter`);
  const copy = structuredClone(info.doc);
  delete copy.id;
  copy.aliases = [alias];
  copy.displayName = uniqueKey(t(cast, "copyName", {name: info.doc.displayName}), taken);
  if (copy.displayNames) copy.displayNames = Object.fromEntries(Object.entries(copy.displayNames).map(([locale, name]) => [locale, t(cast, "copyName", {name})]));
  copy.expressions = copy.expressions.map((expression) => {
    const next = {...expression};
    delete next.id;
    return next;
  });
  if (typeof copy.defaultExpressionId === "string" && /^[0-9a-f-]{36}$/iu.test(copy.defaultExpressionId)) {
    const index = defaultIndex(info.doc);
    delete copy.defaultExpressionId;
    if (index > 0) Object.assign(copy, setDefault(copy, index));
  }
  await fs.write(target, formatCharacter(copy));
  await registerCharacter(target, copy);
  return target;
}

/** Moves a character file to the project trash, unregisters it, and offers Undo. */
export async function deleteCharacter(info: CharacterInfo, onRestored?: (path: string) => void) {
  const project = useProject.getState();
  const root = project.root;
  if (!root) return;
  await project.saveAll();
  const entry = manifestEntry(info.path);
  const position = entry ? (project.manifest?.characters ?? []).indexOf(entry) : -1;
  const {trashed} = await fs.trash(info.path, root);
  useProject.setState((state) => {
    const documents = {...state.documents};
    delete documents[info.path];
    return {documents};
  });
  if (entry) await project.updateManifest((manifest) => ({...manifest, characters: (manifest.characters ?? []).filter((item) => item.source !== entry.source)}));
  else await project.reload();
  toast(t(cast, "toast.characterDeleted", {name: info.displayName}), {
    action: {
      label: t(cast, "action.undo"),
      onClick: () => void (async () => {
        await fs.restore(trashed, info.path);
        if (entry) {
          await useProject.getState().updateManifest((manifest) => {
            const characters = [...(manifest.characters ?? [])];
            characters.splice(Math.min(position, characters.length), 0, entry);
            return {...manifest, characters};
          });
        } else await useProject.getState().reload();
        onRestored?.(info.path);
      })(),
    },
  });
}

/** Rewrites Story references for a rename; returns the number of changed places. */
export async function applyRename(rename: Rename): Promise<number> {
  const project = useProject.getState();
  let total = 0;
  for (const scene of project.scenes) {
    for (const path of new Set(Object.values(scene.sources))) {
      const text = await project.loadText(path).catch(() => null);
      if (text === null) continue;
      const result = renameInStory(path, text, rename);
      if (result.count === 0) continue;
      total += result.count;
      writeText(path, result.text);
    }
  }
  return total;
}

/** Name and alias guesses for files about to become expressions. */
export function isDefaultFile(path: string) {
  return isDefaultStem(stem(path));
}
