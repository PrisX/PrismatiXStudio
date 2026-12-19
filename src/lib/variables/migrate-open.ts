import {toast} from "sonner";
import {fs} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {variables as messages} from "@/lib/i18n/messages/variables";
import {historyStep, recordDiskChange, undoLatest} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {legacyFiles, migrateProject, needsMigration} from "./migrate";

// When a project made with the Studio's story-data extension opens, it moves
// onto the engine's own variable features (migrate.ts) in one undo step, and
// the author is told in one line with an Undo button. A project that cannot
// be read is left as it is: its extension keeps working.

const scope = "project";

export async function migrateOnOpen(root: string): Promise<boolean> {
  const store = useProject.getState();
  if (store.root !== root || !store.manifestPath) return false;
  const existing = (await Promise.all(legacyFiles.map(async (file) => ((await fs.stat(`${root}/${file}`).catch(() => null))?.exists ? file : null))))
    .filter((file): file is string => file !== null);
  if (!needsMigration(store.manifest, existing)) return false;
  const relative = (path: string) => path.slice(root.length + 1);
  const files = store.files.filter((file) => file.kind === "file" && file.path.startsWith(`${root}/`));
  const storyPaths = files.filter((file) => file.path.endsWith(".pxstory")).map((file) => file.path);
  const screenPaths = files.filter((file) => file.path.endsWith(".studio.json")).map((file) => file.path);
  const gameRel = (store.manifest?.gameCatalog ?? "Content/game.pxgame").replace(/^\.?\/+/u, "");
  const read = async (path: string) => useProject.getState().documents[path]?.text ?? await useProject.getState().loadText(path).catch(() => null);
  const manifestText = await read(store.manifestPath);
  if (manifestText === null) return false;
  const texts = async (paths: string[]) => (await Promise.all(paths.map(async (path) => ({path: relative(path), text: await read(path)}))))
    .filter((entry): entry is {path: string; text: string} => entry.text !== null);
  let result;
  try {
    result = migrateProject({
      manifest: manifestText, stories: await texts(storyPaths), screens: await texts(screenPaths),
      game: {path: gameRel, text: await read(`${root}/${gameRel}`)}, legacy: existing,
    });
  } catch (error) {
    console.warn("story-data migration skipped", error);
    return false;
  }
  if (useProject.getState().root !== root) return false;
  const label = t(messages, "migrate.done");
  await historyStep(scope, label, async () => {
    const state = useProject.getState();
    for (const file of result.files) {
      const path = `${root}/${file.path}`;
      if (file.text !== null) {
        if (!state.documents[path]) await state.loadText(path).catch(() => undefined);
        useProject.getState().setText(path, file.text, {immediate: true});
        continue;
      }
      const before = await read(path);
      useProject.getState().forget(path);
      await fs.trash(path, root).catch(() => undefined);
      await recordDiskChange(path, before);
    }
  });
  await useProject.getState().saveAll();
  await useProject.getState().reload();
  // It stays until the author closes it or undoes: a project opened for the first time asks to be trusted first, and Undo is not reachable behind that.
  toast(label, {id: "story-data-migration", duration: Infinity, closeButton: true, action: {label: t(messages, "migrate.undo"), onClick: () => void undoLatest(scope, label)}});
  return true;
}
