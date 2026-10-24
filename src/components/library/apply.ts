import {toast} from "sonner";
import {fs} from "@/lib/host/bridge";
import {translate, useLocale} from "@/lib/i18n";
import {library as messages} from "@/lib/i18n/messages/library";
import {useNav, type WorkspaceId} from "@/lib/nav";
import {addFileAction, historyStep, undoEdit, undoLatest} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {
  assetsFor, libraryContext, resolvePlan, uniqueIn, type LibraryItem, type ResolvedPlan,
} from "@/lib/library/catalog";
import {allNames, insertNodes, uniqueName, type StudioNode} from "@/lib/screens/model";
import {useScreenEditor} from "@/lib/screens/editor";
import {writeStudioScreen} from "@/lib/screens/project";
import {playerName} from "@/lib/screens/player-names";
import {boundStory, insertSnippet, undo as undoStory} from "@/workspaces/story/controller";
import {libraryAssetBlob} from "./assets";

// Adding a library item to the open project: the plan resolved against the
// project's files, written through the project store (so autosave and undo
// see it) as one undo step of `scope`, then announced with Undo and Open.

type Key = keyof typeof messages.zh;
const t = (key: Key, values?: Record<string, string | number>) => translate(messages, useLocale.getState().locale, key, values);

export const itemName = (item: LibraryItem) => (useLocale.getState().locale === "en" ? item.name.en : item.name.zh);

/** The workspace whose Undo takes the item back, unless the caller names one. */
function homeScope(item: LibraryItem): string {
  if (item.kind === "settings") return "project";
  if (item.category === "transitions") return "motion";
  return "screens";
}

function homeWorkspace(item: LibraryItem): WorkspaceId {
  if (item.kind === "snippet") return "story";
  if (item.kind === "settings") return "project";
  return "screens";
}

/** The project's character aliases, for snippets that act on a character. */
function characterAliases(): string[] {
  return useProject.getState().characters.map((character) => character.alias).filter(Boolean);
}

export function currentContext() {
  const manifest = useProject.getState().manifest;
  return manifest ? libraryContext(manifest, characterAliases()) : null;
}

/** Why the item cannot be added right now (no project, no open screen...), or null. */
export function blocked(item: LibraryItem): string | null {
  const context = currentContext();
  if (!context) return t("noProject");
  const reason = item.unavailable?.(context);
  if (reason) return useLocale.getState().locale === "en" ? reason.en : reason.zh;
  if (item.kind === "piece") {
    const editor = useScreenEditor.getState();
    if (useNav.getState().workspace !== "screens" || !editor.doc || !editor.editable) return t("piece.needsScreen");
    const names = new Set(allNames(editor.doc.nodes));
    const reserved = (nodes: StudioNode[]): string | undefined => {
      for (const node of nodes) {
        const name = typeof node.props.name === "string" ? node.props.name : "";
        if (names.has(name) && (playerName(undefined, name) || ["TextInput", "ChoiceList", "Speaker", "ConfirmDialog", "TextInputPanel"].includes(name))) return name;
        const inner = reserved(node.children);
        if (inner) return inner;
      }
      return undefined;
    };
    const clash = reserved(item.plan(context).piece ?? []);
    if (clash) return t("piece.exists", {name: clash});
  }
  if (item.kind === "snippet" && !liveStory()) return t("snippet.needsStory");
  return null;
}

/** The Story editor's scene, when its text is the project's current text. */
function liveStory(): {path: string; text: string} | null {
  const story = boundStory();
  if (!story) return null;
  const current = useProject.getState().documents[story.path]?.text;
  return current === story.text ? story : null;
}

/** The plan for this project, as the Library preview describes it. */
export function previewPlan(item: LibraryItem): ResolvedPlan | null {
  const context = currentContext();
  const store = useProject.getState();
  if (!context || !store.root) return null;
  const root = store.root;
  const present = new Set(store.files.map((file) => file.path));
  return resolvePlan(item.plan(context), context.manifest, (rel) => present.has(`${root}/${rel}`) || store.documents[`${root}/${rel}`] !== undefined);
}

/**
 * Adds the item to the project. Returns true when something was added.
 * `scope`: the edit history the step is recorded in (default: the item's
 * own workspace, Screens for screens).
 */
