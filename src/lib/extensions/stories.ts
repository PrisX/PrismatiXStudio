import {useEffect, useMemo} from "react";
import {macroHeaderArgs, macroParamOf, type MacroParamInfo} from "@/lib/story/macros";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {loadTexts} from "@/lib/project/load-texts";
import {join, useProject} from "@/lib/project/store";
import {storyFacts} from "@/lib/story/analyze";
import {decodeValue} from "@/lib/story/args";
import type {BodyBlock, StoryArg} from "@/lib/story/model";

// Every Story file of the project (each scene in each locale, shared macro
// files and loose .pxstory files), read through the project store, plus the
// scans the Extensions workspace needs: macro definitions and where a command
// or macro is called.

export interface ProjectStory {
  path: string;
  /** Project-relative path. */
  rel: string;
  sceneId: string | null;
  locale: string | null;
  /** Listed in `storyMacros`. */
  shared: boolean;
  text: string | null;
}

export function useProjectStories(): ProjectStory[] {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const scenes = useProject((state) => state.scenes);
  const files = useProject((state) => state.files);

  const entries = useMemo(() => {
    if (!root) return [] as Omit<ProjectStory, "text">[];
    const result = new Map<string, Omit<ProjectStory, "text">>();
    for (const rel of manifest?.storyMacros ?? []) {
      const path = join(root, rel);
      result.set(path, {path, rel, sceneId: null, locale: null, shared: true});
    }
    for (const scene of scenes) {
      for (const [locale, path] of Object.entries(scene.sources)) {
        if (!result.has(path)) result.set(path, {path, rel: path.slice(root.length + 1), sceneId: scene.id, locale, shared: false});
      }
    }
    for (const file of files) {
      if (file.kind !== "file" || !file.path.endsWith(".pxstory") || result.has(file.path)) continue;
      const rel = file.path.slice(root.length + 1);
      if (rel.startsWith(".") || rel.includes("/.")) continue;
      result.set(file.path, {path: file.path, rel, sceneId: null, locale: null, shared: false});
    }
    return [...result.values()];
  }, [root, manifest, scenes, files]);

  useEffect(() => {
    void loadTexts(entries.map((entry) => entry.path));
  }, [entries]);

  const paths = useMemo(() => entries.map((entry) => entry.path), [entries]);
  const texts = useDocumentTexts(paths);
  return useMemo(() => entries.map((entry, at) => ({...entry, text: texts[at] ?? null})), [entries, texts]);
}

export interface Usage {
  path: string;
  rel: string;
  line: number;
  text: string;
  /** Inside another macro's body. */
  inMacro?: string;
}

function callsIn(story: ProjectStory, name: string, out: Usage[]) {
  if (story.text === null || !story.text.includes(name)) return;
  const {model, facts} = storyFacts(story.path, story.text);
  const opener = new RegExp(`^\\s*\\[${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?:\\s|\\])`, "u");
  for (const block of model.blocks) {
    const line = facts.lineOf.get(block.id) ?? 1;
    if (block.kind === "command" && block.name === name) out.push({path: story.path, rel: story.rel, line, text: block.lines[0]!.trim()});
    else if (block.kind === "macro") {
      const owner = macroName(block);
      block.body.forEach((bodyLine, index) => {
        if (opener.test(bodyLine)) out.push({path: story.path, rel: story.rel, line: line + 1 + index, text: bodyLine.trim(), inMacro: owner});
      });
    }
  }
}

/** Every line that calls a Story command or macro by name. */
export function findCalls(stories: readonly ProjectStory[], name: string): Usage[] {
  const out: Usage[] = [];
  for (const story of stories) callsIn(story, name, out);
  return out;
}

// Macros ------------------------------------------------------------------------------

/** A parameter as the SDK reads it: its name, its type (`who:character`) and its default as written. */
export type MacroParam = MacroParamInfo;

export interface MacroDefinition {
  name: string;
  params: MacroParam[];
  path: string;
  rel: string;
  /** 1-based line of the `[macro]` header. */
  line: number;
  shared: boolean;
  blockId: string;
  body: string[];
  closed: boolean;
}

