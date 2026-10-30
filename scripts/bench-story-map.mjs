// Measures the Story map's work on a large project without a browser: the
// automatic layout, building React Flow's nodes and edges, and how many of
// them come out as new objects (React Flow draws those again) when the author
// selects a scene, searches, expands one, moves one or zooms across the
// low-detail threshold.
//
//   node --import ./tests/support/register.mjs scripts/bench-story-map.mjs <project> [--studio <checkout>] [--runs 5]
//
// The scenes come from the project's story index and are parsed as the Story
// map parses them (workspaces/flow/data.ts).

import {readFileSync} from "node:fs";
import path from "node:path";
import {performance} from "node:perf_hooks";
import {pathToFileURL} from "node:url";

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
};
const root = path.resolve(argv.find((value, at) => !value.startsWith("--") && !argv[at - 1]?.startsWith("--")) ?? "").replaceAll("\\", "/");
const studio = path.resolve(option("studio", path.resolve(import.meta.dirname, "..")));
const runs = Number(option("runs", 5));
const load = (file) => import(pathToFileURL(path.join(studio, file)).href);

const {storyFacts} = await load("src/lib/story/analyze.ts");
const {buildGraph, parsedScene, routeThrough} = await load("src/lib/flow/graph.ts");
const {layoutScenes, placeMissing, chapterKey} = await load("src/lib/flow/layout.ts");
const build = await load("src/workspaces/flow/canvas/build.ts");
const {isLowDetail, lowDetailHandle} = await load("src/lib/flow/lod.ts");

// The project ---------------------------------------------------------------------------
const manifest = JSON.parse(readFileSync(path.join(root, "prismatix.json"), "utf8"));
const index = JSON.parse(readFileSync(path.join(root, manifest.storyIndex ?? "Story/story.pxindex"), "utf8"));
const locale = manifest.defaultLocale ?? "zh-TW";
const chapterOf = new Map();
for (const chapter of index.chapters) for (const id of chapter.scenes) chapterOf.set(id, chapter.id);
const order = index.chapters.flatMap((chapter) => chapter.scenes);
const byId = new Map(index.scenes.map((scene) => [scene.id, scene]));
const scenes = order.map((id) => byId.get(id)).filter(Boolean).map((scene) => {
  const sources = Object.fromEntries(Object.entries(scene.sources).map(([key, rel]) => [key, `${root}/${rel}`]));
  return {id: scene.id, title: scene.title ?? scene.id, chapterId: chapterOf.get(scene.id) ?? null, path: sources[locale] ?? Object.values(sources)[0], sources};
});
const parsed = new Map(scenes.map((scene) => {
  const text = readFileSync(scene.path, "utf8");
  const {model, facts} = storyFacts(scene.path, text);
  return [scene.id, parsedScene(model, facts)];
}));
const graph = buildGraph({scenes, index, parsed, catalogVariables: [], uiEntries: new Set()});
const chapters = index.chapters.map((chapter) => ({id: chapter.id, title: chapter.title || chapter.id}));
const chapterOrder = chapters.map((chapter) => chapter.id);

const time = (run) => {
  const values = [];
  let result;
  for (let at = 0; at < runs; at += 1) {
    const started = performance.now();
    result = run();
    values.push(performance.now() - started);
  }
  values.sort((a, b) => a - b);
  return {ms: values[Math.floor(values.length / 2)], result};
};

// Layout ------------------------------------------------------------------------------
const expandedSet = new Set();
const missingFiles = new Set();
const sizeOf = (id) => build.estimateSceneSize(graph.byId.get(id), expandedSet.has(id), missingFiles.has(graph.byId.get(id).path));
const fullLayout = time(() => layoutScenes(graph, chapterOrder, sizeOf));
const supportsCache = layoutScenes.length >= 4;
const layoutCache = new Map();
layoutScenes(graph, chapterOrder, sizeOf, layoutCache);
// Expanding one scene changes its height: the layout runs again.
const expandOne = graph.scenes[Math.floor(graph.scenes.length / 2)].id;
const relayout = time(() => {
  expandedSet.add(expandOne);
  const result = layoutScenes(graph, chapterOrder, sizeOf, supportsCache ? layoutCache : undefined);
  expandedSet.delete(expandOne);
  layoutScenes(graph, chapterOrder, sizeOf, supportsCache ? layoutCache : undefined);
  return result;
});
const auto = fullLayout.result;
const positions = placeMissing(graph.scenes.map((scene) => scene.id), new Map(), auto, sizeOf);

