// New project's starting points (src/lib/library/templates.ts): each template,
// in each game language, made as Home makes it (`prismatix create --empty`,
// the starter content, then the template) passes the engine's checks:
// `validate` with nothing on the problem list, and the artifact build every
// release and the web export start from. Its Story is played through by
// following each label it jumps to: every choice's target exists and every
// route reaches [end].
//   PRISMATIX_ENGINE_ROOT=<engine> node --import ./tests/support/register.mjs --test tests/project/templates.test.ts

import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {existsSync, lstatSync, readdirSync, rmdirSync, unlinkSync} from "node:fs";
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {after, describe, test} from "node:test";
import {cliRecords} from "../../bridge/ndjson.ts";
import {createArgs, newProjectPlan} from "../../src/lib/project/create-flow.ts";
import {addStarterContent, type StarterIo} from "../../src/lib/library/starter-content.ts";
import {applyTemplate, storyTemplates, templateColumn, templateStory} from "../../src/lib/library/templates.ts";
import {problemRecords} from "../../src/lib/project/validation.ts";
import {scratchFolder} from "../support/scratch.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const cli = engineRoot ? path.join(engineRoot, "packages", "cli", "dist", "src", "cli.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set (point it at a built PrismatiXEngine checkout)"
  : !existsSync(cli) ? `${cli} is missing: build the engine first` : false;
const libraryAssets = path.resolve(import.meta.dirname, "../../src/lib/library/assets");

function run(args: string[], cwd: string): {code: number | null; stdout: string; stderr: string} {
  const result = spawnSync(process.execPath, [cli, ...args], {cwd, encoding: "utf8", timeout: 600_000, windowsHide: true,
    env: {...process.env, PRISMATIX_NO_DELEGATE: "1"}});
  return {code: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? ""};
}

const nodeIo: StarterIo = {
  read: (file) => readFile(file, "utf8").catch(() => null),
  async write(file, text) {
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, text);
  },
  async writeBytes(file, bytes) {
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, bytes);
  },
  library: {
    bytes: async (key) => new Uint8Array(await readFile(path.join(libraryAssets, key))),
    text: (key) => readFile(path.join(libraryAssets, key), "utf8"),
  },
  async syncIds(root) {
    const synced = run(["ids", root, "--sync", "--write", "--json"], root);
    assert.equal(synced.code, 0, synced.stderr + synced.stdout);
  },
  uuid: () => randomUUID(),
};

/** The CLI's PXCLI1042 says only that this engine checkout lacks the native UI registry; not a fact about the project. */
const problemsOf = (output: {stdout: string; stderr: string}) =>
  problemRecords(cliRecords(output.stdout, output.stderr) as {severity?: string; code?: string; message?: string}[])
    .filter((record) => record.code !== "PXCLI1042")
    .map((record) => `${record.code}: ${record.message}`);

function removeTree(folder: string) {
  const unlinkLinks = (directory: string) => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      const info = lstatSync(full);
      if (info.isSymbolicLink()) {
        try { unlinkSync(full); } catch { rmdirSync(full); }
      } else if (info.isDirectory()) unlinkLinks(full);
    }
  };
  if (!existsSync(folder)) return;
  unlinkLinks(folder);
  return rm(folder, {recursive: true, force: true, maxRetries: 3});
}

/**
 * Plays a Story's control flow without a Player: from the top, each line in
 * turn; a [choice] block offers each option (with its own lines and its
 * label); [jump] and [if]/[elseif]/[else] branches are each followed. Returns
 * the labels it could reach and whether every path ends at [end].
 */
