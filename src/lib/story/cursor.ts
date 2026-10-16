import {create} from "zustand";

// Where the author is in the Story: the scene and line the Play button and
// "Play from here" start the Preview at (`prismatix dev --at scene:line`).

interface CursorState {
  /** `scene:line` or `scene:label`, or null when no Story is focused. */
  at: string | null;
  sceneId: string | null;
  line: number | null;
  set(sceneId: string | null, line: number | null): void;
}

export const useStoryCursor = create<CursorState>((set) => ({
  at: null,
  sceneId: null,
  line: null,
  set: (sceneId, line) => set({sceneId, line, at: sceneId ? (line ? `${sceneId}:${line}` : sceneId) : null}),
}));
