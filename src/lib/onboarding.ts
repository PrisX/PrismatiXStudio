import {useEffect} from "react";
import {create} from "zustand";
import {useHelp} from "@/lib/help";
import {useTutorial} from "@/lib/story/tutorial/store";

// First-run prompts take turns: a new author opening a project would otherwise
// get the tour offer, the Story tutorial offer and the writing keys hint all at
// once. Each prompt says while it wants to show; only the first of those in
// `order` shows, and none while the tour or a tutorial lesson runs. Answering
// or dismissing a prompt (or its surface unmounting) hands the turn on.

export type Prompt =
  /** Dialog: what this version brings, once after an update (components/shell/WhatsNew.tsx). */
  | "whatsNew"
  /** Toast: the workspace shortcuts moved in this release (returning authors). */
  | "modeNotice"
  /** Toast: take the guided tour. */
  | "tour"
  /** Card under the Story scene list: start the Story tutorial. */
  | "storyTutorial"
  /** Line above the Story editor: the two keys that write a scene. */
  | "writeHint";

export const promptOrder: readonly Prompt[] = ["whatsNew", "modeNotice", "tour", "storyTutorial", "writeHint"];

const usePrompts = create<{waiting: readonly Prompt[]}>(() => ({waiting: []}));

/** The prompt whose turn it is among those waiting, or null. */
export function promptTurn(waiting: readonly Prompt[]): Prompt | null {
  return promptOrder.find((prompt) => waiting.includes(prompt)) ?? null;
}

function want(prompt: Prompt) {
  usePrompts.setState((state) => (state.waiting.includes(prompt) ? state : {waiting: [...state.waiting, prompt]}));
}

/** The prompt was answered, dismissed or can no longer show: the next one may. */
export function finishPrompt(prompt: Prompt) {
  usePrompts.setState((state) => (state.waiting.includes(prompt) ? {waiting: state.waiting.filter((item) => item !== prompt)} : state));
}

/**
 * Whether `prompt` may show now. `wants`: it has not been seen or answered
 * yet; while true (and the caller is mounted) it holds its place in line.
 */
export function usePromptTurn(prompt: Prompt, wants: boolean): boolean {
  useEffect(() => {
    if (!wants) return;
    want(prompt);
    return () => finishPrompt(prompt);
  }, [prompt, wants]);
  const turn = usePrompts((state) => promptTurn(state.waiting));
  const touring = useHelp((state) => state.step !== null);
  const lesson = useTutorial((state) => state.open);
  return wants && turn === prompt && !touring && !lesson;
}
