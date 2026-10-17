import {fs} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {sceneMessages} from "@/lib/i18n/messages/scenes";
import {analyzeStory} from "@/lib/story/analyze";
import {parseStoryText} from "@/lib/story/parse";
import {addFileAction, historyStep} from "./history";
import {useProject} from "./store";
import type {StoryIndexDocument} from "./types";

// Deleting a scene (Story navigator, Flow): its Story files in every locale
// and their save-identity sidecars go to the project trash, and it leaves
// the story index. One undo step brings all of it back.

export interface SceneReference {
  sceneId: string;
  title: string;
  path: string;
  line: number;
  kind: "jump" | "call" | "choice" | "next";
  /** Through `scene=next` from the scene before it, rather than by name. */
  viaNext: boolean;
}

export interface SceneDeletionPlan {
  sceneId: string;
  title: string;
  /** Absolute paths that go to the trash. */
  files: string[];
  references: SceneReference[];
  /** The scene the story starts at afterwards, when this one is the entry. */
  nextEntry: {id: string; title: string} | null;
  blocked: "only" | "noIndex" | null;
}

function indexPath(): string {
  const state = useProject.getState();
  return state.abs(state.manifest?.storyIndex ?? "Story/story.pxindex");
}

/** What deleting `sceneId` removes, and what still goes to it. */
export async function planSceneDeletion(sceneId: string): Promise<SceneDeletionPlan> {
  const state = useProject.getState();
  const scene = state.scenes.find((item) => item.id === sceneId);
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const order = state.scenes.map((item) => item.id);
  const sources = [...new Set(Object.values(scene.sources))];
  const existing = new Set(state.files.map((file) => file.path.toLowerCase()));
  const files = [...sources, ...sources.map((path) => `${path}.pxids.json`).filter((path) => existing.has(path.toLowerCase()))];
  const blocked = !state.storyIndex ? "noIndex" : order.length <= 1 ? "only" : null;
  let nextEntry: SceneDeletionPlan["nextEntry"] = null;
  if (state.storyIndex?.entryScene === sceneId) {
    const id = order[order.indexOf(sceneId) + 1] ?? order.find((item) => item !== sceneId);
    const next = state.scenes.find((item) => item.id === id);
    if (next) nextEntry = {id: next.id, title: next.title};
  }

  // Every language's copy of every other scene, as the editor has it.
  const previous = order[order.indexOf(sceneId) - 1];
  const others = state.scenes.filter((item) => item.id !== sceneId).flatMap((item) => [...new Set(Object.values(item.sources))].map((path) => ({scene: item, path})));
  const unloaded = others.filter(({path}) => state.documents[path] === undefined).map(({path}) => path);
  const read = unloaded.length > 0 ? await fs.readMany(unloaded) : {};
  const references: SceneReference[] = [];
  for (const {scene: other, path} of others) {
    const text = state.documents[path]?.text ?? read[path];
    if (!text) continue;
    const viaNextPossible = other.id === previous;
    if (!text.includes(`scene=${sceneId}`) && !(viaNextPossible && text.includes("scene=next"))) continue;
    for (const edge of analyzeStory(parseStoryText(text)).edges) {
      const named = edge.scene === sceneId;
      const viaNext = viaNextPossible && edge.scene === "next";
      if (!named && !viaNext) continue;
      references.push({sceneId: other.id, title: other.title, path, line: edge.line, kind: edge.kind, viaNext});
    }
  }
  return {sceneId, title: scene.title, files, references, nextEntry, blocked};
}

function withoutScene(index: StoryIndexDocument, sceneId: string, entry: string): StoryIndexDocument {
  return {
    ...index,
    entryScene: entry,
    chapters: index.chapters.map((chapter) => ({...chapter, scenes: chapter.scenes.filter((id) => id !== sceneId)})),
    scenes: index.scenes.filter((scene) => scene.id !== sceneId),
  };
}

/**
 * Deletes a scene as one step of `scope`'s history (Ctrl+Z there restores
 * the files and the index). Returns the step's label.
 */
export async function deleteScene(sceneId: string, scope: string): Promise<string> {
  const plan = await planSceneDeletion(sceneId);
  if (plan.blocked) throw new Error(t(sceneMessages, plan.blocked === "only" ? "delete.only" : "delete.noIndex"));
  const state = useProject.getState();
  const root = state.root;
  const index = state.storyIndex;
  if (!root || !index) throw new Error(t(sceneMessages, "delete.noIndex"));
  await state.saveAll();
  const label = t(sceneMessages, "delete.done", {id: sceneId});
  await historyStep(scope, label, async () => {
    await state.writeJson(indexPath(), withoutScene(index, sceneId, plan.nextEntry?.id ?? index.entryScene));
    // A manifest that names its entry scene directly follows the index.
    const entry = state.manifest?.entry as {story?: string} | undefined;
    if (entry?.story === sceneId && plan.nextEntry) {
      await state.updateManifest((manifest) => ({...manifest, entry: {...(manifest.entry as object), story: plan.nextEntry!.id}}));
    }
    for (const file of plan.files) {
      state.forget(file);
      const moved = {trashed: (await fs.trash(file, root)).trashed};
      addFileAction({
        undo: () => fs.restore(moved.trashed, file),
        redo: async () => {
          useProject.getState().forget(file);
          moved.trashed = (await fs.trash(file, root)).trashed;
        },
      });
    }
  });
  await useProject.getState().reload();
  return label;
}

