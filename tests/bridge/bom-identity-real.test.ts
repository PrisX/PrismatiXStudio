// A Story file with a byte order mark, CRLF line endings or trailing spaces,
// with the real engine (e3233a78): it compiles (no PXSTORY1002), its lines
// have the same save identities as the plain LF file, a block-mode edit keeps
// its BOM and endings, and the save's identity sync (the bridge's
// story.syncIds) keeps every identity when only the endings change. The
// Studio has no normalisation of its own for this: the engine's identities no
// longer depend on line endings.
//
// Needs a built engine: PRISMATIX_ENGINE_ROOT. Skipped otherwise.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, describe, test} from "node:test";
import {pathToFileURL} from "node:url";
import {moveUnits} from "../../src/lib/story/choice-edit.ts";
import {settleRowsEdit} from "../../src/lib/story/edit-guard.ts";
import {parseStoryText, serializeStory} from "../../src/lib/story/parse.ts";
import {methods} from "../../bridge/methods-story.ts";
import {stopStoryWorkers} from "../../bridge/story-workers.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(sdkEntry) ? "the engine's SDK is not built" : false;

interface Sdk {
  parseStory(source: string, path: string): {diagnostics: {code: string; severity: string}[]};
  compileStory(document: unknown, options: {documentId: string}): {diagnostics: {code: string; severity: string}[]};
  externalizeStoryIds(source: string, options: {path: string}): {valid: boolean; source?: string; map?: {entries: {sourceId?: string; id?: string}[]}};
  serializeStoryIdentityMap(map: unknown): string;
}

const BOM = "﻿";
const plain = ["[var 好感度=0]", "*開始", "開場。", "[choice]", "- 選項1", "  [add 好感度 1]", "- 選項2", "  第二個選項。", "[endchoice]", "結尾。", ""].join("\n");
const rel = "Story/main.pxstory";

describe("a Story with a BOM or CRLF endings, with the real engine", {skip}, () => {
  let sdk: Sdk;
  let root = "";
  after(async () => {
    await stopStoryWorkers();
    if (root) await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  });
  const load = async () => (sdk ??= await import(pathToFileURL(sdkEntry).href) as Sdk);
  const ids = (source: string) => {
    const made = sdk.externalizeStoryIds(source, {path: rel});
    assert.equal(made.valid, true);
    return made.map!.entries.map((entry) => entry.id ?? entry.sourceId);
  };

  test("compiles, and every line has the identity it has in the plain LF file", async () => {
    await load();
    const variants = {
      bom: BOM + plain,
      crlf: plain.replaceAll("\n", "\r\n"),
      bomCrlf: BOM + plain.replaceAll("\n", "\r\n"),
      trailing: plain.split("\n").map((line) => (line ? `${line}  ` : line)).join("\n"),
    };
    const expected = ids(plain);
    for (const [name, source] of Object.entries(variants)) {
      const document = sdk.parseStory(source, rel);
      const codes = [...document.diagnostics, ...sdk.compileStory(document, {documentId: "main"}).diagnostics]
        .filter((item) => item.severity === "error").map((item) => item.code);
      assert.deepEqual(codes, [], `${name} compiles`);
      assert.deepEqual(ids(source), expected, `${name}: the same save identities`);
    }
  });

  test("a block-mode edit keeps the BOM and the CRLF endings", () => {
    const source = BOM + plain.replaceAll("\n", "\r\n");
    const model = parseStoryText(source);
    assert.equal(serializeStory(model), source, "read and written back byte for byte");
    const row = model.blocks.findIndex((block) => block.lines[0]!.trim() === "開場。");
    const settled = settleRowsEdit(model, moveUnits(model.blocks, row, row, 1)!, "move");
    assert.ok(!("refused" in settled));
    if ("refused" in settled) return;
    assert.ok(settled.text.startsWith(BOM), "the BOM stays first");
    assert.equal(settled.text.slice(1).replaceAll("\r\n", "").includes("\n"), false, "every line keeps CRLF");
  });

  test("the save's identity sync keeps every identity when only the endings and the BOM change", async () => {
    await load();
    root = await mkdtemp(path.join(tmpdir(), "studio-bom-"));
    await mkdir(path.join(root, "Story"), {recursive: true});
    await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "bom", id: "55555555-5555-4555-8555-555555555555", defaultLocale: "zh-TW", resolution: {width: 1280, height: 720}}));
    const storyPath = path.join(root, "Story", "main.pxstory").replaceAll("\\", "/");
    const made = sdk.externalizeStoryIds(plain, {path: rel});
    await writeFile(storyPath, made.source!);
    const mapText = sdk.serializeStoryIdentityMap(made.map);
    await writeFile(`${storyPath}.pxids.json`, mapText);
    // Saved again with a BOM, CRLF endings and trailing spaces: the sidecar needs no change.
    await writeFile(storyPath, BOM + made.source!.split("\n").map((line) => (line ? `${line} ` : line)).join("\r\n"));
    const result = await methods["story.syncIds"]({projectRoot: root, path: storyPath}, {emit: () => {}});
    assert.equal(result.status, "unchanged", JSON.stringify(result));
    assert.equal(await readFile(`${storyPath}.pxids.json`, "utf8"), mapText);
  });
});
