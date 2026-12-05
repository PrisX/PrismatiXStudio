import type {StoryFacts} from "@/lib/story/analyze";
import type {StoryDocumentModel} from "@/lib/story/model";
import type {GameVariable, SceneInfo, StoryIndexDocument} from "@/lib/project/types";
import {cachedFlowFacts, type Ending, type FlowFacts, type Section, type VariableUseKind} from "./facts";
import {bodyRange, choiceStructure, optionRowsOf} from "@/lib/story/flat";

// The project's story as a graph: one node per scene (in reading order) and
// one edge per jump, call and choice option, resolved against the story
// index. Pure data; the workspace turns it into React Flow nodes and edges.

export interface ParsedScene {
  model: StoryDocumentModel;
  facts: StoryFacts;
  flow: FlowFacts;
}

export function parsedScene(model: StoryDocumentModel, facts: StoryFacts): ParsedScene {
  return {model, facts, flow: cachedFlowFacts(model, facts)};
}

export interface GraphScene {
  id: string;
  title: string;
  chapterId: string | null;
  path: string;
  /** Position in reading order. */
  order: number;
  entry: boolean;
  loaded: boolean;
  labels: string[];
  requiredLabels: string[];
  missingRequired: string[];
  sections: Section[];
  speakers: string[];
  lines: number;
  characters: number;
  endings: Ending[];
  /** The story can end in this scene ([end], or [jump scene=next] in the last scene). */
  endsStory: boolean;
  unreachable: boolean;
  /** The last section runs off the end of the scene. */
  runsOff: boolean;
  /** Choices whose options have lines of their own: their branches and the line where they meet again. */
  branches: SceneBranches[];
}

/** A choice with options that carry their own lines (branches inside the choice). */
export interface SceneBranches {
  /** The section it is in (null: before the first label). */
  section: string | null;
  /** The `[choice]` line. */
  line: number;
  options: {text: string; lines: number; target?: string}[];
  /** The first line after `[endchoice]`, where branches without a target go on. */
  rejoin: number;
}

/** The scene's choices with branches inside them (lib/story/flat.ts), section by section. */
export function sceneBranches(model: StoryDocumentModel, facts: StoryFacts, sections: readonly Section[]): SceneBranches[] {
  const blocks = model.blocks;
  const structure = choiceStructure(blocks);
  const result: SceneBranches[] = [];
  blocks.forEach((block, row) => {
    if (block.kind !== "choiceHead" || (structure.owner[row] ?? -1) >= 0) return;
    const options = optionRowsOf(blocks, row).flatMap((at) => {
      const option = blocks[at];
      if (option?.kind !== "option" || !option.option) return [];
      const [from, to] = bodyRange(blocks, at);
      const lines = blocks.slice(from, to).filter((item) => item.kind !== "blank" && item.kind !== "comment").length;
      return [{text: option.option.text, lines, ...(option.option.target.trim() ? {target: option.option.target.trim()} : {})}];
    });
    if (!options.some((option) => option.lines > 0)) return;
    const end = structure.end.get(row) ?? row;
    const after = blocks[end + 1];
    const line = facts.lineOf.get(block.id) ?? 0;
    result.push({
      section: sections.find((section) => row >= section.start && row <= section.end)?.label ?? null,
      line, options,
      rejoin: after ? facts.lineOf.get(after.id) ?? line : (facts.lineOf.get(blocks[end]?.id ?? "") ?? line) + 1,
    });
  });
  return result;
}

export type GraphEdgeKind = "jump" | "call" | "choice";

export interface GraphEdge {
  /** `${sceneId}~${ordinal}`: stable while the scene's text is unchanged. */
  id: string;
  sceneId: string;
  /** Index into the scene's facts.edges. */
  ordinal: number;
  kind: GraphEdgeKind;
  /** Written as scene=next. */
  next: boolean;
  sourceSection: string | null;
  /** Target scene id, or null when it cannot be resolved. */
  target: string | null;
  targetLabel: string | null;
  text?: string;
  condition: string | null;
  /** Inside an [if]. */
  conditional: boolean;
  line: number;
  broken: null | "scene" | "label" | "after-last";
  /** The name that does not resolve. */
  brokenName?: string;
  /** [jump scene=next] in the last scene: the story ends. */
  endsStory: boolean;
  /** Source and target are the same scene. */
  internal: boolean;
}

export type ProblemKind = "broken-scene" | "broken-label" | "after-last" | "unreachable" | "runs-off" | "missing-label" | "no-entry";

export interface FlowProblem {
  id: string;
  kind: ProblemKind;
  severity: "error" | "warning";
  sceneId: string;
  edgeId?: string;
  line?: number;
  name?: string;
}

