import {create} from "zustand";
import {call} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {codeRuns} from "@/lib/project/trust";
import {setPerformanceWords} from "@/lib/project/diagnostic-wording";

// Performances (演出, engine 3072e160): named timelines of stage commands a
// Story plays with `[perform impact koharu]`. The engine ships six; a project
// adds its own, or replaces a stock one by name, with `.pxperform` files
// listed in prismatix.json `storyPerformances`. The list comes from the
// project's SDK (bridge story.performances: storyPerformanceList with the
// project's library), so the Studio offers exactly what the build knows.
// The file format is read and written here for the Performances editor.

export type Words = Record<string, string>;

export type PerformanceParameterKind = "who" | "number" | "color" | "text";

export interface PerformanceParameter {
  name: string;
  kind: PerformanceParameterKind | string;
  labels: Words;
  /** Left out: the parameter is required. "" makes it optional and empty. */
  default?: string;
}

export interface PerformanceStep {
  /** Start, in milliseconds from the performance's start. */
  at: number;
  /** One Story stage command, `%name` for a parameter. */
  command: string;
}

export interface Performance {
  name: string;
  labels: Words;
  description?: Words;
  parameters: PerformanceParameter[];
  /** Milliseconds. */
  length: number;
  steps: PerformanceStep[];
  /** The project file that defines it; absent for a stock one. */
  origin?: string;
}

export interface PerformanceProblem {
  severity?: string;
  code?: string;
  message?: string;
  hint?: string;
  path?: string;
}

type Listed =
  | {status: "no-sdk"}
  | {status: "ok"; performances: Performance[]; files: {path: string; exists: boolean}[]; diagnostics: PerformanceProblem[]};

/** The step commands a performance may hold (the SDK's storyPerformanceStepCommands). */
export const performanceStepCommands = ["camera", "depth", "shake", "flash", "act", "move", "tone", "mask", "letterbox", "particles", "se"] as const;

/** The stock performances' names, in the engine's order (for a list before the SDK answers). */
export const stockPerformanceNames = ["impact", "heartbeat", "reveal", "flashback-in", "flashback-out", "tension"] as const;

export const performanceLanguages = ["zh-TW", "zh-CN", "ja", "en"] as const;

/** A word in the editor's language: its own, else English, else any. */
export function pickWords(words: Words | undefined, locale: string): string | undefined {
  if (!words) return undefined;
  return words[locale] ?? words[locale.startsWith("zh") ? (locale === "zh-CN" ? "zh-CN" : "zh-TW") : "en"] ?? words.en ?? Object.values(words)[0];
}

export const performanceLabel = (performance: Pick<Performance, "name" | "labels">, locale: string) =>
  pickWords(performance.labels, locale) ?? performance.name;

/** The words for "Reset camera" (the [camera reset] move), as the Story editor names it. */
const resetCameraWords: Words = {"zh-TW": "「鏡頭歸位」", "zh-CN": "「镜头归位」", ja: "「カメラを戻す」", en: "“Reset camera”"};

/**
 * A performance's description in the editor's language, a command written in
 * it (the stock tension's "[camera reset]") named as the Story editor names it.
 */
export function performanceDescription(performance: Pick<Performance, "description"> | undefined, locale: string): string | undefined {
  const text = pickWords(performance?.description, locale);
  return text?.replace(/\[camera reset\]/gu, pickWords(resetCameraWords, locale) ?? "");
}

interface PerformancesState {
  root: string | null;
  /** The project revision the list was read at. */
  revision: number;
  status: "idle" | "loading" | "ready" | "no-sdk" | "failed";
  performances: Performance[];
  files: {path: string; exists: boolean}[];
  problems: PerformanceProblem[];
  load(force?: boolean): Promise<void>;
}

let pending: Promise<void> | null = null;

export const usePerformances = create<PerformancesState>((set, get) => ({
  root: null,
  revision: -1,
  status: "idle",
  performances: [],
  files: [],
  problems: [],
  async load(force = false) {
    const {root, revision} = useProject.getState();
    if (!root) return set({root: null, status: "idle", performances: [], files: [], problems: []});
    if (!force && get().root === root && get().revision === revision && get().status !== "failed") return;
    // The SDK loads the project (its extensions' code): only once that may run.
    if (!codeRuns()) return set({root, revision, status: "no-sdk", performances: [], files: [], problems: []});
    if (pending) return pending;
    if (get().root !== root) set({root, status: "loading", performances: [], files: [], problems: []});
    pending = (async () => {
      try {
        const listed = await call<Listed>("story.performances", {projectRoot: root, revision});
        if (useProject.getState().root !== root) return;
        if (listed.status !== "ok") set({root, revision, status: "no-sdk", performances: [], files: [], problems: []});
        else {
          setPerformanceWords(listed.performances);
          set({root, revision, status: "ready", performances: listed.performances, files: listed.files, problems: listed.diagnostics});
        }
      } catch {
        set({root, revision, status: "failed"});
      } finally {
        pending = null;
      }
    })();
    return pending;
  },
}));

