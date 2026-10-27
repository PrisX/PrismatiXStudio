// Measures `cli.exec` (bridge/methods.ts): the cost of running one CLI
// command, a fresh `node cli.js` per call (before the CLI workers) or a
// call in a long-lived worker (bridge/cli-workers.ts).
//
//   node scripts/bench-cli-exec.mjs <project> [--runs 5] [--quick 10] [--studio <checkout>]
//
// <project> should be a COPY of a real project whose CLI is located the way
// the Studio would (project node_modules first, then PRISMATIX_ENGINE_ROOT).
// It reports `validate --json` repeated (the first call also starts the
// worker), then a sequence of quick `ids --check` calls.

import path from "node:path";
import {pathToFileURL} from "node:url";

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
};
const root = path.resolve(argv.find((value, at) => !value.startsWith("--") && !argv[at - 1]?.startsWith("--")) ?? "");
const runs = Number(option("runs", 5));
const quick = Number(option("quick", 10));
const studio = path.resolve(option("studio", path.resolve(import.meta.dirname, "..")));
const {methods} = await import(pathToFileURL(path.join(studio, "bridge", "methods.ts")).href);
const workers = await import(pathToFileURL(path.join(studio, "bridge", "cli-workers.ts")).href).catch(() => null);

const exec = async (args) => {
  const started = performance.now();
  const result = await methods["cli.exec"]({projectRoot: root, args}, {emit: () => {}});
  return {ms: performance.now() - started, code: result.code, records: result.records.length};
};
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((total, value) => total + value, 0);
  return {avg: +(sum / values.length).toFixed(0), p50: +sorted[Math.floor(sorted.length / 2)].toFixed(0), min: +sorted[0].toFixed(0), max: +sorted.at(-1).toFixed(0)};
};

const located = await methods["cli.locate"]({projectRoot: root});
console.log(`cli: ${located.cli} (${located.source}), ${workers ? "workers" : "one process per call"}`);

const validate = [];
for (let at = 0; at < runs; at += 1) validate.push(await exec(["validate", root, "--json"]));
console.log(`validate x${runs}  ${validate.map((item) => item.ms.toFixed(0)).join(" ")} ms  exit ${validate.map((item) => item.code).join(",")} records ${validate[0].records}`);
console.log(`  ${JSON.stringify(stats(validate.map((item) => item.ms)))}`);
console.log(`  without the first call: ${JSON.stringify(stats(validate.slice(1).map((item) => item.ms)))}`);

const sequence = [];
const started = performance.now();
for (let at = 0; at < quick; at += 1) sequence.push(await exec(at % 2 === 0 ? ["ids", root, "--check", "--json"] : ["validate", root, "--json"]));
const total = performance.now() - started;
console.log(`sequence of ${quick} (ids --check / validate alternating): total ${total.toFixed(0)} ms, ${JSON.stringify(stats(sequence.map((item) => item.ms)))}`);

// Quick calls only, in parallel, as the workspaces fire them on open.
const parallelStarted = performance.now();
await Promise.all(Array.from({length: quick}, () => exec(["ids", root, "--check", "--json"])));
console.log(`${quick} ids --check calls at once: ${(performance.now() - parallelStarted).toFixed(0)} ms`);

await workers?.stopCliWorkers();
