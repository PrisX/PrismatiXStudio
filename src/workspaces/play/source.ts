import {useEffect, useMemo, useState} from "react";
import {loadJson, useProject} from "@/lib/project/store";
import {useAllStories} from "@/lib/story/document";
import {storyFacts} from "@/lib/story/analyze";
import type {StoryboardSource} from "@/lib/play/storyboard";
import type {StoryValue} from "@/lib/play/expression";

/** Every scene of the project, parsed, in reading order, plus catalog variables. */
export function useStoryboardSource(): {source: StoryboardSource; loading: boolean} {
  const stories = useAllStories();
  const scenes = useProject((state) => state.scenes);
  const manifest = useProject((state) => state.manifest);
  const abs = useProject((state) => state.abs);
  const [catalog, setCatalog] = useState<{name: string; value: StoryValue}[]>([]);

  useEffect(() => {
    let cancelled = false;
    const path = manifest?.gameCatalog;
    if (!path) {
      setCatalog([]);
      return;
    }
    void loadJson<{variables?: {name: string; default: StoryValue}[]}>(abs(path)).then((document) => {
      if (!cancelled) setCatalog((document?.variables ?? []).map((variable) => ({name: variable.name, value: variable.default})));
    });
    return () => {
      cancelled = true;
    };
  }, [manifest?.gameCatalog, abs]);

  // Rebuilt only when a Story text or the scene list changes (parsing is cached per text).
  const documents = useProject((state) => state.documents);
  const source = useMemo<StoryboardSource>(() => ({
    scenes: scenes.flatMap((scene) => {
      const text = scene.path ? documents[scene.path]?.text : undefined;
      if (text === undefined) return [];
      return [{id: scene.id, title: scene.title, path: scene.path, model: storyFacts(scene.path, text).model}];
    }),
    variables: catalog,
  }), [documents, scenes, catalog]);

  return {source, loading: stories.some((story) => story.text === null)};
}
