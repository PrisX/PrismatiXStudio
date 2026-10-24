import type {TutorialEvent} from "./checks.ts";

// What the editor tells the Story tutorial about things it cannot see in the
// text: a suggestion list opened with Ctrl+Space, the problem list opened, a
// pick from a list. Cheap when nobody listens.

const listeners = new Set<(event: TutorialEvent) => void>();

export function tutorialEvent(event: TutorialEvent) {
  for (const listener of listeners) listener(event);
}

export function onTutorialEvent(listener: (event: TutorialEvent) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
