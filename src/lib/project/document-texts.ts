import {useShallow} from "zustand/react/shallow";
import {useProject} from "./store";

// Narrow reads of the open documents. Every keystroke replaces the store's
// `documents` object (and saving flips flags on it twice more), so a view
// that subscribes to the whole map renders again for every key typed in any
// file. These select only what a view shows, compared shallowly: typing in
// one scene renders only the views that show that scene's text.

/** The texts of `paths`, in order (null: not loaded); a new array only when one of them changes. */
export function useDocumentTexts(paths: readonly string[]): (string | null)[] {
  return useProject(useShallow((state) => paths.map((path) => state.documents[path]?.text ?? null)));
}

/** Whether any document is being saved, and how many have unsaved changes. */
export function useDocumentStatus(): {saving: boolean; unsaved: number} {
  return useProject(useShallow((state) => {
    let saving = false;
    let unsaved = 0;
    for (const path in state.documents) {
      const document = state.documents[path]!;
      if (document.saving) saving = true;
      if (document.text !== document.saved) unsaved += 1;
    }
    return {saving, unsaved};
  }));
}

/** The open documents whose path passes `filter`, as path -> text; a new object only when one of those texts changes. */
export function useDocumentTextsWhere(filter: (path: string) => boolean): Record<string, string> {
  return useProject(useShallow((state) => {
    const texts: Record<string, string> = {};
    for (const path in state.documents) if (filter(path)) texts[path] = state.documents[path]!.text;
    return texts;
  }));
}
