// The story-data runtime: an extension the Studio writes into a project
// (Extensions/studio/story-data/) so its screens can show Story variables
// and its Story can show notices, which the pinned engine does not do by
// itself (see paths.ts). It is generated, never edited by hand: the variables
// the Story declares, their meta and the item catalogue (meta.ts) and the
// templates the screens show are written into its main.ts, and the bridge
// writes it again before every check, build and Play (bridge/story-data.ts).
//
// What it does in the game:
//   - publishes ext.vars.<alias>.{value,text,percent,items,count,empty} for
//     every declared variable, at start, after a load or rollback (silently)
//     and on the frame a variable changes
//   - shows "學力 +1" when a variable with a notice changes (not on load,
//     rollback or a new game)
//   - publishes ext.vars.tpl.t<hash> for each screen template
//   - [notice.show text="…"] shows a notice in the HUD
//
// No React or app imports: the bridge and node tests run it.

import {decodeValue, parseArgs, tokenize} from "../story/args.ts";
import {defaultNotify, defaultTextNotify, type CatalogueItem, type StoryValueType, type VariableMeta} from "./meta.ts";
import {canonicalName, variableAlias} from "./names.ts";
import {templatePath} from "./paths.ts";

export const storyDataDir = "Extensions/studio/story-data";
export const storyDataManifest = `${storyDataDir}/story-data.pxextension`;
export const storyDataScriptPath = `${storyDataDir}/main.ts`;
/** The Story command that shows a notice (a stock [notice] once the engine has one). */
export const noticeCommand = "notice.show";

export interface DeclaredVariable {
  name: string;
  type: StoryValueType;
  /** The starting value, as the Player would hold it. */
  initial: unknown;
}

function typeOf(raw: string, declared?: string): StoryValueType {
  if (declared === "boolean" || declared === "integer" || declared === "number" || declared === "string") return declared;
  const value = raw.trim();
  if (value.startsWith("[")) return "list";
  if (value.startsWith("{")) return "table";
  if (value === "true" || value === "false") return "boolean";
  if (/^-?\d+$/u.test(value)) return "integer";
  if (/^-?\d*\.\d+$/u.test(value)) return "number";
  return "string";
}

function initialOf(raw: string, type: StoryValueType): unknown {
  const value = raw.trim();
  if (type === "list" || type === "table") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return type === "list" ? [] : {};
    }
  }
  if (type === "boolean") return value === "true";
  if (type === "integer" || type === "number") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return decodeValue(value);
}

/** The `[var]` declarations of a Story text, first one of a name wins. */
export function declaredVariables(texts: readonly string[]): DeclaredVariable[] {
  const found = new Map<string, DeclaredVariable>();
  for (const text of texts) {
    for (const raw of text.split(/\r?\n/u)) {
      const line = raw.trim();
      if (!line.startsWith("[var ") || !line.endsWith("]")) continue;
      const args = parseArgs(tokenize(line.slice(5, -1)).tokens);
      const declared = args.find((arg) => arg.name === "type")?.raw;
      for (const arg of args) {
        if (!arg.name || arg.name === "type" || arg.name === "scope") continue;
        const name = canonicalName(arg.name);
        if (found.has(name)) continue;
        const type = typeOf(arg.raw, declared);
        found.set(name, {name, type, initial: initialOf(arg.raw, type)});
      }
    }
  }
  return [...found.values()];
}

export interface StoryDataSpec {
  variables: readonly DeclaredVariable[];
  meta: Readonly<Record<string, VariableMeta>>;
  items: readonly CatalogueItem[];
  /** Texts with variables that screens show ("日期：{日期}"). */
  templates: readonly string[];
}

