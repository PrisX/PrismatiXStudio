import {fs} from "@/lib/host/bridge";
import {untracked} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import type {StoryIndexDocument} from "@/lib/project/types";

// The Story tutorial's practice scene: its own .pxstory, listed in the story
// index so the live check, validation and "play from here" see it like any
// scene. A project without an index gets the one the SDK would assume for
// it (its single scene, `main`) plus the practice scene; removing the
// practice scene takes that index away again. The scene has no
// `; @prismatix-ids` marker, so it needs no identity sidecar, and the
// author's own scenes and sidecars are never written.

export interface Practice {
  /** Absolute path. */
  path: string;
  sceneId: string;
  /** The tutorial wrote the story index; removing the scene removes it too. */
  createdIndex: boolean;
}

function indexPath(): string {
  const state = useProject.getState();
  return state.abs(state.manifest?.storyIndex ?? "Story/story.pxindex");
}

function exists(path: string): boolean {
  const lower = path.toLowerCase();
  return useProject.getState().files.some((file) => file.path.toLowerCase() === lower);
}

/** The practice scene, made now if it is not there. */
export async function ensurePractice(known: Practice | null, title: string, header: string): Promise<Practice> {
  const state = useProject.getState();
  if (known && exists(known.path) && state.scenes.some((scene) => scene.id === known.sceneId)) return known;
  const root = state.root;
  if (!root || !state.manifest) throw new Error("No project is open");
  if (state.manifestKind !== "prismatix.json" && !state.storyIndex) throw new Error("This project has no story index to add a scene to");

  let sceneId = "practice";
  for (let number = 2; state.scenes.some((scene) => scene.id === sceneId) || exists(state.abs(`Story/${sceneId}.pxstory`)); number += 1) sceneId = `practice-${number}`;
  const rel = `Story/${sceneId}.pxstory`;
  const path = state.abs(rel);
  const locale = state.manifest.defaultLocale ?? state.locales[0] ?? "zh-TW";
  const entry = {id: sceneId, title, sources: {[locale]: rel}};

  let createdIndex = false;
  await untracked(async () => {
    await state.saveAll();
    await fs.write(path, `${header}\n\n`);
    const index = state.storyIndex;
    if (index) {
      await state.writeJson(indexPath(), {...index, scenes: [...index.scenes, entry]} satisfies StoryIndexDocument);
    } else {
      // Exactly what the SDK assumes for a project without an index, so the
      // single scene keeps its id and its save identities.
      const main = state.scenes[0];
      const scenes: StoryIndexDocument["scenes"] = main ? [{id: main.id, sources: {[locale]: state.rel(main.path)}}] : [];
      await state.writeJson(indexPath(), {
        format: "PrismatiXStoryIndex", schemaRevision: 1, id: "main", entryScene: main?.id ?? sceneId,
        chapters: main ? [{id: "main", title: state.manifest?.name ?? "main", scenes: [main.id]}] : [],
        scenes: [...scenes, entry],
      } satisfies StoryIndexDocument);
      createdIndex = true;
    }
  });
  await useProject.getState().reload();
  return {path, sceneId, createdIndex};
}

/** Moves the practice scene (and its sidecar, if one appeared) to the project trash and takes it out of the index. */
export async function removePractice(practice: Practice) {
  const state = useProject.getState();
  const root = state.root;
  if (!root) return;
  await untracked(async () => {
    await state.saveAll();
    const index = state.storyIndex;
    if (index) {
      const scenes = index.scenes.filter((scene) => scene.id !== practice.sceneId);
      const chapters = index.chapters.map((chapter) => ({...chapter, scenes: chapter.scenes.filter((id) => id !== practice.sceneId)}));
      const onlyMain = scenes.length <= 1 && scenes.every((scene) => scene.id === "main") && chapters.every((chapter) => chapter.id === "main");
      const path = indexPath();
      if (practice.createdIndex && onlyMain) {
        // The project goes back to a single Story without an index.
        state.forget(path);
        await fs.trash(path, root);
      } else {
        const entryScene = index.entryScene === practice.sceneId ? scenes[0]?.id ?? index.entryScene : index.entryScene;
        await state.writeJson(path, {...index, entryScene, chapters, scenes});
      }
    }
    for (const file of [practice.path, `${practice.path}.pxids.json`]) {
      if (!exists(file)) continue;
      state.forget(file);
      await fs.trash(file, root);
    }
  });
  await useProject.getState().reload();
}