export interface EndingPoint {
  sceneId: string;
  line: number;
  section: string | null;
  conditional: boolean;
  kind: "end" | "next-last";
}

export interface VariableSummary {
  name: string;
  type?: string;
  scope?: string;
  value?: string;
  /** Where it is declared ([var]) or that it comes from the game catalog. */
  declarations: {sceneId: string; line: number}[];
  catalog: boolean;
  uses: {sceneId: string; line: number; kind: VariableUseKind; section: string | null}[];
}

export interface FlowGraph {
  scenes: GraphScene[];
  byId: Map<string, GraphScene>;
  edges: GraphEdge[];
  edgesById: Map<string, GraphEdge>;
  outgoing: Map<string, GraphEdge[]>;
  incoming: Map<string, GraphEdge[]>;
  problems: FlowProblem[];
  endings: EndingPoint[];
  variables: VariableSummary[];
  entry: string | null;
  loaded: number;
  total: number;
}

export interface GraphInput {
  scenes: readonly SceneInfo[];
  index: StoryIndexDocument | null;
  parsed: ReadonlyMap<string, ParsedScene | null>;
  catalogVariables?: readonly GameVariable[];
  /** Scenes the UI starts directly (title screen buttons, replay): also roots. */
  uiEntries?: ReadonlySet<string>;
}

/** The scene after each scene in reading order (storySceneOrder in the SDK). */
export function readingOrder(scenes: readonly SceneInfo[]): Map<string, string | undefined> {
  return new Map(scenes.map((scene, index) => [scene.id, scenes[index + 1]?.id]));
}

