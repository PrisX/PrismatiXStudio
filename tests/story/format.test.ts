// Formatting a Story (排版, format on save; src/lib/story/format.ts, the
// Authoring SDK's formatStory): idempotent, only leading whitespace changes,
// the editor's rows read the same, and every save identity is kept (the
// SDK's own identity sidecar reconciles a formatted Story with nothing added
// or removed). Enter in the text editor takes the indentation formatting
// would give the new line.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {formatStory, isStoryFormatted, storyIndentationAfter} from "../../src/lib/story/format.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {corpus} from "./corpus.ts";

const scene = [
  "; @prismatix-ids",
  "*start",
  "下雨了。",
  "[choice]",
  "- 撐傘",
  "@店長 一起撐吧。",
  "兩人走進雨裡。",
  "\t- 淋雨",
  "　　好冷！",
  "[choice]",
  "- 再等等",
  "等了一會兒。",
  "- 跑",
  "[endchoice]",
  "[endchoice]",
  "雨停了。",
  "",
].join("\n");

const stripped = (source: string) => source.split(/\r?\n/u).map((line) => line.replace(/^[ \t　]+/u, ""));

test("formatting indents each option's lines under it and changes nothing else", () => {
  const formatted = formatStory(scene);
  assert.equal(formatted, [
    "; @prismatix-ids", "*start", "下雨了。", "[choice]", "- 撐傘", "  @店長 一起撐吧。", "  兩人走進雨裡。", "- 淋雨", "  好冷！",
    "  [choice]", "  - 再等等", "    等了一會兒。", "  - 跑", "  [endchoice]", "[endchoice]", "雨停了。", "",
  ].join("\n"));
  assert.deepEqual(stripped(formatted), stripped(scene));
  assert.ok(isStoryFormatted(formatted));
});

test("formatting is idempotent over the whole corpus, touches only leading whitespace, and the rows read alike", () => {
  for (const item of corpus()) {
    const once = formatStory(item.source);
    assert.equal(formatStory(once), once, `${item.name}: idempotent`);
    assert.deepEqual(stripped(once), stripped(item.source), `${item.name}: only leading whitespace`);
    const before = parseStoryText(item.source).blocks.map((block) => block.kind);
    const after = parseStoryText(once).blocks.map((block) => block.kind);
    assert.deepEqual(after, before, `${item.name}: the same rows`);
  }
});

test("Enter in the text editor: the indentation formatting gives the next line", () => {
  const source = formatStory(scene);
  const lines = source.split("\n");
  const at = (text: string) => lines.indexOf(text);
  assert.equal(storyIndentationAfter(source, at("- 撐傘")), "  ", "under an option: its lines");
  assert.equal(storyIndentationAfter(source, at("  兩人走進雨裡。")), "  ", "in an option's lines: the same");
  assert.equal(storyIndentationAfter(source, at("  - 再等等")), "    ", "a nested option's lines");
  assert.equal(storyIndentationAfter(source, at("[endchoice]")), "", "after the choice");
  assert.equal(storyIndentationAfter(source, at("下雨了。")), "");
});

// Save identities, with the engine's SDK (the snapshot PRISMATIX_ENGINE_ROOT names).

interface IdentitySdk {
  externalizeStoryIds(source: string, options?: {path?: string}): {valid: boolean; source?: string; map?: unknown};
  synchronizeStoryIdentityMap(source: string, map: unknown, options?: {path?: string}): {valid: boolean; preserved: number; added: number; removed: unknown[]};
}

async function identitySdk(): Promise<IdentitySdk | undefined> {
  const roots = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")].filter(Boolean) as string[];
  for (const root of roots) {
    const entry = path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js");
    if (existsSync(entry)) return await import(pathToFileURL(entry).href) as IdentitySdk;
  }
  return undefined;
}

const sdk = await identitySdk();

test("formatting keeps every save identity", {skip: sdk ? false : "the engine's Authoring SDK is not built here"}, () => {
  const plain = scene.replace("; @prismatix-ids\n", "");
  const externalized = sdk!.externalizeStoryIds(plain, {path: "story/main.pxstory"});
  assert.ok(externalized.valid && externalized.source && externalized.map);
  const formatted = formatStory(externalized.source!);
  assert.notEqual(formatted, externalized.source);
  const synced = sdk!.synchronizeStoryIdentityMap(formatted, externalized.map, {path: "story/main.pxstory"});
  assert.ok(synced.valid);
  assert.equal(synced.added, 0);
  assert.deepEqual(synced.removed, []);
  assert.ok(synced.preserved > 0);
});