export function macroName(block: BodyBlock): string {
  const first = block.args[0];
  return first && first.name === undefined ? first.raw : "";
}

/** The `[macro]` line's parameters, typed (`who:character=kei`): the same model as the Story editor's (lib/story/macros.ts). */
export function macroParams(args: readonly StoryArg[]): MacroParam[] {
  return args.slice(1).map(macroParamOf).filter((param): param is MacroParam => param !== null);
}

/** The `[macro]` line's arguments, each parameter with its type and default written back. */
export function macroArgs(name: string, params: readonly MacroParam[]): StoryArg[] {
  return macroHeaderArgs(name, params);
}

export function macrosIn(story: ProjectStory): MacroDefinition[] {
  if (story.text === null || !story.text.includes("[macro")) return [];
  const {model, facts} = storyFacts(story.path, story.text);
  return model.blocks
    .filter((block): block is BodyBlock => block.kind === "macro")
    .map((block) => ({
      name: macroName(block),
      params: macroParams(block.args),
      path: story.path,
      rel: story.rel,
      line: facts.lineOf.get(block.id) ?? 1,
      shared: story.shared,
      blockId: block.id,
      body: block.body,
      closed: block.closed,
    }));
}

/** A call that passes every parameter by name: required ones as placeholders, defaults as written. */
export function exampleMacroCall(macro: Pick<MacroDefinition, "name" | "params">, withDefaults = false): string {
  const parts = macro.params
    .filter((param) => withDefaults || param.defaultRaw === undefined)
    .map((param) => (param.defaultRaw === undefined ? `${param.name}=…` : `${param.name}=${param.defaultRaw}`));
  return `[${[macro.name, ...parts].join(" ")}]`;
}

/** `%param` references in a body that are not declared. */
export function undeclaredReferences(body: readonly string[], params: readonly MacroParam[]): string[] {
  const declared = new Set(params.map((param) => param.name));
  const found = new Set<string>();
  for (const line of body) {
    for (const match of line.replaceAll("%%", "").matchAll(/%([A-Za-z0-9][A-Za-z0-9._-]*)/gu)) {
      const name = match[1]!;
      // `%param` stops at the longest declared name it starts with (150% stays text).
      const hit = [...declared].sort((a, b) => b.length - a.length).find((candidate) => name.startsWith(candidate));
      if (!hit && /^[A-Za-z_]/u.test(name)) found.add(name);
    }
  }
  return [...found];
}

/** Parameters the body never uses. */
export function unusedParams(body: readonly string[], params: readonly MacroParam[]): string[] {
  const text = body.join("\n").replaceAll("%%", "");
  return params.filter((param) => !text.includes(`%${param.name}`)).map((param) => param.name);
}

export function decodeDefault(raw: string | undefined): string | undefined {
  return raw === undefined ? undefined : decodeValue(raw);
}

/** Names a macro may not take (SDK reservedMacroNames). */
export const reservedStoryNames = new Set([
  "id", "chapter", "say", "narrate", "bg", "image", "image.hide", "transition", "show", "move", "hide", "choice", "choice.wait",
  "jump", "call", "return", "end", "wait", "set", "add", "if", "elseif", "else", "endif", "voice", "bgm", "bgm.stop", "se",
  "ambience", "ambience.stop", "video", "timeline", "motion", "motion.stop", "ui", "hud", "unlock", "effect", "flash", "tone",
  "shake", "camera", "act", "se.stop", "voice.stop", "nvl", "adv", "nvl.clear", "auto", "skip.stop", "skip.disable",
  "skip.enable", "macro", "endmacro", "endchoice", "var", "face", "credits", "endcredits", "input",
  "arrange", "transition.default", "bgm.queue", "bgm.queue.clear", "bgm.next", "bgm.pause", "bgm.resume",
  "local", "while", "endwhile", "for", "endfor", "break", "continue", "list.add", "list.remove", "list.clear",
  "table.set", "table.add", "table.remove", "table.clear",
  "b", "i", "br", "font", "size", "color", "ruby", "w", "speed", "nowait",
]);