export function buildGraph(input: GraphInput): FlowGraph {
  const {scenes, index, parsed} = input;
  const following = readingOrder(scenes);
  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const entry = index ? index.entryScene : scenes[0]?.id ?? null;
  const descriptors = new Map((index?.scenes ?? []).map((scene) => [scene.id, scene]));
  const graphScenes: GraphScene[] = [];
  const edges: GraphEdge[] = [];
  const problems: FlowProblem[] = [];
  const endings: EndingPoint[] = [];
  const variables = new Map<string, VariableSummary>();
  const pendingReads: {sceneId: string; name: string; line: number; kind: VariableUseKind; section: string | null}[] = [];
  let loaded = 0;

  const variable = (name: string) => {
    let entry = variables.get(name);
    if (!entry) {
      entry = {name, declarations: [], catalog: false, uses: []};
      variables.set(name, entry);
    }
    return entry;
  };
  for (const item of input.catalogVariables ?? []) {
    const entry = variable(item.name);
    entry.catalog = true;
    entry.type = item.type;
    entry.scope = item.scope;
    entry.value = item.default === undefined ? undefined : String(item.default);
  }

  scenes.forEach((scene, order) => {
    const data = parsed.get(scene.id) ?? null;
    const requiredLabels = [...(descriptors.get(scene.id)?.requiredLabels ?? [])];
    const labels = data ? data.facts.labels.map((label) => label.name) : [];
    const labelSet = new Set(labels);
    if (data) loaded += 1;
    const graphScene: GraphScene = {
      id: scene.id, title: scene.title, chapterId: scene.chapterId, path: scene.path, order,
      entry: scene.id === entry, loaded: data !== null, labels, requiredLabels,
      missingRequired: data ? requiredLabels.filter((label) => !labelSet.has(label)) : [],
      sections: data?.flow.sections ?? [],
      speakers: data?.facts.speakers ?? [],
      lines: data?.facts.lines ?? 0,
      characters: data?.facts.characters ?? 0,
      endings: data?.flow.endings ?? [],
      endsStory: (data?.flow.endings.length ?? 0) > 0,
      unreachable: false,
      runsOff: false,
      branches: data ? sceneBranches(data.model, data.facts, data.flow.sections) : [],
    };
    graphScenes.push(graphScene);
    if (!data) return;

    const last = data.flow.sections.at(-1);
    graphScene.runsOff = last !== undefined && last.fallsThrough && (last.hasContent || data.flow.sections.length === 1);
    for (const ending of data.flow.endings) endings.push({sceneId: scene.id, ...ending, kind: "end"});
    for (const missing of graphScene.missingRequired)
      problems.push({id: `missing:${scene.id}:${missing}`, kind: "missing-label", severity: "error", sceneId: scene.id, name: missing});

    data.facts.edges.forEach((fact, ordinal) => {
      if (fact.kind === "next") return;
      const id = `${scene.id}~${ordinal}`;
      const named = fact.scene;
      let target: string | null = scene.id;
      let broken: GraphEdge["broken"] = null;
      let brokenName: string | undefined;
      let isNext = false;
      let endsStory = false;
      if (named !== undefined) {
        if (named === "next" && !sceneIds.has("next")) {
          isNext = true;
          const after = following.get(scene.id);
          if (after !== undefined) target = after;
          else if (fact.kind === "jump" && !fact.label) {
            target = null;
            endsStory = true;
          } else {
            target = null;
            broken = "after-last";
          }
        } else if (sceneIds.has(named)) target = named;
        else {
          target = null;
          broken = "scene";
          brokenName = named;
        }
      }
      const targetLabel = fact.label ?? null;
      if (target !== null && targetLabel !== null) {
        const targetData = parsed.get(target);
        if (targetData && !targetData.facts.labels.some((label) => label.name === targetLabel)) {
          broken = "label";
          brokenName = targetLabel;
        }
      }
      const edge: GraphEdge = {
        id, sceneId: scene.id, ordinal, kind: fact.kind, next: isNext,
        sourceSection: data.flow.edgeSection[ordinal] ?? null,
        target, targetLabel,
        text: fact.text, condition: fact.condition ?? null, conditional: fact.conditional, line: fact.line,
        broken, brokenName, endsStory, internal: target === scene.id,
      };
      edges.push(edge);
      if (endsStory) {
        graphScene.endsStory = true;
        endings.push({sceneId: scene.id, line: fact.line, section: edge.sourceSection, conditional: fact.conditional, kind: "next-last"});
      }
      if (broken === "scene") problems.push({id: `broken:${id}`, kind: "broken-scene", severity: "error", sceneId: scene.id, edgeId: id, line: fact.line, name: brokenName});
      else if (broken === "label") problems.push({id: `broken:${id}`, kind: "broken-label", severity: "error", sceneId: scene.id, edgeId: id, line: fact.line, name: brokenName});
      else if (broken === "after-last") problems.push({id: `broken:${id}`, kind: "after-last", severity: "error", sceneId: scene.id, edgeId: id, line: fact.line});
    });

    for (const use of data.flow.variableUses) {
      if (use.kind === "declare") {
        const declared = data.facts.variables.find((item) => item.name === use.name && item.line === use.line);
        const entry = variable(use.name);
        entry.declarations.push({sceneId: scene.id, line: use.line});
        if (declared) {
          entry.value ??= declared.value;
          entry.type ??= declared.type ?? inferType(declared.value);
          entry.scope ??= declared.scope ?? "session";
        }
      } else if (use.kind === "set" || variables.has(use.name) || data.facts.variables.some((item) => item.name === use.name)) {
        variable(use.name).uses.push({sceneId: scene.id, line: use.line, kind: use.kind, section: use.section});
      } else {
        // Reads of names nobody declares may be functions or typos; keep them
        // aside and attach them once every scene is known.
        pendingReads.push({sceneId: scene.id, ...use});
      }
    }
  });

  for (const read of pendingReads) {
    const entry = variables.get(read.name);
    if (entry) entry.uses.push({sceneId: read.sceneId, line: read.line, kind: read.kind, section: read.section});
  }

  const byId = new Map(graphScenes.map((scene) => [scene.id, scene]));
  const outgoing = new Map<string, GraphEdge[]>();
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    pushTo(outgoing, edge.sceneId, edge);
    if (edge.target !== null && edge.broken !== "scene") pushTo(incoming, edge.target, edge);
  }

  if (entry !== null && !byId.has(entry))
    problems.unshift({id: "no-entry", kind: "no-entry", severity: "error", sceneId: entry, name: entry});

  // Reachability is only meaningful once every scene has been read.
  if (loaded === scenes.length && entry !== null && byId.has(entry)) {
    const roots = [entry, ...[...(input.uiEntries ?? [])].filter((id) => byId.has(id))];
    const reached = reachable(roots, outgoing);
    for (const scene of graphScenes) {
      if (reached.has(scene.id)) continue;
      scene.unreachable = true;
      problems.push({id: `unreachable:${scene.id}`, kind: "unreachable", severity: "warning", sceneId: scene.id});
    }
  }
  for (const scene of graphScenes)
    if (scene.runsOff) problems.push({id: `runs-off:${scene.id}`, kind: "runs-off", severity: "warning", sceneId: scene.id});

  const sortedVariables = [...variables.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {
    scenes: graphScenes, byId, edges, edgesById: new Map(edges.map((edge) => [edge.id, edge])), outgoing, incoming,
    problems, endings, variables: sortedVariables, entry, loaded, total: scenes.length,
  };
}

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function inferType(value: string): string {
  if (value === "true" || value === "false") return "boolean";
  if (/^-?\d+$/u.test(value)) return "integer";
  if (/^-?(?:\d+\.\d*|\.\d+|\d+)(?:e[-+]?\d+)?$/iu.test(value)) return "number";
  return "string";
}

