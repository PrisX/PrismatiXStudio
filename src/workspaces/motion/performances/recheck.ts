import {useProject} from "@/lib/project/store";

// Problems that came from a performance (its file, the list of them, or a
// Story line whose performance's steps are wrong) are checked again when the
// performance changes, so a fixed step or a file taken off the list does not
// stay listed under Problems until something else runs a check.

const fromPerformance = (item: {file?: string; message?: string; details?: unknown; code?: string}) =>
  /\.pxperform$/iu.test(item.file ?? "") || /storyPerformances/u.test(item.message ?? "") ||
  /^PXSTORY145[0-4]$/u.test(item.code ?? "") || /\bperformance\b/u.test(typeof item.details === "string" ? item.details : "");

/** The last project check found a problem that came from a performance: check the project again. */
export function recheckPerformanceProblems() {
  const {diagnostics, validation, validate} = useProject.getState();
  if (validation.state !== "done") return;
  if (diagnostics.some(fromPerformance)) void validate();
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** The same, once edits to the open performance pause (every edit writes its file). */
export function recheckPerformanceProblemsSoon(ms = 1200) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    recheckPerformanceProblems();
  }, ms);
}