/** Reads the list again when a performance file or prismatix.json changed. */
export function performanceFilesChanged(paths: readonly string[]): boolean {
  return paths.some((path) => path.endsWith(".pxperform") || /(?:^|[\\/])prismatix\.json$/u.test(path));
}

// The .pxperform file -----------------------------------------------------------

/** A `.pxperform` file as written: times as text ("300ms", "1.2s"). */
export interface PerformanceDocument {
  format: "PrismatiXPerformance";
  schemaRevision: 1;
  name: string;
  labels: Words;
  description?: Words;
  parameters?: PerformanceParameter[];
  length: string;
  steps: {at: string; do: string}[];
}

/** A time as the files write it: whole seconds as "2s", otherwise milliseconds. */
export function formatMs(ms: number): string {
  const rounded = Math.max(0, Math.round(ms));
  return rounded % 1000 === 0 && rounded > 0 ? `${rounded / 1000}s` : `${rounded}ms`;
}

/** Milliseconds from "1.2s", "300ms" or a number. */
export function parseMs(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const match = /^(\d+(?:\.\d+)?)(ms|s)$/u.exec(value.trim());
  return match ? Number(match[1]) * (match[2] === "s" ? 1000 : 1) : undefined;
}

/** The file for a performance (a stock one duplicated, or the editor's working copy). */
export function performanceDocument(performance: Performance): PerformanceDocument {
  return {
    format: "PrismatiXPerformance",
    schemaRevision: 1,
    name: performance.name,
    labels: {...performance.labels},
    ...(performance.description ? {description: {...performance.description}} : {}),
    ...(performance.parameters.length > 0 ? {parameters: performance.parameters.map((parameter) => ({
      name: parameter.name, kind: parameter.kind, labels: {...parameter.labels},
      ...(parameter.default === undefined ? {} : {default: parameter.default}),
    }))} : {}),
    length: formatMs(performance.length),
    steps: [...performance.steps].sort((a, b) => a.at - b.at).map((step) => ({at: formatMs(step.at), do: step.command})),
  };
}

/** A file's text: two-space JSON, as the engine's examples are written. */
export function serializePerformance(document: PerformanceDocument): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

/** A performance from its file's text, for the editor; null when the text is not one (the SDK says why). */
export function readPerformanceDocument(text: string, origin?: string): Performance | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const file = raw as Record<string, unknown>;
  if (file.format !== "PrismatiXPerformance" || typeof file.name !== "string") return null;
  const words = (value: unknown): Words | undefined =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : undefined;
  const parameters = Array.isArray(file.parameters) ? file.parameters.flatMap((item): PerformanceParameter[] => {
    const record = item && typeof item === "object" ? item as Record<string, unknown> : null;
    if (!record || typeof record.name !== "string") return [];
    return [{name: record.name, kind: typeof record.kind === "string" ? record.kind : "text", labels: words(record.labels) ?? {},
      ...(typeof record.default === "string" ? {default: record.default} : {})}];
  }) : [];
  const steps = Array.isArray(file.steps) ? file.steps.flatMap((item): PerformanceStep[] => {
    const record = item && typeof item === "object" ? item as Record<string, unknown> : null;
    const at = parseMs(record?.at);
    return record && at !== undefined && typeof record.do === "string" ? [{at, command: record.do}] : [];
  }) : [];
  const description = words(file.description);
  return {name: file.name, labels: words(file.labels) ?? {}, ...(description ? {description} : {}), parameters,
    length: parseMs(file.length) ?? 0, steps, ...(origin ? {origin} : {})};
}

/** A name not taken yet: `base`, else `base-2`, `base-3`… (lower-case letters, digits and hyphens, as the engine asks). */
export function freePerformanceName(base: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  const clean = base.toLowerCase().replace(/[^a-z0-9-]+/gu, "-").replace(/^-+|-+$/gu, "").replace(/^(?![a-z])/u, "p-") || "performance";
  if (!names.has(clean)) return clean;
  for (let index = 2; ; index += 1) if (!names.has(`${clean}-${index}`)) return `${clean}-${index}`;
}

export const performanceNamePattern = /^[a-z][a-z0-9-]*$/u;

/** Where a new project performance is written. */
export const performanceFilePath = (name: string) => `Story/Performances/${name}.pxperform`;

const words = (zhTW: string, zhCN: string, ja: string, en: string): Words => ({"zh-TW": zhTW, "zh-CN": zhCN, ja, en});
const whoWords = words("對象", "对象", "対象", "Who");