function walk(story: string): {labels: Set<string>; reached: Set<string>; deadEnds: string[]} {
  const lines = story.split("\n").map((line) => line.trim());
  const labels = new Map<string, number>();
  lines.forEach((line, at) => {
    const label = /^\*(\S+)/u.exec(line)?.[1];
    if (label) labels.set(label, at);
  });
  const reached = new Set<string>();
  const deadEnds: string[] = [];
  const seen = new Set<number>();
  const visit = (start: number) => {
    for (let at = start; at < lines.length; at += 1) {
      if (seen.has(at)) return;
      seen.add(at);
      const line = lines[at]!;
      const label = /^\*(\S+)/u.exec(line)?.[1];
      if (label) reached.add(label);
      if (line === "[end]") return;
      const jump = /^\[jump (\S+)\]$/u.exec(line)?.[1];
      if (jump) {
        assert.ok(labels.has(jump), `[jump ${jump}] names no label`);
        return visit(labels.get(jump)!);
      }
      if (/^\[if /u.test(line)) {
        // Each branch on its own, and past [endif] when no branch is taken (no [else]).
        const starts = [at + 1];
        let depth = 0;
        let end = lines.length;
        let otherwise = false;
        for (let next = at + 1; next < lines.length; next += 1) {
          const entry = lines[next]!;
          if (/^\[if /u.test(entry)) depth += 1;
          else if (entry === "[endif]") {
            if (depth === 0) {
              end = next;
              break;
            }
            depth -= 1;
          } else if (depth === 0 && (/^\[elseif /u.test(entry) || entry === "[else]")) {
            starts.push(next + 1);
            if (entry === "[else]") otherwise = true;
          }
        }
        for (const branch of starts) visit(branch);
        if (!otherwise) visit(end + 1);
        return;
      }
      if (/^\[elseif /u.test(line) || line === "[else]") {
        // The end of a branch: on after its [endif].
        let depth = 0;
        for (let next = at + 1; next < lines.length; next += 1) {
          if (/^\[if /u.test(lines[next]!)) depth += 1;
          else if (lines[next] === "[endif]") {
            if (depth === 0) {
              at = next;
              break;
            }
            depth -= 1;
          }
        }
        continue;
      }
      if (line === "[choice]") {
        const close = lines.indexOf("[endchoice]", at);
        for (let option = at + 1; option < close; option += 1) {
          const target = /^- .+? -> (\S+)/u.exec(lines[option]!)?.[1];
          if (target) {
            assert.ok(labels.has(target), `the option "${lines[option]}" names no label`);
            visit(labels.get(target)!);
          }
        }
        // Options with lines under them go on after [endchoice].
        if (lines.slice(at + 1, close).some((entry) => entry.startsWith("- ") && !entry.includes(" -> "))) visit(close + 1);
        return;
      }
    }
    deadEnds.push(`runs off the end from line ${start + 1}`);
  };
  visit(0);
  return {labels: new Set(labels.keys()), reached, deadEnds};
}

test("every template, in every language, reaches each of its labels and ends", () => {
  for (const template of storyTemplates) {
    for (const locale of ["zh-TW", "zh-CN", "ja-JP", "en-US", "ko-KR"]) {
      const story = templateStory(template, locale);
      const played = walk(story);
      assert.deepEqual([...played.labels].filter((label) => !played.reached.has(label)), [], `${template.id} ${locale}: labels never reached`);
      assert.deepEqual(played.deadEnds, [], `${template.id} ${locale}`);
      assert.match(story, /^; @prismatix-ids\n/u);
      // The cast speak by alias, so the names follow each character's display name in any language.
      assert.doesNotMatch(story, /^@(?!shirone|koharu)/mu, `${template.id} ${locale}`);
    }
  }
  assert.equal(templateColumn("ko-KR"), "en");
  assert.equal(templateColumn("zh-Hans"), "zhCN");
});

describe("each template builds and validates as Home makes it", {skip}, () => {
  let parent = "";
  after(async () => {
    if (parent) await removeTree(parent);
  });
  for (const locale of ["zh-TW", "ja-JP", "en-US", "zh-CN"]) {
    test(`${locale}: every template`, {timeout: 900_000}, async () => {
      parent ||= await mkdtemp(path.join(scratchFolder(), "studio-templates-"));
      const id = `tpl-${locale.toLowerCase()}`;
      const plan = newProjectPlan({sample: false, cast: "sample", look: "builtin", template: storyTemplates[0]!.id});
      const created = run(createArgs({id, name: id, locale, width: 1920, height: 1080, sample: false, cast: "sample"}), parent);
      assert.equal(created.code, 0, created.stderr);
      const base = path.join(parent, id);
      for (const template of storyTemplates) {
        const root = path.join(parent, `${id}-${template.id}`);
        await cp(base, root, {recursive: true, filter: (source) => path.basename(source) !== "node_modules"});
        const posix = root.split(path.sep).join("/");
        await addStarterContent(posix, plan.starter!, nodeIo);
        await applyTemplate(posix, template, locale, nodeIo);
        const where = `${template.id} (${locale})`;
        const checked = run(["validate", root, "--json"], root);
        assert.deepEqual(problemsOf(checked), [], `${where}: the problem list`);
        assert.equal(checked.code, 0, checked.stderr);
        const built = run(["build", root, "--artifact-only", "--output", path.join(parent, `${id}-${template.id}-artifact`), "--json"], root);
        assert.deepEqual(problemsOf(built), [], `${where}: the artifact build`);
        assert.equal(built.code, 0, built.stderr);
        // Every line has its save identity (pack and release refuse a Story without them).
        const ids = run(["ids", root, "--check", "--json"], root);
        assert.equal(ids.code, 0, `${where}: ${ids.stdout}${ids.stderr}`);
      }
    });
  }
});