// Nodes and edges ----------------------------------------------------------------------
const faceCache = new Map();
const faces = (speakers) => {
  const key = speakers.join("\u0000");
  let hit = faceCache.get(key);
  if (!hit) faceCache.set(key, hit = {faces: speakers.slice(0, 4).map((name) => ({name})), extra: Math.max(0, speakers.length - 4)});
  return hit;
};
const dataCache = new Map();
const nodeCache = new Map();
const edgeCache = new Map();
const lowCache = new WeakMap();
const stable = typeof build.stableEdges === "function";
function buildMap(state) {
  const result = build.buildSceneGraph({
    graph, chapters, unlistedTitle: "Unlisted", positions: state.positions ?? positions,
    expanded: (id) => (state.expanded ?? expandedSet).has(id), selection: state.selection ?? null, group: state.group ?? new Set(),
    highlight: state.highlight ?? {route: null, matches: null}, faces, uiEntries: new Set(), missingFiles, cache: dataCache,
  });
  return stable ? {nodes: build.stableNodes(result.nodes, nodeCache), edges: build.stableEdges(result.edges, edgeCache)} : result;
}
function lowDetail(edges) {
  if (typeof build.lowDetailEdges === "function") return build.lowDetailEdges(edges, lowCache);
  return edges.map((edge) => ({...edge, sourceHandle: lowDetailHandle(edge.sourceHandle), targetHandle: lowDetailHandle(edge.targetHandle)}));
}
const changed = (before, after) => {
  const old = new Map(before.map((item) => [item.id, item]));
  return after.filter((item) => old.get(item.id) !== item).length;
};

const first = time(() => buildMap({}));
let current = buildMap({});
const steps = [];
const step = (label, state, transform = (value) => value) => {
  const started = performance.now();
  const next = buildMap(state);
  const shownBefore = transform(current.edges);
  const shown = transform(next.edges);
  const ms = performance.now() - started;
  steps.push({label, ms, edges: changed(shownBefore, shown), nodes: changed(current.nodes, next.nodes)});
  current = next;
};
const someScene = graph.scenes[10].id;
const otherScene = graph.scenes[200 % graph.scenes.length].id;
step("rebuild, nothing changed", {});
step("select a scene", {selection: {type: "scene", id: someScene}, group: new Set([someScene])});
step("select another scene", {selection: {type: "scene", id: otherScene}, group: new Set([otherScene])});
step("show the route from it", {selection: {type: "scene", id: otherScene}, group: new Set([otherScene]), highlight: {route: routeThrough(graph, otherScene, "from"), matches: null}});
step("clear the selection", {});
const matches = new Set(graph.scenes.filter((scene, at) => at % 7 === 0).map((scene) => scene.id));
step("search (dims most scenes)", {highlight: {route: null, matches}});
step("clear the search", {});
step("expand one scene", {expanded: new Set([expandOne])});
step("collapse it", {});
const moved = new Map(positions);
moved.set(someScene, {x: positions.get(someScene).x + 40, y: positions.get(someScene).y + 10});
step("move one scene (drag saved)", {positions: moved});
step("move it back", {});
// Zooming across the low-detail threshold and back: the edges React Flow gets.
const zoom = (() => {
  const full = current.edges;
  const low = lowDetail(full);
  const lowAgain = lowDetail(full);
  return {in: changed(full, low), again: changed(low, lowAgain)};
})();

const edgeCount = current.edges.length;
const out = {
  project: root, scenes: graph.scenes.length, edges: edgeCount, chapters: chapters.length,
  layout: {fullMs: fullLayout.ms, afterExpandOneMs: relayout.ms / 2, perChapterCache: supportsCache},
  build: {firstMs: first.ms},
  steps,
  zoom: {intoLowDetail: zoom.in, backAndForthAgain: zoom.again, low: isLowDetail(0.2)},
};
if (argv.includes("--json")) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`${root}: ${out.scenes} scenes, ${out.edges} edges, ${out.chapters} chapters`);
  console.log(`layout: full ${out.layout.fullMs.toFixed(1)} ms; after expanding one scene ${out.layout.afterExpandOneMs.toFixed(1)} ms${supportsCache ? " (per-chapter cache)" : ""}`);
  console.log(`build: ${out.build.firstMs.toFixed(1)} ms`);
  console.log("edges / nodes React Flow draws again:");
  for (const item of steps) console.log(`  ${item.label.padEnd(30)} ${String(item.edges).padStart(5)} edges  ${String(item.nodes).padStart(4)} nodes  (${item.ms.toFixed(1)} ms)`);
  console.log(`  ${"zoom into low detail".padEnd(30)} ${String(zoom.in).padStart(5)} edges`);
  console.log(`  ${"zoom out and in again".padEnd(30)} ${String(zoom.again).padStart(5)} edges`);
}
void chapterKey;
