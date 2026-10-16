import {useCallback, useEffect, useMemo, useState} from "react";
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
  const document = useProject((state) => (path ? state.documents[path] : undefined));
  const loadText = useProject((state) => state.loadText);
  const setProjectText = useProject((state) => state.setText);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) return;
    setError(null);
    loadText(path).catch((failure: Error) => setError(failure.message));
  }, [path, loadText]);

  const text = document?.text ?? null;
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
  const documents = useProject((state) => state.documents);
  const loadText = useProject((state) => state.loadText);
  useEffect(() => {
    for (const scene of scenes) if (scene.path) void loadText(scene.path).catch(() => undefined);
  }, [scenes, loadText]);
  return scenes.map((scene) => ({path: scene.path, sceneId: scene.id, text: documents[scene.path]?.text ?? null}));
}

export {parseStoryText, serializeStory};
