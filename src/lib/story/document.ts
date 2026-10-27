import {useCallback, useEffect, useMemo, useState} from "react";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {useProject} from "@/lib/project/store";
import type {StoryBlock, StoryDocumentModel} from "./model";
import {parseStoryText, serializeStory} from "./parse";
import {storyFacts, type StoryFacts} from "./analyze";

// A Story file as blocks. Edits replace the block list; the text is written
// back through the project store (autosave), so every other view of the same
// file (source mode, Flow, external editors) stays in sync.

export interface StoryDocumentHandle {
  loading: boolean;
  error: string | null;
  text: string | null;
  model: StoryDocumentModel | null;
  facts: StoryFacts | null;
  /** Replace the blocks; the file is re-serialised and saved. */
  setBlocks(blocks: StoryBlock[]): void;
  /** Replace the whole text (source mode). */
  setText(text: string): void;
}

export function useStoryDocument(path: string | null | undefined): StoryDocumentHandle {
  // The text alone: saving flips flags on the document twice per save.
  const text = useProject((state) => (path ? state.documents[path]?.text ?? null : null));
  const loadText = useProject((state) => state.loadText);
  const setProjectText = useProject((state) => state.setText);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) return;
    setError(null);
    loadText(path).catch((failure: Error) => setError(failure.message));
  }, [path, loadText]);

  const parsed = useMemo(() => (path && text !== null ? storyFacts(path, text) : null), [path, text]);

  const setBlocks = useCallback((blocks: StoryBlock[]) => {
    if (!path || !parsed) return;
    const next = serializeStory({...parsed.model, blocks});
    setProjectText(path, next);
  }, [path, parsed, setProjectText]);

  const setText = useCallback((next: string) => {
    if (path) setProjectText(path, next);
  }, [path, setProjectText]);

  return {
    loading: !!path && text === null && error === null,
    error,
    text,
    model: parsed?.model ?? null,
    facts: parsed?.facts ?? null,
    setBlocks,
    setText,
  };
}

/** Reads every scene's Story (for Flow and project-wide search). */
export function useAllStories(): {path: string; sceneId: string; text: string | null}[] {
  const scenes = useProject((state) => state.scenes);
  const paths = useMemo(() => scenes.map((scene) => scene.path), [scenes]);
  const texts = useDocumentTexts(paths);
  const loadText = useProject((state) => state.loadText);
  useEffect(() => {
    for (const scene of scenes) if (scene.path) void loadText(scene.path).catch(() => undefined);
  }, [scenes, loadText]);
  return useMemo(() => scenes.map((scene, at) => ({path: scene.path, sceneId: scene.id, text: texts[at] ?? null})), [scenes, texts]);
}

export {parseStoryText, serializeStory};
