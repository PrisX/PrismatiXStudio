// The Story map hands React Flow the same objects for what did not change
// (src/workspaces/flow/canvas/build.ts stableEdges, stableNodes,
// lowDetailEdges), and lays out again only the chapters that changed
// (src/lib/flow/layout.ts layoutScenes with a cache).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {storyFacts} from "../../src/lib/story/analyze.ts";
import {buildGraph, parsedScene, type FlowGraph} from "../../src/lib/flow/graph.ts";
import {layoutScenes, placeMissing, type ChapterLayout, type Point} from "../../src/lib/flow/layout.ts";
import {
  buildSceneGraph, estimateSceneSize, lowDetailEdges, sameEdge, sameNode, stableEdges, stableNodes, type Highlight,
} from "../../src/workspaces/flow/canvas/build.ts";
import type {StoryFlowEdge} from "../../src/workspaces/flow/canvas/edge-style.ts";
import type {FlowNode, SceneNodeData} from "../../src/workspaces/flow/canvas/nodes.tsx";
import type {Selection} from "../../src/workspaces/flow/ui.ts";

const root = "/work/game";

/** Three chapters of four scenes; each jumps on, offers a choice back to its chapter's first, and has two labels. */
function project(): {graph: FlowGraph; chapters: {id: string; title: string}[]} {
  const chapters = ["c1", "c2", "c3"].map((id) => ({id, title: id.toUpperCase()}));
  const ids = chapters.flatMap((chapter) => [0, 1, 2, 3].map((at) => `${chapter.id}s${at}`));
  const scenes = ids.map((id) => ({id, title: id, chapterId: id.slice(0, 2), path: `${root}/Story/${id}.pxstory`, sources: {en: `${root}/Story/${id}.pxstory`}}));
  const index = {
    entryScene: ids[0]!,
    chapters: chapters.map((chapter) => ({id: chapter.id, title: chapter.title, scenes: ids.filter((id) => id.startsWith(chapter.id))})),
    scenes: ids.map((id) => ({id, title: id, sources: {en: `Story/${id}.pxstory`}})),
  };
  const parsed = new Map(scenes.map((scene, at) => {
    const first = `${scene.chapterId}s0`;
    const text = [
      "*start", `${scene.id} begins.`, "[choice]", `- Again -> scene=${first}`, `- On -> scene=next`, "[endchoice]",
      "*later", "Some time passes.", at % 4 === 3 ? "[jump scene=next]" : `[jump scene=${ids[at + 1]}]`, "",
    ].join("\n");
    const {model, facts} = storyFacts(scene.path, text);
    return [scene.id, parsedScene(model, facts)];
  }));
  // A story index document in its minimal form.
  return {graph: buildGraph({scenes, index: index as never, parsed, catalogVariables: [], uiEntries: new Set()}), chapters};
}

interface View {
  selection?: Selection | null;
  group?: Set<string>;
  expanded?: Set<string>;
  highlight?: Highlight;
  positions?: Map<string, Point>;
}

function mapBuilder(graph: FlowGraph, chapters: {id: string; title: string}[]) {
  const size = (expanded: Set<string>) => (id: string) => estimateSceneSize(graph.byId.get(id)!, expanded.has(id), false);
  const auto = layoutScenes(graph, chapters.map((chapter) => chapter.id), size(new Set()));
  const positions = placeMissing(graph.scenes.map((scene) => scene.id), new Map(), auto, size(new Set()));
  const dataCache = new Map<string, SceneNodeData>();
  const nodeCache = new Map<string, FlowNode>();
  const edgeCache = new Map<string, StoryFlowEdge>();
  const faces = () => ({faces: [], extra: 0});
  return (view: View = {}) => {
    const built = buildSceneGraph({
      graph, chapters, unlistedTitle: "Unlisted", positions: view.positions ?? positions, expanded: (id) => (view.expanded ?? new Set()).has(id),
      selection: view.selection ?? null, group: view.group ?? new Set(), highlight: view.highlight ?? {route: null, matches: null},
      faces, uiEntries: new Set(), missingFiles: new Set(), cache: dataCache,
    });
    return {nodes: stableNodes(built.nodes, nodeCache), edges: stableEdges(built.edges, edgeCache), positions};
  };
}

const redrawn = <T extends {id: string}>(before: readonly T[], after: readonly T[]) => {
  const old = new Map(before.map((item) => [item.id, item]));
  return after.filter((item) => old.get(item.id) !== item).map((item) => item.id).sort();
};

test("a rebuild where nothing changed hands back every node and edge as it was", () => {
  const {graph, chapters} = project();
  const build = mapBuilder(graph, chapters);
  const first = build();
  assert.ok(first.edges.length >= 30);
  const again = build();
  assert.deepEqual(redrawn(first.edges, again.edges), []);
  assert.deepEqual(redrawn(first.nodes, again.nodes), []);
});

test("selecting a scene redraws only it and its own connections", () => {
  const {graph, chapters} = project();
  const build = mapBuilder(graph, chapters);
  const first = build();
  const selected = build({selection: {type: "scene", id: "c2s1"}, group: new Set(["c2s1"])});
  const touching = graph.edges.filter((edge) => !edge.endsStory && (edge.sceneId === "c2s1" || edge.target === "c2s1")).map((edge) => edge.id).sort();
  assert.ok(touching.length >= 3);
  assert.deepEqual(redrawn(first.edges, selected.edges), touching);
  assert.deepEqual(redrawn(first.nodes, selected.nodes), ["c2s1"]);
  for (const id of touching) assert.equal(selected.edges.find((edge) => edge.id === id)!.data!.emphasis, "active");
  // Selecting another: the old one's connections go back, the new one's light up.
  const other = build({selection: {type: "edge", id: touching[0]!}});
  assert.ok(redrawn(selected.edges, other.edges).includes(touching[0]!));
  assert.equal(other.edges.find((edge) => edge.id === touching[0])!.selected, true);
});

