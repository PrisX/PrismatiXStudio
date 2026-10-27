// Measures the editing paths of the Studio's Story model without a browser:
//   - undo memory: 300 history entries of a large scene, kept whole (before)
//     and as splices (src/lib/project/history-store.ts);
//   - the parse per edit: a full parseStoryText (before) and the incremental
//     re-parse around the change (src/lib/story/incremental.ts).
//
//   node --expose-gc scripts/bench-editing.mjs [scene.pxstory]
//
// Without a scene it uses a generated one; the large case repeats it to ~1 MB.

import {readFileSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";

const studio = path.resolve(import.meta.dirname, "..");
const load = (file) => import(pathToFileURL(path.join(studio, file)).href);
const {TextStack, StepStack} = await load("src/lib/project/history-store.ts");
const {parseStoryText} = await load("src/lib/story/parse.ts");
const {reparseStory} = await load("src/lib/story/incremental.ts");

const sceneFile = process.argv[2];
const scene = sceneFile ? readFileSync(sceneFile, "utf8")
  : Array.from({length: 400}, (_, at) => (at % 9 === 0 ? "" : at % 9 === 1 ? "@guide" : at % 13 === 0 ? "[bg room-dusk]" : `第 ${at} 行，窗外的天空正在變色。`)).join("\n") + "\n";
const large = Array.from({length: Math.ceil(1_000_000 / scene.length)}, () => scene).join("");

let seed = 7;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
/** Types one character somewhere, as an author would. */
const typed = (text) => {
  const at = Math.floor(random() * text.length);
  return text.slice(0, at) + "字" + text.slice(at);
};

const heap = () => {
  globalThis.gc?.();
  globalThis.gc?.();
  return process.memoryUsage().heapUsed;
};
const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

if (!globalThis.gc) console.log("(run with --expose-gc for heap numbers)\n");

// Undo memory ------------------------------------------------------------------------
{
  // Flatten each text, as an editor's own text would be.
  const flat = (text) => JSON.parse(JSON.stringify(text));
  const steps = 300;
  /** Heap kept by `steps` recorded edits (the history and the current text). */
  const measure = (record) => {
    const base = heap();
    let text = flat(large);
    const kept = [];
    for (let at = 0; at < steps; at += 1) {
      const next = flat(typed(text));
      record(kept, text, next);
      text = next;
    }
    const bytes = heap() - base;
    return {bytes, kept};
  };
  const whole = measure((kept, before) => kept.push({text: before}));
  const textStack = new TextStack();
  const splices = measure((_kept, before) => textStack.push({text: before}));
  const stepStack = new StepStack();
  const stepped = measure((_kept, before, after) => stepStack.push({texts: new Map([["scene", {before, after}]])}));
  console.log(`undo memory, ${steps} entries of a ${(large.length / 1e6).toFixed(2)}M-character scene (history plus the current text):`);
  console.log(`  whole texts (before)      ${mb(whole.bytes)}`);
  console.log(`  text stack (after)        ${mb(splices.bytes)}  (${textStack.footprint()} characters held)`);
  console.log(`  workspace steps (after)   ${mb(stepped.bytes)}  (${stepStack.footprint()} characters held)
`);
}

// Parse per edit -----------------------------------------------------------------------
for (const [name, source] of [["400-line scene", scene], ["1 MB scene", large]]) {
  let text = source;
  let model = parseStoryText(text);
  const full = [];
  const incremental = [];
  for (let at = 0; at < 40; at += 1) {
    const next = typed(text);
    let started = performance.now();
    parseStoryText(next);
    full.push(performance.now() - started);
    started = performance.now();
    const reparsed = reparseStory({text, model}, next);
    incremental.push(performance.now() - started);
    text = next;
    model = reparsed;
  }
  const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(2);
  console.log(`parse per typed character, ${name}: full ${median(full)} ms, incremental ${median(incremental)} ms (medians of 40)`);
}
