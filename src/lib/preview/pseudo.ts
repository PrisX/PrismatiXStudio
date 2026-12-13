import {create} from "zustand";

// The pseudo-localised preview (engine `build --pseudo-localize`): the Story
// stage and the Screens engine view draw every line, option and UI string
// accented and about 40% longer, so text that overflows its box, or that the
// game never translates (it stays plain), shows before a translator is paid.
// A view of the Studio only: Play, Ship and every other build stay as they are.

export const usePseudoPreview = create<{on: boolean; toggle(): void}>((set) => ({
  on: false,
  toggle: () => set((state) => ({on: !state.on})),
}));