/**
 * The six stock performances as the SDK ships them (story-performances.ts
 * stockStoryPerformances, engine 3072e160), for the Performances editor
 * before the project's SDK answers or when the project's code may not run.
 * The SDK's own list wins whenever it is there.
 */
export const stockPerformances: readonly Performance[] = [
  {name: "impact", labels: words("衝擊", "冲击", "衝撃", "Impact"),
    description: words("震動、閃白，鏡頭猛推再退回", "震动、闪白，镜头猛推再退回", "揺れと白フラッシュ、カメラが寄って戻る",
      "A shake and a white flash; the camera jolts in and settles back"),
    parameters: [{name: "who", kind: "who", labels: whoWords, default: ""}], length: 950, steps: [
      {at: 0, command: "[shake 300ms 8]"},
      {at: 0, command: "[flash color=FFFFFF alpha=0.7 duration=180ms]"},
      {at: 0, command: "[camera push-in %who amount=0.3 duration=120ms ease=outCubic]"},
      {at: 450, command: "[camera pull-back duration=500ms ease=inOutSine]"},
    ]},
  {name: "heartbeat", labels: words("心跳", "心跳", "鼓動", "Heartbeat"),
    description: words("畫面隨心跳脈動兩下", "画面随心跳脉动两下", "鼓動に合わせて画面が二度脈打つ", "The picture pulses twice, like a heartbeat"),
    parameters: [], length: 900, steps: [
      {at: 0, command: "[camera zoom=1.04 duration=90ms ease=outCubic]"},
      {at: 0, command: "[flash color=8A1020 alpha=0.25 duration=200ms]"},
      {at: 120, command: "[camera zoom=1 duration=160ms ease=inOutSine]"},
      {at: 330, command: "[camera zoom=1.05 duration=90ms ease=outCubic]"},
      {at: 330, command: "[flash color=8A1020 alpha=0.3 duration=220ms]"},
      {at: 450, command: "[camera zoom=1 duration=450ms ease=inOutSine]"},
    ]},
  {name: "reveal", labels: words("揭示", "揭示", "見せ場", "Reveal"),
    description: words("由模糊對焦到對象，鏡頭緩緩推近，最後全部清晰", "由模糊对焦到对象，镜头缓缓推近，最后全部清晰",
      "ぼやけた画面から対象にピントが合い、ゆっくり寄って全体がくっきりする",
      "From a blur the focus finds who it names while the camera eases in; then all is sharp"),
    parameters: [{name: "who", kind: "who", labels: whoWords}], length: 2400, steps: [
      {at: 0, command: "[camera focus=near blur=1 duration=0]"},
      {at: 200, command: "[camera rack-focus %who duration=1000ms]"},
      {at: 200, command: "[camera push-in %who amount=0.5 duration=1600ms ease=inOutSine]"},
      {at: 1800, command: "[camera blur=0 duration=600ms]"},
    ]},
  {name: "flashback-in", labels: words("進入回憶", "进入回忆", "回想に入る", "Flashback in"),
    description: words("閃白後畫面變成回憶的色調與暗角", "闪白后画面变成回忆的色调与暗角", "白く光って、回想の色合いと縁取りになる",
      "A white flash, then the memory tone and edges"),
    parameters: [], length: 600, steps: [
      {at: 0, command: "[flash color=FFFFFF alpha=1 duration=500ms]"},
      {at: 250, command: "[tone memory duration=0]"},
      {at: 250, command: "[mask memory duration=0]"},
    ]},
  {name: "flashback-out", labels: words("結束回憶", "结束回忆", "回想から戻る", "Flashback out"),
    description: words("閃白後回到現在", "闪白后回到现在", "白く光って現在に戻る", "A white flash, back to the present"),
    parameters: [], length: 600, steps: [
      {at: 0, command: "[flash color=FFFFFF alpha=1 duration=500ms]"},
      {at: 250, command: "[tone none duration=0]"},
      {at: 250, command: "[mask none duration=0]"},
    ]},
  {name: "tension", labels: words("緊張推近", "紧张推近", "緊迫の寄り", "Tension push-in"),
    description: words("鏡頭在手持晃動中緩緩推近，結束後停在近處（之後寫 [camera reset]）", "镜头在手持晃动中缓缓推近，结束后停在近处（之后写 [camera reset]）",
      "手持ちの揺れの中でゆっくり寄り、寄ったまま止まる（あとで [camera reset]）",
      "A slow push-in with a handheld sway; it stays close (write [camera reset] after)"),
    parameters: [{name: "who", kind: "who", labels: whoWords, default: ""}], length: 4000, steps: [
      {at: 0, command: "[camera push-in %who amount=0.6 duration=4s ease=inOutSine]"},
      {at: 0, command: "[camera sway amount=0.4 duration=1s]"},
    ]},
];
