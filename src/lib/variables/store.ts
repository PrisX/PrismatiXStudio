import {useMemo} from "react";
import {call} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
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
  if (root) void call("storyData.sync", {projectRoot: root, force}).catch(() => undefined);
}


/** Saves the item catalogue. */
export async function saveCatalogue(items: readonly CatalogueItem[]) {
  await useProject.getState().updateManifest((manifest) => ({...manifest, settings: withCatalogue(manifest.settings, items)}));
  syncStoryData();
}