/** Scenes reachable from `starts` along resolved edges. */
export function reachable(starts: readonly string[], outgoing: ReadonlyMap<string, readonly GraphEdge[]>): Set<string> {
  const seen = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const edge of outgoing.get(current) ?? []) {
      if (edge.target === null || edge.broken === "scene" || seen.has(edge.target)) continue;
      seen.add(edge.target);
      queue.push(edge.target);
    }
  }
  return seen;
}

/** Scenes that can reach `goal` (walking edges backwards). */
export function reaching(goal: string, incoming: ReadonlyMap<string, readonly GraphEdge[]>): Set<string> {
  const seen = new Set<string>([goal]);
  const queue = [goal];
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const edge of incoming.get(current) ?? []) {
      if (seen.has(edge.sceneId)) continue;
      seen.add(edge.sceneId);
      queue.push(edge.sceneId);
    }
  }
  return seen;
}

export type RouteMode = "off" | "to" | "from";

/** The scenes and edges on a route through `selected`. */
export function routeThrough(graph: FlowGraph, selected: string, mode: RouteMode): {scenes: Set<string>; edges: Set<string>} | null {
  if (mode === "off" || !graph.byId.has(selected)) return null;
  const edges = new Set<string>();
  if (mode === "to") {
    const fromEntry = graph.entry ? reachable([graph.entry], graph.outgoing) : new Set<string>();
    const toGoal = reaching(selected, graph.incoming);
    const scenes = new Set([...toGoal].filter((id) => fromEntry.has(id)));
    scenes.add(selected);
    for (const edge of graph.edges)
      if (edge.target !== null && scenes.has(edge.sceneId) && scenes.has(edge.target) && edge.sceneId !== selected) edges.add(edge.id);
    return {scenes, edges};
  }
  const scenes = reachable([selected], graph.outgoing);
  for (const edge of graph.edges) if (scenes.has(edge.sceneId) && edge.target !== null) edges.add(edge.id);
  return {scenes, edges};
}

// Label graph -------------------------------------------------------------------

/** One node per label section of a single Story (for projects without an index). */
export interface LabelNodeInfo {
  /** "@top" for the lines before the first label. */
  key: string;
  label: string | null;
  line: number;
  hasContent: boolean;
  fallsThrough: boolean;
  endings: Ending[];
  first: boolean;
  unreachable: boolean;
}

export interface LabelEdgeInfo {
  id: string;
  kind: GraphEdgeKind | "fall";
  source: string;
  /** Label key, or null when it leaves the Story (scene=...). */
  target: string | null;
  edge?: GraphEdge;
}

export const topKey = "@top";

export function sectionKey(label: string | null): string {
  return label ?? topKey;
}

export function buildLabelGraph(graph: FlowGraph, sceneId: string): {nodes: LabelNodeInfo[]; edges: LabelEdgeInfo[]} {
  const scene = graph.byId.get(sceneId);
  if (!scene) return {nodes: [], edges: []};
  const sections = scene.sections.filter((section, index) => section.label !== null || section.hasContent || index > 0 || scene.sections.length === 1);
  const nodes: LabelNodeInfo[] = sections.map((section, index) => ({
    key: sectionKey(section.label), label: section.label, line: section.line, hasContent: section.hasContent,
    fallsThrough: section.fallsThrough, endings: scene.endings.filter((ending) => ending.section === section.label),
    first: index === 0, unreachable: false,
  }));
  const keys = new Set(nodes.map((node) => node.key));
  const edges: LabelEdgeInfo[] = [];
  nodes.forEach((node, index) => {
    const next = nodes[index + 1];
    if (node.fallsThrough && next) edges.push({id: `fall:${node.key}`, kind: "fall", source: node.key, target: next.key});
  });
  for (const edge of graph.outgoing.get(sceneId) ?? []) {
    const source = sectionKey(edge.sourceSection);
    const internal = edge.target === sceneId && !edge.next;
    const target = internal ? (edge.targetLabel === null ? nodes[0]?.key ?? null : keys.has(edge.targetLabel) ? edge.targetLabel : null) : null;
    edges.push({id: edge.id, kind: edge.kind, source: keys.has(source) ? source : nodes[0]?.key ?? source, target, edge});
  }
  // Reachability inside the Story, from its first section.
  const out = new Map<string, string[]>();
  for (const edge of edges) if (edge.target) pushTo(out, edge.source, edge.target);
  const start = nodes[0]?.key;
  if (start) {
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const current = queue.pop()!;
      for (const next of out.get(current) ?? []) if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
    for (const node of nodes) node.unreachable = !seen.has(node.key);
  }
  return {nodes, edges};
}