export async function addLibraryItem(item: LibraryItem, options: {scope?: string} = {}): Promise<boolean> {
  const reason = blocked(item);
  if (reason) {
    toast.error(reason, {id: "library"});
    if (item.kind === "snippet") useNav.getState().go("story");
    return false;
  }
  const name = itemName(item);
  try {
    if (item.kind === "piece") return await insertPiece(item, name);
    const plan = previewPlan(item)!;
    const scope = options.scope ?? homeScope(item);
    const label = t("history", {name});
    const store = useProject.getState();
    const root = store.root!;
    const abs = (rel: string) => `${root}/${rel}`;
    let wroteFiles = false;
    await store.saveAll();
    await historyStep(scope, label, async () => {
      for (const screen of plan.screens) writeStudioScreen(abs(screen.studioPath), screen.doc, {immediate: true});
      for (const file of plan.texts) store.setText(abs(file.path), file.text, {immediate: true});
      if (plan.assets.length > 0) {
        const files = await Promise.all(plan.assets.map(async (asset) => ({path: abs(asset.to), data: await libraryAssetBlob(asset.key)})));
        await fs.writeBytesMany(files);
        addFileAction({
          async undo() {
            for (const file of files) await fs.trash(file.path, root).catch(() => undefined);
          },
          async redo() {
            await fs.writeBytesMany(files);
          },
        });
      }
      await useProject.getState().saveAll();
      wroteFiles = plan.screens.length + plan.texts.length + plan.assets.length > 0;
      const before = JSON.stringify(useProject.getState().manifest);
      const next = plan.manifest(useProject.getState().manifest!);
      if (JSON.stringify(next) !== before) await useProject.getState().updateManifest(() => next);
      else if (wroteFiles) await useProject.getState().refreshFiles();
    });
    let snippetPath: string | null = null;
    if (plan.snippet) {
      const story = liveStory();
      snippetPath = story ? insertSnippet(plan.snippet(uniqueIn(story.text)).lines) : null;
    }
    announce(item, name, scope, label, snippetPath !== null, wroteFiles || item.kind === "settings");
    return true;
  } catch (error) {
    toast.error(t("failed", {name, message: error instanceof Error ? error.message : String(error)}), {id: "library"});
    return false;
  }
}

/** Copies the library art and fonts `nodes` use into the project; files already there are kept. */
export async function copyLibraryAssets(nodes: readonly StudioNode[]): Promise<void> {
  const store = useProject.getState();
  const root = store.root;
  if (!root) return;
  const present = new Set(store.files.map((file) => file.path));
  const assets = assetsFor(nodes).filter((asset) => !present.has(`${root}/${asset.to}`));
  if (assets.length === 0) return;
  await fs.writeBytesMany(await Promise.all(assets.map(async (asset) => ({path: `${root}/${asset.to}`, data: await libraryAssetBlob(asset.key)}))));
  await useProject.getState().refreshFiles();
}

async function insertPiece(item: LibraryItem, name: string): Promise<boolean> {
  const context = currentContext()!;
  // The part's art and fonts go into the project first (files already there are kept).
  const plan = previewPlan(item);
  const projectRoot = useProject.getState().root;
  if (plan && projectRoot && plan.assets.length > 0) {
    await fs.writeBytesMany(await Promise.all(plan.assets.map(async (asset) => ({path: `${projectRoot}/${asset.to}`, data: await libraryAssetBlob(asset.key)}))));
    await useProject.getState().refreshFiles();
  }
  const editor = useScreenEditor.getState();
  const doc = editor.doc!;
  const taken = allNames(doc.nodes);
  const pieces = (item.plan(context).piece ?? []).map((piece) => {
    const base = typeof piece.props.name === "string" ? piece.props.name : piece.type;
    const unique = uniqueName(base, taken);
    taken.push(unique);
    return {...piece, props: {...piece.props, name: unique}};
  });
  // Into the screen's root group when it has one, else at the top level.
  const root = doc.nodes.length === 1 && doc.nodes[0]!.type === "Group" ? doc.nodes[0]!.id : null;
  editor.update((current) => ({...current, nodes: insertNodes(current.nodes, root, pieces)}), {select: pieces.map((piece) => piece.id)});
  toast.success(t("added", {name}), {id: "library", action: {label: t("added.undo"), onClick: () => useScreenEditor.getState().undo()}});
  return true;
}

function announce(item: LibraryItem, name: string, scope: string, label: string, storyEdited: boolean, recorded: boolean) {
  const workspace = homeWorkspace(item);
  toast.success(t("added", {name}), {
    id: "library",
    description: undefined,
    action: {
      label: t("added.undo"),
      onClick: () => {
        if (storyEdited) undoStory();
        if (recorded) {
          if (storyEdited) void undoEdit(scope);
          else undoLatest(scope, label);
        }
      },
    },
    cancel: useNav.getState().workspace === workspace ? undefined : {label: t("added.open"), onClick: () => useNav.getState().go(workspace)},
  });
}
