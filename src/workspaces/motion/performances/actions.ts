import {toast} from "sonner";
import {fs} from "@/lib/host/bridge";
import {t, translate, useLocale, type Locale} from "@/lib/i18n";
import {motion} from "@/lib/i18n/messages/motion";
import {addFileAction, historyStep, undoLatest} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import {
  performanceDocument, performanceFilePath, performanceLabel, performanceLanguages, usePerformances, type Performance, type Words,
} from "@/lib/story/performances";
import {motionHistory} from "../history";
import {useMotionUi} from "../state";
import {
  duplicatePerformance, emptyPerformance, fileKey, normalizeRel, takenNames, withoutPerformanceRegistered, withPerformanceRegistered,
} from "./model";
import {usePerformanceEditor} from "./store";

// Making and removing project performances, each one step of the Motion
// history: the .pxperform file and its line in prismatix.json
// `storyPerformances` come and go together.

/** A message in each of the four languages a performance is named in (they are the interface's languages). */
export function fourLanguages(key: keyof typeof motion.zh): Words {
  return Object.fromEntries(performanceLanguages.map((language) => [language, translate(motion, language as Locale, key)]));
}

/** A file path no file has yet: Story/Performances/<name>.pxperform, else with -2, -3… */
function freeFile(name: string): string {
  const {files, abs} = useProject.getState();
  const taken = new Set(files.map((file) => file.path.replace(/\\/gu, "/").toLowerCase()));
  const listed = new Set((useProject.getState().manifest?.storyPerformances ?? []).map((item) => normalizeRel(item).toLowerCase()));
  let rel = performanceFilePath(name);
  for (let index = 2; taken.has(abs(rel).replace(/\\/gu, "/").toLowerCase()) || listed.has(rel.toLowerCase()); index += 1) rel = performanceFilePath(`${name}-${index}`);
  return rel;
}

/** Writes a new project performance and lists it; opens it. */
export async function createPerformance(performance: Performance, label: string): Promise<string | null> {
  const store = useProject.getState();
  if (!store.root || !store.manifest) return null;
  const rel = freeFile(performance.name);
  const path = store.abs(rel);
  await historyStep(motionHistory, label, async () => {
    await useProject.getState().writeJson(path, performanceDocument(performance));
    await useProject.getState().updateManifest((manifest) => withPerformanceRegistered(manifest, rel));
  });
  void usePerformances.getState().load(true);
  useMotionUi.getState().openPerformance(fileKey(rel));
  toast.success(label, {action: {label: t(motion, "action.undo"), onClick: () => undoLatest(motionHistory, label)}});
  return rel;
}

const locale = () => useLocale.getState().locale;

/** A project copy of any performance, stock or project. */
export function duplicate(source: Performance, all: readonly Performance[]) {
  const copy = duplicatePerformance(source, takenNames(all), fourLanguages("perf.copySuffix"));
  return createPerformance(copy, t(motion, "perf.duplicated", {name: performanceLabel(copy, locale())}));
}

/** A new performance from nothing (one white flash to start from). */
export function createEmpty(all: readonly Performance[]) {
  const labels = fourLanguages("perf.newLabel");
  const taken = takenNames(all);
  let name = "performance";
  for (let index = 2; taken.has(name); index += 1) name = `performance-${index}`;
  const fresh = emptyPerformance(name, labels);
  return createPerformance(fresh, t(motion, "perf.created", {name: performanceLabel(fresh, locale())}));
}

/** Moves a project performance's file to the project trash and takes it off the list (one undo step). */
export async function removePerformance(rel: string, label: string) {
  const store = useProject.getState();
  const root = store.root;
  if (!root) return;
  const path = store.abs(rel);
  await store.saveAll();
  const exists = (await fs.stat(path).catch(() => ({exists: false}))).exists;
  await historyStep(motionHistory, label, async () => {
    await useProject.getState().updateManifest((manifest) => withoutPerformanceRegistered(manifest, rel));
    if (!exists) return;
    let {trashed} = await fs.trash(path, root);
    useProject.getState().forget(path);
    addFileAction({
      undo: () => fs.restore(trashed, path),
      redo: async () => {
        useProject.getState().forget(path);
        trashed = (await fs.trash(path, root)).trashed;
      },
    });
  });
  if (usePerformanceEditor.getState().path === path) usePerformanceEditor.getState().close();
  if (useMotionUi.getState().performance === fileKey(rel)) useMotionUi.getState().openPerformance(null);
  await useProject.getState().refreshFiles();
  void usePerformances.getState().load(true);
  recheckPerformanceProblems();
  toast(label, {action: {label: t(motion, "action.undo"), onClick: () => undoLatest(motionHistory, label)}});
}

/**
 * The last project check found a problem in a performance file or the list
 * of them: check again, so a file just taken off the list or fixed does not
 * stay listed under Problems.
 */
export function recheckPerformanceProblems() {
  const {diagnostics, validation, validate} = useProject.getState();
  if (validation.state !== "done") return;
  if (diagnostics.some((item) => /\.pxperform$/iu.test(item.file ?? "") || /storyPerformances/u.test(item.message ?? ""))) void validate();
}

/** Takes a file that is not there off prismatix.json's list. */
export async function unlistPerformance(rel: string, label: string) {
  await historyStep(motionHistory, label, () => useProject.getState().updateManifest((manifest) => withoutPerformanceRegistered(manifest, rel)));
  void usePerformances.getState().load(true);
  recheckPerformanceProblems();
}
