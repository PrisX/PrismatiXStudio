import {useMemo} from "react";
import {create} from "zustand";
import {useProject} from "@/lib/project/store";
import type {StudioDocument} from "@/lib/screens/model";
import {readAnimations, screenClips, splashEntryFor, splashNames, type PlaybackContext, type ScreenClips} from "@/lib/screens/screen-motion";

// How the open screen is played (a startup screen or not) and which of its
// clips the Player plays by itself, for the Inspector, the per-control notes,
// the timeline and the canvas preview.

/** The screen's playback context from the project's settings. */
export function usePlaybackContext(sources: string[]): PlaybackContext {
  const settings = useProject((state) => state.manifest?.settings) as Record<string, unknown> | undefined;
  const key = sources.join("|");
  return useMemo(() => {
    const found = splashEntryFor(settings, sources);
    return found ? {splash: splashNames(found.entry)} : {};
  }, [settings, key]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useScreenClips(doc: StudioDocument | null, context: PlaybackContext): ScreenClips {
  return useMemo(() => screenClips(doc ? readAnimations(doc) : null, context), [doc?.scene.extra?.animations, context]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A request to bring the Inspector's screen animation section into view. */
export const useScreenAnimationFocus = create<{nonce: number; focus(): void}>((set, get) => ({
  nonce: 0,
  focus: () => set({nonce: get().nonce + 1}),
}));
