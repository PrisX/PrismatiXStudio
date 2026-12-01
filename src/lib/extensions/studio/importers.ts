// Importers: an extension's item in Assets' import menu. The user picks a
// folder (or files); Studio lists it and hands the listing to the extension's
// Studio side, which answers with a plan: the project folder to create and
// which picked files go where in it. Studio checks the plan (import-plan.ts), shows it,
// and copies the files itself after the user confirms, so a Studio side
// without project.write can import, and never writes anything unseen.

import {fs} from "@/lib/host/bridge";
import {checkTargets, folderName, importLimits, type ImportPlan, type ImportSource} from "./import-plan.ts";
import {StudioCallError} from "./paths.ts";
import {assertInsideOnDisk} from "./calls.ts";

export * from "./import-plan.ts";

/** Every file under a picked folder (or the picked files of one folder), relative to it. */
export async function listSource(picked: {directory: string} | {files: string[]}): Promise<ImportSource> {
  if ("directory" in picked) {
    const base = picked.directory.replaceAll("\\", "/").replace(/\/+$/u, "");
    const entries = await fs.list(base, {recursive: true, hidden: true});
    const files = entries.filter((entry) => entry.kind === "file").map((entry) => ({path: entry.path.replaceAll("\\", "/").slice(base.length + 1), size: entry.size}));
    if (files.length > importLimits.files) throw new StudioCallError(`The folder holds more than ${importLimits.files} files`);
    return {name: folderName(base), base, files: files.sort((a, b) => a.path.localeCompare(b.path, "en"))};
  }
  const paths = picked.files.map((path) => path.replaceAll("\\", "/"));
  const base = paths[0]?.slice(0, paths[0].lastIndexOf("/")) ?? "";
  if (paths.some((path) => path.slice(0, path.lastIndexOf("/")) !== base)) throw new StudioCallError("Pick files from one folder");
  const files = await Promise.all(paths.map(async (path) => ({path: path.slice(base.length + 1), size: (await fs.stat(path)).size ?? 0})));
  return {name: "", base, files};
}

/** Copies the plan's files into the project; refuses a folder that already exists. */
export async function copyPlan(root: string, source: ImportSource, plan: ImportPlan, progress?: (done: number, total: number) => void) {
  checkTargets(plan.folder, plan.files);
  const base = root.replaceAll("\\", "/").replace(/\/+$/u, "");
  const target = `${base}/${plan.folder}`;
  if ((await fs.stat(target)).exists) throw new StudioCallError(`${plan.folder} already exists`);
  // A folder on the way that is a link out of the project is refused (calls.ts).
  await assertInsideOnDisk(base, target);
  let done = 0;
  // fs.copy creates the folders on the way.
  for (const file of plan.files) {
    await fs.copy(`${source.base}/${file.from}`, `${target}/${file.to}`);
    progress?.(++done, plan.files.length);
  }
  return target;
}
