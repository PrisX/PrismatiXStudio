// The names the Story editor and its problem wordings give commands,
// arguments and values come from the engine's catalog (`labels`, vendored as
// src/lib/story/sdk/story-labels.js) wherever the engine has a word, and from
// the Studio's own table only where it has none. Moving to the engine's words
// changed none of them: every name, in all four interface languages, is the
// one in fixtures/label-names.json, recorded from the Studio's own tables
// before they gave way to the catalog. A name that changes here is a visible
// change: fix the lookup, or (when the engine's word is meant to change it)
// record the fixture again with UPDATE_LABEL_NAMES=1.
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {translate, useLocale, type Locale} from "../../src/lib/i18n/index.ts";
import {commandLabel, paramLabel, story, valueLabel, type StoryKey} from "../../src/lib/i18n/messages/story.ts";
import {wordingNames} from "../../src/lib/project/diagnostic-wording.ts";
import schema from "../../src/lib/story/sdk-schema.generated.json" with {type: "json"};
import {storyLineOptionLabels} from "../../src/lib/story/sdk/story-labels.js";

const fixture = path.join(import.meta.dirname, "fixtures", "label-names.json");
const locales: Locale[] = ["zh-TW", "zh-CN", "ja", "en"];

interface Names {
  commands: Record<string, string>;
  params: Record<string, string>;
  values: Record<string, string>;
  wording: Record<string, string>;
}
/** Each name in zh-TW, zh-CN, ja and en. */
type Recorded = {contexts: {commands: string[]; params: string[]; values: string[]; generalParams: string[]; generalValues: string[];
  positions: string[]}; names: Record<keyof Names, Record<string, string[]>>};

const commands = (schema.commands as {name: string; parameters?: {name: string; kind?: {type?: string; values?: string[]}}[]}[]);

/** Where a name is looked up: every command, argument and value the schema has, and the words the Studio keeps without a command. */
function contexts(recorded?: Recorded["contexts"]): Recorded["contexts"] {
  if (recorded) return recorded;
  const keys = Object.keys(story.zh);
  const params: string[] = [];
  const values: string[] = [];
  for (const command of commands) for (const parameter of command.parameters ?? []) {
    params.push(`${command.name}|${parameter.name}`);
    if (parameter.kind?.type === "enum") for (const value of parameter.kind.values ?? []) values.push(`${command.name}|${parameter.name}|${value}`);
  }
  for (const name of Object.keys(storyLineOptionLabels)) params.push(`@|${name}`);
  return {
    commands: [...commands.map((command) => command.name), ...keys.filter((key) => key.startsWith("c.")).map((key) => key.slice(2))]
      .filter((name, index, all) => all.indexOf(name) === index),
    params, values,
    generalParams: keys.filter((key) => /^p\.[^.]+$/u.test(key)).map((key) => key.slice(2)),
    generalValues: keys.filter((key) => /^v\.[^.]+$/u.test(key)).map((key) => key.slice(2)),
    positions: [...(schema.characterPositions as string[]), ...(schema.transitionStyles as string[])],
  };
}

function namesIn(locale: Locale, where: Recorded["contexts"]): Names {
  useLocale.setState({locale});
  const t = (key: StoryKey, values?: Record<string, string | number>) => translate(story, locale, key, values);
  const names: Names = {commands: {}, params: {}, values: {}, wording: {}};
  for (const name of where.commands) names.commands[name] = commandLabel(t, name);
  for (const entry of where.params) {
    const [command, name] = entry.split("|") as [string, string];
    names.params[entry] = paramLabel(t, name, command);
  }
  for (const name of where.generalParams) names.params[`|${name}`] = paramLabel(t, name);
  for (const entry of where.values) {
    const [command, param, value] = entry.split("|") as [string, string, string];
    names.values[entry] = valueLabel(t, value, command, param);
  }
  for (const value of where.generalValues) names.values[`||${value}`] = valueLabel(t, value);
  wordingNames(locale, (words) => {
    for (const name of where.commands) names.wording[`command|${name}`] = words.command(name);
    for (const name of [...where.generalParams, ...where.params.map((entry) => entry.split("|")[1]!)]) names.wording[`param|${name}`] = words.param(name);
    for (const value of [...where.positions, ...where.generalValues]) names.wording[`staged|${value}`] = words.staged(value);
    for (const entry of where.params) {
      const [command, name] = entry.split("|") as [string, string];
      if (command !== "@") names.wording[`dressingParam|${command}|${name}`] = words.dressingParam(name, command);
    }
    for (const entry of where.values) {
      const [command, param, value] = entry.split("|") as [string, string, string];
      names.wording[`dressingValue|${entry}`] = words.dressingValue(value, command, param);
    }
  });
  return names;
}