/** The extension's manifest (it never changes with the project). */
export function storyDataManifestText(): string {
  const manifest = {
    format: "PrismatiXExtension",
    schemaRevision: 1,
    language: "typescript",
    id: "story-data",
    version: "1.0.0",
    requiredEngineVersion: ">=0.1.0 <0.2.0",
    entry: "main.ts",
    capabilities: ["runtime", "ui"],
    safety: {previewSafe: true, deterministic: true, seekSafe: true, rollbackSafe: true},
    commands: [{
      id: noticeCommand,
      displayName: "Show a notice",
      description: "A short notice in the HUD, where chapter titles show.",
      labels: {"zh-TW": "顯示提示", "zh-CN": "显示提示", ja: "通知を表示", en: "Show notice"},
      descriptions: {
        "zh-TW": "在畫面上短暫顯示一句提示，例如「學力 +1」。",
        "zh-CN": "在画面上短暂显示一句提示，例如“学力 +1”。",
        ja: "画面に短い通知を表示します（例：「学力 +1」）。",
        en: "Shows a short notice on screen, such as \"Study +1\".",
      },
      category: "Story data",
      await: false,
      rollback: "reversible",
      capabilities: ["ui"],
      parameters: [
        {name: "text", type: "string", required: true, displayName: "Text", description: "What the notice says.",
          labels: {"zh-TW": "提示文字", "zh-CN": "提示文字", ja: "通知の文", en: "Text"}},
        {name: "seconds", type: "number", default: 3, displayName: "Seconds", description: "How long it shows (at most 60).",
          labels: {"zh-TW": "秒數", "zh-CN": "秒数", ja: "秒数", en: "Seconds"}},
      ],
    }],
    actions: [],
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The data main.ts carries: what to publish under which alias. */
export function storyDataPayload(spec: StoryDataSpec) {
  return {
    vars: spec.variables.map((variable) => {
      const meta = spec.meta[variable.name] ?? {};
      const numeric = variable.type === "integer" || variable.type === "number";
      return {
        name: variable.name,
        alias: variableAlias(variable.name),
        type: variable.type,
        initial: variable.initial,
        ...(numeric && meta.min !== undefined ? {min: meta.min} : {}),
        ...(numeric && meta.max !== undefined ? {max: meta.max} : {}),
        ...(meta.notify ? {notify: meta.notify} : {}),
      };
    }),
    items: spec.items,
    templates: [...new Set(spec.templates)].map((template) => ({path: templatePath(template), text: template})),
  };
}

/** The extension's main.ts for a project. */
export function storyDataScript(spec: StoryDataSpec): string {
  const payload = JSON.stringify(storyDataPayload(spec), null, 1);
  return `// Generated by PrismatiX Studio: shows the Story's variables on screens and its notices in the HUD.
// It is written again before every check, build and Play; edit the variables in the Studio instead.
import {createPrismatiXContext, defineCommand} from "@prisx/prismatix-runtime";

const ctx = createPrismatiXContext();

type Text = Readonly<Record<string, string>>;
interface Variable {name: string; alias: string; type: string; initial: unknown; min?: number; max?: number; notify?: string}
interface Item {id: string; name?: Text; picture?: string; description?: Text}
const data: {vars: Variable[]; items: Item[]; templates: {path: string; text: string}[]} = ${payload};

const defaultNotify = ${JSON.stringify(defaultNotify)};
const defaultTextNotify = ${JSON.stringify(defaultTextNotify)};
let language = ctx.settings.get().language;
const items = new Map(data.items.map((item) => [item.id, item]));
const last = new Map<string, string>();
const current = new Map<string, unknown>();

function pick(text: Text | undefined, fallback: string): string {
  if (!text) return fallback;
  const base = language.split("-")[0] ?? language;
  return text[language] ?? Object.entries(text).find(([key]) => key.split("-")[0] === base)?.[1] ?? Object.values(text)[0] ?? fallback;
}
const separator = () => (language.startsWith("zh") || language.startsWith("ja") ? "、" : ", ");
function textOf(value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => pick(items.get(String(entry))?.name, String(entry))).join(separator());
  if (value !== null && typeof value === "object") return Object.entries(value as Record<string, unknown>).map(([key, entry]) => key + ": " + textOf(entry)).join(separator());
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  return value === undefined || value === null ? "" : String(value);
}
// A whole number from a script reaches a screen as an integer; a meter takes a number, so it is never whole.
const asNumber = (value: number) => (Number.isInteger(value) ? value + 0.000001 : value);

function publish(variable: Variable, value: unknown): void {
  const root = "${"ext.vars"}." + variable.alias;
  if (variable.type === "list" || variable.type === "table") {
    const entries: [string | number, unknown][] = Array.isArray(value)
      ? value.map((entry, index) => [index + 1, entry])
      : Object.entries((value ?? {}) as Record<string, unknown>);
    ctx.ui.setData(root + ".items", entries.map(([key, entry]) => {
      const id = Array.isArray(value) ? String(entry) : String(key);
      const item = items.get(id);
      return {key, id, text: Array.isArray(value) ? pick(item?.name, id) : id + ": " + textOf(entry), name: pick(item?.name, id),
        description: pick(item?.description, ""), picture: item?.picture ?? "", hasPicture: Boolean(item?.picture), value: textOf(entry)};
    }));
    ctx.ui.setData(root + ".count", entries.length);
    ctx.ui.setData(root + ".empty", entries.length === 0);
    ctx.ui.setData(root + ".text", textOf(value));
    return;
  }
  ctx.ui.setData(root + ".value", (value ?? variable.initial) as never);
  ctx.ui.setData(root + ".text", textOf(value));
  if (variable.type === "integer" || variable.type === "number") {
    const low = variable.min ?? 0;
    const high = variable.max ?? 100;
    const share = high === low ? 0 : (Number(value) - low) / (high - low);
    ctx.ui.setData(root + ".percent", asNumber(Math.max(0, Math.min(100, share * 100))));
  }
}

function publishTemplates(): void {
  for (const template of data.templates) {
    ctx.ui.setData(template.path, template.text.replace(/\\{\\{|\\{([^{}]+)\\}/gu, (whole: string, name?: string) => {
      if (name === undefined) return "{";
      const found = data.vars.find((variable) => variable.name === name.trim());
      return found ? textOf(current.get(found.name)) : whole;
    }));
  }
}

function notice(variable: Variable, before: unknown, value: unknown): void {
  const numeric = typeof value === "number" && typeof before === "number";
  const delta = numeric ? (value as number) - (before as number) : 0;
  const format = variable.notify ?? (numeric ? defaultNotify : defaultTextNotify);
  const text = format.split("{name}").join(variable.name).split("{value}").join(textOf(value))
    .split("{delta}").join(numeric ? (delta > 0 ? "+" : "") + textOf(delta) : "");
  ctx.ui.notify(text, {seconds: 2.5});
}

function update(silent: boolean): void {
  let changed = false;
  for (const variable of data.vars) {
    const read = ctx.variables.get(variable.name);
    const value = read === undefined ? variable.initial : read;
    const key = JSON.stringify(value) ?? "";
    if (!silent && last.get(variable.name) === key) continue;
    const before = current.get(variable.name);
    if (!silent && variable.notify && last.has(variable.name)) notice(variable, before, value);
    last.set(variable.name, key);
    current.set(variable.name, value);
    publish(variable, value);
    changed = true;
  }
  if (changed || silent) publishTemplates();
}

defineCommand(${JSON.stringify(noticeCommand)}, ({text, seconds}) => {
  ctx.ui.notify(String(text), {seconds: typeof seconds === "number" ? Math.min(60, Math.max(0.5, seconds)) : 3});
});

update(true);
ctx.frame.onUpdate(() => update(false));
ctx.events.on("engine.ready", () => update(true));
ctx.events.on("state.restored", () => update(true));
ctx.settings.observe((settings) => {
  if (settings.language === language) return;
  language = settings.language;
  update(true);
});
`;
}
