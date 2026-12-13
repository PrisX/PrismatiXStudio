import {useMemo} from "react";
import {call} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {storyDataManifest} from "./runtime";
import {readCatalogue, readVariableMeta, withCatalogue, withRenamedMeta, withVariableMeta, type CatalogueItem, type VariableMeta} from "./meta";

// The open project's variable meta and item catalogue (prismatix.json
// settings, meta.ts), and saving them: every change has the bridge write the
// story-data runtime again (bridge/story-data.ts) so Play shows it.

/** The project's variable meta and item catalogue, from prismatix.json. */
export function useStoryData() {
  const settings = useProject((state) => state.manifest?.settings);
  return useMemo(() => ({meta: readVariableMeta(settings), items: readCatalogue(settings)}), [settings]);
}

/** Saves one variable's meta (and has the runtime written again). */
export async function saveVariableMeta(name: string, meta: VariableMeta | null, renamedFrom?: string) {
  await useProject.getState().updateManifest((manifest) => {
    const base = renamedFrom ? withRenamedMeta(manifest.settings, renamedFrom, name) : manifest.settings;
    return {...manifest, settings: withVariableMeta(base, name, meta)};
  });
  syncStoryData();
}

/** Has the bridge write the story-data runtime now (`force`: even before anything uses it). */
export function syncStoryData(force = false) {
  const root = useProject.getState().root;
  if (!root) return;
  void call<{used: boolean; unlisted?: boolean}>("storyData.sync", {projectRoot: root, force}).then((result) => {
    // Listed through the project store, so a change of prismatix.json under way is never overwritten.
    if (result.unlisted) void useProject.getState().updateManifest((manifest) => ({...manifest, extensions: [...new Set([...(manifest.extensions ?? []), storyDataManifest])]}));
  }).catch(() => undefined);
}


/**
 * Saves the item catalogue: the new list, or a change applied to the one
 * the project holds when it is written (two quick edits never undo each other).
 */
export async function saveCatalogue(items: readonly CatalogueItem[] | ((current: CatalogueItem[]) => CatalogueItem[])) {
  await useProject.getState().updateManifest((manifest) => ({
    ...manifest, settings: withCatalogue(manifest.settings, typeof items === "function" ? items(readCatalogue(manifest.settings)) : items),
  }));
  syncStoryData();
}
