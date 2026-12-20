import {toast} from "sonner";
import {call} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {motion} from "@/lib/i18n/messages/motion";
import {loadTexts} from "@/lib/project/load-texts";
import {useProject} from "@/lib/project/store";

// A performance renamed in the editor takes its Story lines with it: every
// `[perform old …]` becomes `[perform new …]`, found by the engine's own
// findStoryPerformanceUses (SDK 0.1.0-rc.5, through the bridge) in every
// Story of the project, unsaved edits included. The editor's undo step for
// the rename runs it back the other way (store.ts).

interface Use {path: string; offset: number; length: number}
type Found = {status: "no-sdk"} | {status: "ok"; uses: Use[]};

/** The Story texts with each use's name replaced, last first; uses whose text no longer reads `from` are left alone. */
export function renamedTexts(texts: Readonly<Record<string, string>>, uses: readonly Use[], from: string, to: string): Record<string, string> {
  const byPath = new Map<string, Use[]>();
  for (const use of uses) byPath.set(use.path, [...(byPath.get(use.path) ?? []), use]);
  const result: Record<string, string> = {};
  for (const [path, found] of byPath) {
    let text = texts[path];
    if (text === undefined) continue;
    for (const use of [...found].sort((a, b) => b.offset - a.offset)) {
      if (text.slice(use.offset, use.offset + use.length).toLowerCase() !== from.toLowerCase()) continue;
      text = text.slice(0, use.offset) + to + text.slice(use.offset + use.length);
    }
    if (text !== texts[path]) result[path] = text;
  }
  return result;
}

let queue: Promise<unknown> = Promise.resolve();

/** Renames every [perform from] in the project's Stories to `to`; resolves with how many lines changed. */
export function renamePerformanceUses(from: string, to: string): Promise<number> {
  const run = async () => {
    const {root, files} = useProject.getState();
    if (!root || from === to) return 0;
    const paths = files.filter((file) => file.path.endsWith(".pxstory")).map((file) => file.path);
    await loadTexts(paths);
    if (useProject.getState().root !== root) return 0;
    const documents = useProject.getState().documents;
    const texts = Object.fromEntries(paths.flatMap((path) => (documents[path] ? [[path, documents[path]!.text]] : [])));
    const found = await call<Found>("story.performanceUses", {projectRoot: root, files: texts, name: from});
    if (found.status !== "ok" || found.uses.length === 0 || useProject.getState().root !== root) return 0;
    // Written only where the text is still what was searched (an edit meanwhile keeps its own words).
    const current = useProject.getState().documents;
    const next = renamedTexts(texts, found.uses.filter((use) => current[use.path]?.text === texts[use.path]), from, to);
    let lines = 0;
    for (const [path, text] of Object.entries(next)) {
      useProject.getState().setText(path, text, {history: false, immediate: true});
      lines += found.uses.filter((use) => use.path === path).length;
    }
    if (lines > 0) toast(t(motion, "perf.renamedUses", {count: lines}), {id: "performance-rename"});
    return lines;
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