test("moving one scene changes only that node; expanding one redraws only its connections", () => {
  const {graph, chapters} = project();
  const build = mapBuilder(graph, chapters);
  const first = build();
  const moved = new Map(first.positions);
  moved.set("c1s2", {x: 999, y: 999});
  const after = build({positions: moved});
  assert.deepEqual(redrawn(first.nodes, after.nodes), ["c1s2"]);
  assert.deepEqual(redrawn(first.edges, after.edges), [], "an edge's ends follow its nodes inside React Flow");
  const expanded = build({expanded: new Set(["c3s0"]), positions: moved});
  assert.deepEqual(redrawn(after.nodes, expanded.nodes), ["c3s0"]);
  const changed = redrawn(after.edges, expanded.edges);
  assert.ok(changed.length > 0);
  for (const id of changed) {
    const edge = graph.edgesById.get(id)!;
    assert.ok(edge.sceneId === "c3s0" || edge.target === "c3s0", `${id} belongs to the expanded scene`);
  }
});

test("equal edges and nodes are told apart from changed ones field by field", () => {
  const edge: StoryFlowEdge = {
    id: "a~0", type: "story", source: "a", target: "b", sourceHandle: "out", targetHandle: "in", selected: false, zIndex: 0,
    data: {kind: "choice", next: false, text: "Go", condition: null, conditional: false, broken: false, loop: false, emphasis: "normal"},
    markerEnd: {type: "arrowclosed" as never, color: "#eac36a9e", width: 13, height: 13, strokeWidth: 1},
  };
  const copy = structuredClone(edge);
  assert.equal(sameEdge(edge, copy), true);
  assert.equal(sameEdge(edge, {...copy, selected: true}), false);
  assert.equal(sameEdge(edge, {...copy, targetHandle: "in:night"}), false);
  assert.equal(sameEdge(edge, {...copy, data: {...copy.data!, text: "Stay"}}), false);
  assert.equal(sameEdge(edge, {...copy, data: {...copy.data!, emphasis: "dim"}}), false);
  assert.equal(sameEdge(edge, {...copy, markerEnd: {...(copy.markerEnd as object), color: "#52a8ff"} as never}), false);
  assert.equal(sameEdge(edge, {...copy, selectable: false}), false, "a field only one of them has");

  const node = {id: "a", type: "ghost", position: {x: 1, y: 2}, data: {name: "x", reason: "scene"}, draggable: false} as FlowNode;
  assert.equal(sameNode(node, structuredClone(node)), true);
  assert.equal(sameNode(node, {...node, position: {x: 1, y: 3}} as FlowNode), false);
  assert.equal(sameNode(node, {...node, data: {name: "y", reason: "scene"}} as FlowNode), false);
  assert.equal(sameNode(node, {...node, selected: true} as FlowNode), false);
});

test("the low-detail edges of the same edges are the same objects", () => {
  const {graph, chapters} = project();
  const build = mapBuilder(graph, chapters);
  const expanded = build({expanded: new Set(["c1s0", "c1s1"])});
  const cache = new WeakMap<StoryFlowEdge, StoryFlowEdge>();
  const low = lowDetailEdges(expanded.edges, cache);
  assert.ok(low.some((edge, at) => edge !== expanded.edges[at]), "some per-label handles fall back to in and out");
  for (const edge of low) {
    assert.ok(edge.sourceHandle === "out" || edge.sourceHandle === "in");
    assert.ok(edge.targetHandle === "in" || edge.targetHandle === "out");
  }
  const again = lowDetailEdges(expanded.edges, cache);
  assert.deepEqual(redrawn(low, again), []);
  // Edges whose handles do not change are not copied at all.
  const plain = build();
  assert.deepEqual(redrawn(plain.edges, lowDetailEdges(plain.edges, cache)), []);
});

test("a cached layout is the full layout, and only the chapter that changed is laid out again", () => {
  const {graph, chapters} = project();
  const order = chapters.map((chapter) => chapter.id);
  const size = (expanded: Set<string>) => (id: string) => estimateSceneSize(graph.byId.get(id)!, expanded.has(id), false);
  const cache = new Map<string, ChapterLayout>();
  assert.deepEqual(layoutScenes(graph, order, size(new Set()), cache), layoutScenes(graph, order, size(new Set())));
  const before = new Map(cache);
  const expanded = new Set(["c2s2"]);
  assert.deepEqual(layoutScenes(graph, order, size(expanded), cache), layoutScenes(graph, order, size(expanded)));
  assert.equal(cache.get("c1"), before.get("c1"), "chapter 1 kept its layout");
  assert.equal(cache.get("c3")!.local, before.get("c3")!.local, "chapter 3 kept its layout (it only moves down)");
  assert.notEqual(cache.get("c2")!.local, before.get("c2")!.local, "chapter 2 was laid out again");
  // A chapter left out of the order still has its scenes: they keep their chapter and layout.
  layoutScenes(graph, ["c1", "c2"], size(expanded), cache);
  assert.ok(cache.has("c3"), "its scenes still exist (unlisted at the end)");
});
