// Measures the bridge's live Story check (bridge/story-check.ts) and Story
// identity sync (story.syncIds) on a project, ideally a large synthetic one
// from scripts/make-bench-project.mjs:
//
//   node scripts/make-bench-project.mjs G:/tmp/big
//   node scripts/bench-story-check.mjs G:/tmp/big [--scene Story/zh-TW/s150.pxstory] [--runs 30]
//
// It reports the time per check while typing (text changes, nothing else
// does), after the file list changed (a new revision), and how long the
// bridge's one thread was blocked meanwhile (the longest event-loop stall:
// image requests and every other call wait that long).
// Needs the engine's Authoring SDK (PRISMATIX_ENGINE_ROOT, default ../PrismatiXEngine).

import {readFile, utimes} from "node:fs/promises";
import path from "node:path";
import {monitorEventLoopDelay} from "node:perf_hooks";
import {pathToFileURL} from "node:url";

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
};
const root = path.resolve(argv.find((value, at) => !value.startsWith("--") && !argv[at - 1]?.startsWith("--")) ?? "");
const runs = Number(option("runs", 30));
const scenePath = path.join(root, option("scene", "Story/zh-TW/s150.pxstory"));
const engine = process.env.PRISMATIX_ENGINE_ROOT ?? path.resolve(import.meta.dirname, "..", "..", "PrismatiXEngine");
process.env.PRISMATIX_ENGINE_ROOT = engine;
const sdkPath = path.join(engine, "packages", "authoring-sdk", "dist", "src", "index.js");
// --studio <checkout>: measure another Studio checkout (e.g. the commit before).
const studio = path.resolve(option("studio", path.resolve(import.meta.dirname, "..")));
// The worker pool when there is one (after), the in-thread check otherwise (before).
const workers = await import(pathToFileURL(path.join(studio, "bridge", "story-workers.ts")).href).catch(() => null);
const checkStory = workers?.checkStoryInWorker ?? (await import(pathToFileURL(path.join(studio, "bridge", "story-check.ts")).href)).checkStory;
const stopStoryWorkers = workers?.stopStoryWorkers;
const {methods: storyMethods} = await import(pathToFileURL(path.join(studio, "bridge", "methods-story.ts")).href);

const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((total, value) => total + value, 0);
  return {avg: +(sum / values.length).toFixed(1), p50: +sorted[Math.floor(sorted.length / 2)].toFixed(1), max: +sorted.at(-1).toFixed(1)};
};

async function measure(label, count, run) {
  const delay = monitorEventLoopDelay({resolution: 1});
  delay.enable();
  const times = [];
  for (let at = 0; at < count; at += 1) {
    const started = performance.now();
    await run(at);
    times.push(performance.now() - started);
  }
  delay.disable();
  const result = {...stats(times), loopStallMaxMs: +(delay.max / 1e6).toFixed(1)};
  console.log(`${label.padEnd(34)} ${JSON.stringify(result)}`);
  return result;
}

const text = await readFile(scenePath, "utf8");
let diagnostics = 0;
const check = (body, revision) => checkStory({projectRoot: root, path: scenePath, text: body, revision}, sdkPath).then((result) => {
  diagnostics = result.diagnostics.length;
  return result;
});

console.log(`project ${root}\nscene   ${path.relative(root, scenePath)} (${text.length} chars)\n`);
await measure("story.check first (cold)", 1, () => check(text, 1));
await measure("story.check typing", runs, (at) => check(`${text}\n${"字".repeat(at + 1)}`, 1));
await measure("story.check after file-list change", Math.max(5, Math.floor(runs / 3)), (at) => check(`${text}\n${"字".repeat(at + 1)}`, 2 + at));
// Another scene saved meanwhile (touched on disk): its declarations count.
const other = path.join(path.dirname(scenePath), "s010.pxstory");
await measure("story.check after another save", Math.max(5, Math.floor(runs / 3)), async (at) => {
  const now = new Date(Date.now() + at * 1000);
  await utimes(other, now, now);
  await check(`${text}\n${"字".repeat(at + 1)}`, 100);
});
// Bursts: the editor fires a check per pause; superseded ones may be skipped.
await measure("story.check burst of 5 (last wins)", 5, async (at) => {
  const pending = [];
  for (let k = 0; k < 5; k += 1) pending.push(check(`${text}\n${"語".repeat(at * 5 + k + 1)}`, 100));
  await Promise.allSettled(pending);
});
console.log(`(last check reported ${diagnostics} diagnostics)\n`);

const index = JSON.parse(await readFile(path.join(root, "Story", "story.pxindex"), "utf8"));
const scenes = index.scenes.map((scene) => path.join(root, Object.values(scene.sources)[0]));
const sync = (file) => storyMethods["story.syncIds"]({projectRoot: root, path: file}, {emit: () => {}});
await measure("story.syncIds all scenes (cold)", 1, async () => {
  for (const file of scenes) await sync(file);
});
await measure("story.syncIds all scenes (warm)", 3, async () => {
  for (const file of scenes) await sync(file);
});

// --compare: the same checks through the reference (the check before it was
// cached) must report the same, scene by scene, with and without mistakes.
if (argv.includes("--compare")) {
  const {checkStory: reference} = await import(pathToFileURL(path.join(import.meta.dirname, "..", "tests", "bridge", "story-check-reference.ts")).href);
  const mistakes = ["", "\n[set nope=1]\n[jump nowhere]\n[bg no-such-bg]\n", "\n[var affection=\"x\"]\n-> scene=s999\n{unknown}\n"];
  let compared = 0;
  let reported = 0;
  for (const file of scenes.filter((_, at) => at % 30 === 7)) {
    const body = await readFile(file, "utf8");
    for (const mistake of mistakes) {
      const params = {projectRoot: root, path: file, text: body + mistake, revision: 500};
      const [now, before] = [await checkStory(params, sdkPath), await reference(params, sdkPath)];
      const strip = (result) => JSON.stringify({...result, ms: 0});
      if (strip(now) !== strip(before)) {
        console.error(`MISMATCH ${path.relative(root, file)} ${JSON.stringify(mistake)}\n  now    ${strip(now)}\n  before ${strip(before)}`);
        process.exitCode = 1;
      }
      compared += 1;
      reported += now.diagnostics.length;
    }
  }
  console.log(`compared ${compared} checks (${reported} diagnostics) with the reference: ${process.exitCode ? "MISMATCH" : "identical"}`);
}
await stopStoryWorkers?.();
process.exit(process.exitCode ?? 0);
