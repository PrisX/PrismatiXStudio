import * as React from "react";
import {useLocale} from "@/lib/i18n";
import {useProject} from "@/lib/project/store";
import {wordDiagnostic} from "@/lib/project/diagnostic-wording";
import {
  performanceLabel, readPerformanceDocument, stockPerformances, usePerformances, type Performance, type PerformanceProblem,
} from "@/lib/story/performances";
import {fileKey, normalizeRel, stockKey, type PerformanceKey} from "./model";

// The Performances list: the stock ones first, then the project's files in
// the order prismatix.json lists them. The project's SDK says what each file
// holds and what is wrong with it; each file is also read here, so a file
// the SDK refuses still opens in the editor and its problem shows on its row.

export interface WordedProblem {
  message: string;
  hint?: string;
}

export interface PerformanceEntry {
  key: PerformanceKey;
  name: string;
  /** In the interface language. */
  label: string;
  /** Null: the file is missing or does not read as a performance. */
  performance: Performance | null;
  stock: boolean;
  /** As prismatix.json lists it (a project one). */
  rel?: string;
  /** A project one with a stock one's name (it plays instead of it). */
  replacesStock?: boolean;
  /** A stock one a project file replaces. */
  replaced?: boolean;
  missing?: boolean;
  problems: WordedProblem[];
}

function word(problem: PerformanceProblem, locale: ReturnType<typeof useLocale.getState>["locale"]): WordedProblem {
  const worded = wordDiagnostic({code: problem.code, message: problem.message, hint: problem.hint}, locale);
  if (worded) return {message: worded.message, ...(worded.hint ? {hint: worded.hint} : {})};
  return {message: problem.message ?? problem.code ?? "", ...(typeof problem.hint === "string" ? {hint: problem.hint} : {})};
}

/** Reads the list from the project's SDK again whenever a project file changes (a moment after, as edits save). */
export function usePerformanceList() {
  const revision = useProject((state) => state.revision);
  const root = useProject((state) => state.root);
  React.useEffect(() => {
    const timer = setTimeout(() => void usePerformances.getState().load(), 350);
    return () => clearTimeout(timer);
  }, [revision, root]);
}

export function usePerformanceEntries(): {entries: PerformanceEntry[]; status: ReturnType<typeof usePerformances.getState>["status"]} {
  const locale = useLocale((state) => state.locale);
  const {status, performances, files, problems} = usePerformances();
  const listed = useProject((state) => state.manifest?.storyPerformances);
  const abs = useProject((state) => state.abs);
  const documents = useProject((state) => state.documents);
  const [texts, setTexts] = React.useState<Record<string, string | null>>({});
  const revision = useProject((state) => state.revision);

  // Each listed file's text, as the project store holds it (loaded once; kept current by the store).
  const listKey = (listed ?? []).join("|");
  React.useEffect(() => {
    let alive = true;
    void Promise.all((listed ?? []).map(async (rel) => {
      const path = abs(normalizeRel(rel));
      const text = await useProject.getState().loadText(path).catch(() => null);
      return [normalizeRel(rel), text] as const;
    })).then((pairs) => alive && setTexts(Object.fromEntries(pairs)));
    return () => {
      alive = false;
    };
  }, [listKey, abs, revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = React.useMemo(() => {
    const sdkReady = status === "ready";
    const projectRels = new Set((listed ?? []).map(normalizeRel));
    const stockFromSdk = sdkReady ? performances.filter((item) => !item.origin) : [];
    const stock = [...stockFromSdk, ...stockPerformances.filter((item) => !stockFromSdk.some((known) => known.name === item.name))];
    const projectNames = new Set<string>();
    const project: PerformanceEntry[] = [...projectRels].map((rel) => {
      const fromSdk = sdkReady ? performances.find((item) => item.origin && normalizeRel(item.origin) === rel) : undefined;
      const text = documents[abs(rel)]?.text ?? texts[rel];
      const local = text ? readPerformanceDocument(text, rel) : null;
      const performance = fromSdk ?? local;
      const missing = sdkReady ? files.some((file) => normalizeRel(file.path) === rel && !file.exists) : text === null;
      const own = problems.filter((problem) => problem.path !== undefined && normalizeRel(problem.path) === rel).map((problem) => word(problem, locale));
      if (performance) projectNames.add(performance.name);
      const stem = rel.split("/").pop()!.replace(/\.pxperform$/u, "");
      return {
        key: fileKey(rel), name: performance?.name ?? stem, label: performance ? performanceLabel(performance, locale) : stem,
        performance, stock: false, rel, missing, problems: own,
        replacesStock: performance ? stockPerformances.some((item) => item.name === performance.name) || stockFromSdk.some((item) => item.name === performance.name) : false,
      };
    });
    const stockEntries: PerformanceEntry[] = stock.map((performance) => ({
      key: stockKey(performance.name), name: performance.name, label: performanceLabel(performance, locale), performance, stock: true, problems: [],
      replaced: projectNames.has(performance.name),
    }));
    return [...stockEntries, ...project];
  }, [status, performances, files, problems, listed, documents, texts, abs, locale]);
  return {entries, status};
}

/** The entry a key names: a `name:` key is the project one by that name, else the stock one. */
export function findEntry(entries: readonly PerformanceEntry[], key: string | null): PerformanceEntry | undefined {
  if (!key) return undefined;
  if (key.startsWith("name:")) {
    const name = key.slice(5);
    return entries.find((entry) => !entry.stock && entry.name === name) ?? entries.find((entry) => entry.stock && entry.name === name);
  }
  return entries.find((entry) => entry.key === key);
}