/** Where to record: every place recorded before (the Studio's own tables have shrunk since) and every one the schema has now. */
function recordContexts(): Recorded["contexts"] {
  const now = contexts();
  let before: Recorded["contexts"] | undefined;
  try {
    before = (JSON.parse(readFileSync(fixture, "utf8")) as Recorded).contexts;
  } catch {
    return now;
  }
  const merged = (part: keyof Recorded["contexts"]) => [...before![part], ...now[part].filter((key) => !before![part].includes(key))];
  return {commands: merged("commands"), params: merged("params"), values: merged("values"), generalParams: merged("generalParams"),
    generalValues: merged("generalValues"), positions: merged("positions")};
}

function record(): Recorded {
  const where = recordContexts();
  const each = locales.map((locale) => namesIn(locale, where));
  const parts = ["commands", "params", "values", "wording"] as const;
  return {contexts: where, names: Object.fromEntries(parts.map((part) =>
    [part, Object.fromEntries(Object.keys(each[0]![part]).map((key) => [key, each.map((names) => names[part][key]!)]))])) as Recorded["names"]};
}

if (process.env.UPDATE_LABEL_NAMES === "1") writeFileSync(fixture, `${JSON.stringify(record()).replace(/\],"/gu, '],\n"').replace(/\},"/gu, '},\n"')}\n`);

test("every command, argument and value keeps its name in all four languages", () => {
  const recorded = JSON.parse(readFileSync(fixture, "utf8")) as Recorded;
  const before = useLocale.getState().locale;
  try {
    locales.forEach((locale, column) => {
      const now = namesIn(locale, recorded.contexts);
      for (const part of ["commands", "params", "values", "wording"] as const) {
        const was = recorded.names[part];
        const changed = Object.keys(was).filter((key) => now[part][key] !== was[key]![column])
          .map((key) => `${key}: ${was[key]![column]} -> ${now[part][key]}`);
        assert.deepEqual(changed, [], `${locale} ${part}`);
      }
    });
  } finally {
    useLocale.setState({locale: before});
  }
});

test("the names cover every command, argument and value the engine's schema has now", () => {
  const recorded = JSON.parse(readFileSync(fixture, "utf8")) as Recorded;
  const now = contexts();
  for (const part of ["commands", "params", "values"] as const)
    assert.deepEqual(now[part].filter((key) => !recorded.contexts[part].includes(key)), [], `${part} not recorded`);
});

test("the Studio keeps its own word only where the engine has none", () => {
  // Each c./p./v. word left in the table is needed: without it some name would change.
  const recorded = JSON.parse(readFileSync(fixture, "utf8")) as Recorded;
  const columns = story as unknown as Record<string, Record<string, string>>;
  const unchanged = () => locales.every((locale, column) => {
    const now = namesIn(locale, recorded.contexts);
    return (["commands", "params", "values", "wording"] as const).every((part) =>
      Object.keys(recorded.names[part]).every((key) => now[part][key] === recorded.names[part][key]![column]));
  });
  const before = useLocale.getState().locale;
  const needless: string[] = [];
  try {
    for (const key of Object.keys(story.zh).filter((item) => /^[cpv]\./u.test(item))) {
      const saved = Object.fromEntries(Object.keys(columns).map((column) => [column, columns[column]![key]!]));
      for (const column of Object.keys(columns)) delete columns[column]![key];
      if (unchanged()) needless.push(key);
      for (const column of Object.keys(columns)) columns[column]![key] = saved[column]!;
    }
  } finally {
    useLocale.setState({locale: before});
  }
  // c.waitClick is read as itself (a Studio-only block); every other word must make a difference.
  assert.deepEqual(needless.filter((key) => key !== "c.waitClick"), []);
});
