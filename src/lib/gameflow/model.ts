// The game's navigation as a graph: how the stock Player goes from launch
// through the startup screens to the title, from screen to screen through
// the buttons' actions, into the Story and out of it again. Every node and
// edge is read from the files the engine reads (prismatix.json settings and
// routes, the screens' button actions, Content/game.pxgame input actions,
// the story index); what no file says is the Player's default and is marked
// so. The edit helpers here return new documents; the workspace writes them.
//
// No React or app imports, so node can run it in tests.

import type {JsonValue, StudioDocument, StudioNode} from "../screens/model.ts";
import {builtInPlayerRoutes} from "../story/sdk/player-builtins.js";
import {playerActions} from "../story/sdk/player-actions.js";

// Player actions ------------------------------------------------------------------

export interface ActionValue {
  id: string;
  arguments?: Record<string, JsonValue>;
}

/** Where a button, key or setting takes the player. */
export type NavTarget =
  | {kind: "screen"; route: string}
  /** title.open: back to the title route. */
  | {kind: "title"}
  /** game.start (the entry scene) or story.start (a scene; replay.launch in screens made before it). */
  | {kind: "story"; scene?: string}
  /** game.continue: the newest save, or the load screen when there is none. */
  | {kind: "continue"}
  /** overlay.close: the screen underneath. */
  | {kind: "back"}
  | {kind: "quit"}
  | {kind: "none"};

/**
 * Routes the stock Player draws itself when the project has no screen for
 * them: the SDK's builtInPlayerRoutes but the video (part of the game) and
 * the Licenses screen (the Player's own, never copied into a project and not
 * part of the flow).
 */
export const stockScreens: readonly string[] = builtInPlayerRoutes.filter((route) => route !== "video" && route !== "licenses");

/**
 * `<route>.open` actions the Player has (the SDK's playerActions; otherwise
 * screen.open opens the route). title.open is its own target; licenses.open
 * opens the Player's own screen, which the flow does not draw.
 */
const openActions = new Set(Object.keys(playerActions).flatMap((id) => {
  const open = /^([a-z]+)\.open$/u.exec(id);
  return open && !["title", "screen", "licenses"].includes(open[1]!) ? [open[1]!] : [];
}));

/**
 * A button on the title that opens the save screen: the Player opens it only
 * in a game (engine ed3312ae), so the title (before a game, or after the story
 * ended and returned there) has nothing to save and the button does nothing.
 */
export function isSaveOnTitle(route: string, target: NavTarget): boolean {
  return route === "title" && target.kind === "screen" && target.route === "save";
}

/** Routes that are the game itself and can never be a navigation target. */
export const gameplayRoutes = new Set(["hud", "game", "video"]);

function actionId(value: unknown): ActionValue | null {
  if (typeof value === "string" && value) return {id: value};
  if (value && typeof value === "object" && !Array.isArray(value) && typeof (value as {id?: unknown}).id === "string")
    return value as ActionValue;
  return null;
}

/** What an action does to the flow; null for an action that stays on its screen (volume, save slot...). */
export function targetOfAction(value: unknown): NavTarget | null {
  const action = actionId(value);
  if (!action) return null;
  const argument = action.arguments?.argument;
  switch (action.id) {
    case "game.start": return {kind: "story"};
    case "game.continue": return {kind: "continue"};
    case "app.quit": return {kind: "quit"};
    case "title.open": return {kind: "title"};
    case "overlay.close": return {kind: "back"};
    case "screen.open": return typeof argument === "string" && argument ? {kind: "screen", route: argument} : null;
    case "replay.launch":
    case "story.start": return typeof argument === "string" && argument ? {kind: "story", scene: argument} : null;
    case "settings.page0": return {kind: "screen", route: "settings"};
    default: {
      const open = /^([a-z]+)\.open$/u.exec(action.id);
      if (open && openActions.has(open[1]!)) return {kind: "screen", route: open[1]!};
      return null;
    }
  }
}

/** The action a button needs to go to `target` (null: no action at all). */
export function actionForTarget(target: NavTarget): ActionValue | null {
  switch (target.kind) {
    case "screen":
      if (target.route === "title") return {id: "title.open", arguments: {}};
      return openActions.has(target.route) ? {id: `${target.route}.open`, arguments: {}} : {id: "screen.open", arguments: {argument: target.route}};
    case "title": return {id: "title.open", arguments: {}};
    case "story": return target.scene ? {id: "story.start", arguments: {argument: target.scene}} : {id: "game.start", arguments: {}};
    case "continue": return {id: "game.continue", arguments: {}};
    case "back": return {id: "overlay.close", arguments: {}};
    case "quit": return {id: "app.quit", arguments: {}};
    case "none": return null;
  }
}

export function sameTarget(a: NavTarget | null | undefined, b: NavTarget | null | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "screen" && b.kind === "screen") return a.route === b.route;
  if (a.kind === "story" && b.kind === "story") return (a.scene ?? "") === (b.scene ?? "");
  return true;
}

/** A stable string for a target (picker values). */
export function targetKey(target: NavTarget): string {
  if (target.kind === "screen") return `screen:${target.route}`;
  if (target.kind === "story") return target.scene ? `story:${target.scene}` : "story";
  return target.kind;
}

export function parseTargetKey(key: string): NavTarget | null {
  if (key.startsWith("screen:")) return {kind: "screen", route: key.slice(7)};
  if (key.startsWith("story:")) return {kind: "story", scene: key.slice(6)};
  if (key === "story" || key === "title" || key === "continue" || key === "back" || key === "quit" || key === "none") return {kind: key} as NavTarget;
  return null;
}

// Screens and their buttons -----------------------------------------------------

export interface FlowButton {
  /** The node's id in its layout (Studio screens), or a stable name. */
  key: string;
  name: string;
  label?: string;
  action: ActionValue;
  target: NavTarget;
}

/** Buttons whose action moves between screens (or into and out of the game). */
export function navigationButtons(nodes: readonly StudioNode[]): FlowButton[] {
  const buttons: FlowButton[] = [];
  const visit = (list: readonly StudioNode[]) => {
    for (const node of list) {
      const action = actionId(node.props.action);
      const target = action ? targetOfAction(action) : null;
      if (action && target) {
        const name = typeof node.props.name === "string" && node.props.name ? node.props.name : node.type;
        const text = typeof node.props.text === "string" && node.props.text.trim() ? node.props.text.trim() : undefined;
        buttons.push({key: node.id, name, label: text, action, target});
      }
      visit(node.children);
    }
  };
  visit(nodes);
  return buttons;
}

/** The buttons of the stock Player's own screens (BuiltinUI/*.pxui). */
export const stockButtons: Record<string, {name: string; action: string}[]> = {
  title: [
    {name: "Start", action: "game.start"}, {name: "Continue", action: "game.continue"}, {name: "Load", action: "load.open"},
    {name: "Gallery", action: "gallery.open"}, {name: "Settings", action: "settings.open"}, {name: "Quit", action: "app.quit"},
  ],
  hud: [
    {name: "Backlog", action: "backlog.open"}, {name: "Save", action: "save.open"}, {name: "Load", action: "load.open"},
    {name: "Settings", action: "settings.open"},
  ],
  backlog: [{name: "Close", action: "overlay.close"}],
  save: [{name: "Close", action: "overlay.close"}],
  load: [{name: "Close", action: "overlay.close"}],
  gallery: [{name: "Close", action: "overlay.close"}],
  settings: [{name: "Close", action: "overlay.close"}],
};

export function stockNavigationButtons(route: string): FlowButton[] {
  return (stockButtons[route] ?? []).flatMap((button) => {
    const action = {id: button.action, arguments: {}};
    const target = targetOfAction(action);
    return target ? [{key: `stock:${button.name}`, name: button.name, action, target}] : [];
  });
}

/** A copy of the layout with node `id`'s action set (null removes it). */
export function setNodeAction(doc: StudioDocument, id: string, action: ActionValue | null): StudioDocument {
  let found = false;
  const map = (list: StudioNode[]): StudioNode[] => list.map((node) => {
    if (node.id === id) {
      found = true;
      const props = {...node.props};
      if (action) props.action = {id: action.id, arguments: action.arguments ?? {}} as unknown as JsonValue;
      else delete props.action;
      return {...node, props};
    }
    const children = map(node.children);
    return children === node.children ? node : {...node, children};
  });
  const nodes = map(doc.nodes);
  if (!found) throw new Error(`node-missing:${id}`);
  return {...doc, nodes};
}

// Settings ------------------------------------------------------------------------

export type AfterStoryEnd = {kind: "stay"} | {kind: "title"} | {kind: "quit"} | {kind: "screen"; route: string};
export type RightClick = {kind: "hideHud"} | {kind: "none"} | {kind: "screen"; route: string};

export interface Navigation {
  afterStoryEnd?: string;
  gameRightClick?: string;
}

/**
 * What follows the Story's end (`[end]`, or past its last line once the
 * reader clicks): by default the game returns to the title (engine
 * 0.1.0-rc.2 on; ui-reference.md "Game flow"); `stay` keeps the last line on
 * screen.
 */
export function afterStoryEndOf(navigation: Navigation | undefined): {value: AfterStoryEnd; authored: boolean} {
  const raw = navigation?.afterStoryEnd;
  if (raw === undefined || raw === "title") return {value: {kind: "title"}, authored: raw !== undefined};
  if (raw === "stay" || raw === "quit") return {value: {kind: raw}, authored: true};
  return {value: {kind: "screen", route: raw}, authored: true};
}

export function rightClickOf(navigation: Navigation | undefined): {value: RightClick; authored: boolean} {
  const raw = navigation?.gameRightClick;
  if (raw === undefined || raw === "hideHud") return {value: {kind: "hideHud"}, authored: raw !== undefined};
  if (raw === "none") return {value: {kind: "none"}, authored: true};
  return {value: {kind: "screen", route: raw}, authored: true};
}

/**
 * player.navigation with one field changed. A value equal to the Player's
 * default is left out, and an empty object removes the setting.
 */
export function withNavigation(navigation: Navigation | undefined, field: keyof Navigation, value: string | undefined): Navigation | undefined {
  const next: Navigation = {...(navigation ?? {})};
  const isDefault = value === undefined || (field === "afterStoryEnd" ? value === "title" : value === "hideHud");
  if (isDefault) delete next[field];
  else next[field] = value;
  return Object.keys(next).length === 0 ? undefined : next;
}

export interface SplashEntry {
  scene: string;
  minimumDuration?: number;
  skippable?: boolean;
  skipAllowedAfter?: number;
  audio?: string;
  audioVariants?: string[];
  audioDelay?: number;
  transitionPreset?: string;
  transitionDuration?: number;
  enterAnimation?: string;
  exitAnimation?: string;
  [key: string]: unknown;
}

/** The route whose uiEntryPoints source is `scene` (splashes name the source path). */
export function routeOfSource(uiEntryPoints: Record<string, string> | undefined, scene: string): string | undefined {
  return Object.entries(uiEntryPoints ?? {}).find(([, source]) => source === scene)?.[0];
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/** Input actions in Content/game.pxgame that open a screen during the game. */
export interface InputActionEntry {
  id: string;
  context: string;
  keys?: string[];
  route?: string;
  uiAction?: {command: string; argument?: string};
  [key: string]: unknown;
}

/**
 * inputActions with the built-in `menu` action (Escape) opening `route`
 * during the game, or with that route removed. Keys and anything else the
 * entry declares stay.
 */
export function withMenuRoute(actions: readonly InputActionEntry[] | undefined, route: string | null): InputActionEntry[] | undefined {
  const list = [...(actions ?? [])];
  const at = list.findIndex((action) => action.id === "menu");
  if (route) {
    const base = at >= 0 ? list[at]! : {id: "menu", context: "game"};
    const {uiAction: _uiAction, ...rest} = base;
    const entry: InputActionEntry = {...rest, id: "menu", context: "game", route};
    if (at >= 0) list[at] = entry;
    else list.push(entry);
  } else if (at >= 0) {
    const {route: _route, ...rest} = list[at]!;
    // An entry that only gave the menu a route goes; one that also rebinds keys stays.
    if (Object.keys(rest).some((key) => key !== "id" && key !== "context")) list[at] = rest as InputActionEntry;
    else list.splice(at, 1);
  }
  return list.length === 0 && actions === undefined ? undefined : list;
}

// The graph -------------------------------------------------------------------------

export type ScreenStatusKind = "studio" | "detached" | "code" | "canonical" | "missing" | "stock";

export interface ScreenInfo {
  route: string;
  /** uiEntryPoints source; absent for a stock screen. */
  source?: string;
  status: ScreenStatusKind;
  /** null while the screen is still being read. */
  buttons: FlowButton[] | null;
  error?: string;
  /** A hand-written screen not read because the project is not trusted (lib/project/trust.ts): paused, not an error. */
  paused?: boolean;
}

/** Keys and gestures during the game. */
export interface KeyRow {
  id: "menu" | "rightClick" | "backlog" | "save" | `input:${string}`;
  /** Key names or a gesture, for display. */
  keys: string[];
  target: NavTarget | {kind: "hideHud"};
  /** default: the Player's own; setting: player.navigation; input: game.pxgame. */
  origin: "default" | "setting" | "input";
  editable: boolean;
}

export type FlowNode =
  | {id: "launch"; kind: "launch"; splashes: number}
  | {id: string; kind: "splash"; index: number; splash: SplashEntry; route?: string}
  | {id: string; kind: "screen"; screen: ScreenInfo; start: boolean; splashOf: number[]; registered: boolean}
  | {id: "story"; kind: "story"; entryScene?: string; keys: KeyRow[]}
  | {id: string; kind: "scene"; scene: string}
  | {id: "ending"; kind: "ending"; after: AfterStoryEnd; authored: boolean}
  | {id: "quit"; kind: "quit"; asks: boolean};

export type FlowNodeKind = FlowNode["kind"];

/** What an edge stands for, so the workspace knows what editing it writes. */
export type EdgeRef =
  | {kind: "sequence"; from: number | "launch"}
  | {kind: "button"; route: string; key: string}
  | {kind: "plays"}
  | {kind: "end"}
  | {kind: "after"}
  | {kind: "key"; row: KeyRow["id"]};

export interface FlowEdge {
  id: string;
  source: string;
  /** Handle id on the source node. */
  sourceHandle: string;
  target: string;
  ref: EdgeRef;
  /** default: the Player's own behaviour; setting / input / button: written in the project. */
  origin: "default" | "setting" | "input" | "button";
  /** The author can change it here (a Studio screen, a setting, an input action). */
  editable: boolean;
  label?: string;
}

export interface GameFlow {
  nodes: FlowNode[];
  edges: FlowEdge[];
  byId: Map<string, FlowNode>;
  /** The start screen's route (entry.ui). */
  startRoute: string;
  problems: {id: string; node?: string; message: "startMissing" | "splashUnregistered" | "targetMissing" | "saveOnTitle"; detail?: string}[];
}

export interface FlowInput {
  uiEntryPoints: Record<string, string>;
  entryUi?: string;
  settings: Record<string, unknown>;
  /** Screen info per route; routes without one are drawn as stock or missing. */
  screens: ReadonlyMap<string, ScreenInfo>;
  inputActions?: readonly InputActionEntry[];
  entryScene?: string;
  /** Scene ids the Story has (replay.launch targets are checked against them). */
  scenes?: readonly string[];
}

export const screenId = (route: string) => `screen:${route}`;
export const splashId = (index: number) => `splash:${index}`;
export const sceneId = (scene: string) => `scene:${scene}`;

/** The node a target lands on. */
export function nodeOfTarget(target: NavTarget): string | null {
  switch (target.kind) {
    case "screen": return screenId(target.route);
    case "title": return screenId("title");
    case "story": return target.scene ? sceneId(target.scene) : "story";
    case "continue": return "story";
    case "quit": return "quit";
    case "back":
    case "none": return null;
  }
}

/** Default keys of the Player's built-in game actions that open a screen. */
const builtInKeys: {id: "backlog" | "save"; keys: string[]; route: string}[] = [
  {id: "backlog", keys: ["B", "wheel ↑"], route: "backlog"},
  {id: "save", keys: ["F6"], route: "save"},
];

export function buildGameFlow(input: FlowInput): GameFlow {
  const routes = input.uiEntryPoints;
  const startRoute = input.entryUi ?? (Object.hasOwn(routes, "title") ? "title" : Object.keys(routes).sort()[0] ?? "title");
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const problems: GameFlow["problems"] = [];
  const screenNodes = new Map<string, Extract<FlowNode, {kind: "screen"}>>();

  const screen = (route: string) => {
    let node = screenNodes.get(route);
    if (node) return node;
    const registered = Object.hasOwn(routes, route);
    const info = input.screens.get(route) ?? (registered
      ? {route, source: routes[route], status: "missing" as const, buttons: []}
      : (stockScreens as readonly string[]).includes(route)
        ? {route, status: "stock" as const, buttons: stockNavigationButtons(route)}
        : {route, status: "missing" as const, buttons: []});
    node = {id: screenId(route), kind: "screen", screen: info, start: route === startRoute, splashOf: [], registered};
    screenNodes.set(route, node);
    nodes.push(node);
    return node;
  };

  // Launch and startup screens.
  const splashes = Array.isArray(input.settings["player.splashes"]) ? input.settings["player.splashes"] as SplashEntry[] : [];
  nodes.push({id: "launch", kind: "launch", splashes: splashes.length});
  let previous: {id: string; handle: string; from: number | "launch"} = {id: "launch", handle: "out", from: "launch"};
  splashes.forEach((splash, index) => {
    const route = typeof splash.scene === "string" ? routeOfSource(routes, splash.scene) : undefined;
    const id = splashId(index);
    nodes.push({id, kind: "splash", index, splash, route});
    if (!route) problems.push({id: `splash-unregistered:${index}`, node: id, message: "splashUnregistered", detail: String(splash.scene)});
    edges.push({id: `seq:${previous.from}`, source: previous.id, sourceHandle: previous.handle, target: id, ref: {kind: "sequence", from: previous.from}, origin: "setting", editable: true});
    previous = {id, handle: "out", from: index};
  });
  const start = screen(startRoute);
  if (!Object.hasOwn(routes, startRoute)) problems.push({id: "start-missing", node: start.id, message: "startMissing", detail: startRoute});
  edges.push({
    id: `seq:${previous.from}`, source: previous.id, sourceHandle: previous.handle, target: start.id,
    ref: {kind: "sequence", from: previous.from}, origin: splashes.length > 0 ? "setting" : "default", editable: false,
  });
  // Every registered screen (a screen that is only a startup screen is drawn
  // as that step), then the game.
  const splashRoutes = new Set(splashes.map((splash) => typeof splash.scene === "string" ? routeOfSource(routes, splash.scene) : undefined));
  for (const route of Object.keys(routes))
    if ((!gameplayRoutes.has(route) || route === "hud") && (!splashRoutes.has(route) || route === startRoute)) screen(route);
  const navigation = (input.settings["player.navigation"] ?? undefined) as Navigation | undefined;
  const keys: KeyRow[] = [];
  const menu = input.inputActions?.find((action) => action.id === "menu");
  keys.push({
    id: "menu", keys: menu?.keys ?? ["Esc"],
    target: menu?.route ? {kind: "screen", route: menu.route} : {kind: "none"},
    origin: menu?.route ? "input" : "default", editable: true,
  });
  const right = rightClickOf(navigation);
  keys.push({
    id: "rightClick", keys: ["right-click"],
    target: right.value.kind === "screen" ? {kind: "screen", route: right.value.route} : right.value.kind === "none" ? {kind: "none"} : {kind: "hideHud"},
    origin: right.authored ? "setting" : "default", editable: true,
  });
  for (const builtIn of builtInKeys) {
    // The engine's built-in input action for the save screen is save.open (authoring-sdk project.ts builtInInputActions).
    const authored = input.inputActions?.find((action) => action.id === (builtIn.id === "save" ? "save.open" : builtIn.id));
    keys.push({id: builtIn.id, keys: authored?.keys ?? builtIn.keys, target: {kind: "screen", route: builtIn.route}, origin: "default", editable: false});
  }
  for (const action of input.inputActions ?? []) {
    if (action.id === "menu" || !action.route || action.context !== "game") continue;
    keys.push({id: `input:${action.id}`, keys: action.keys ?? [], target: {kind: "screen", route: action.route}, origin: "input", editable: true});
  }
  nodes.push({id: "story", kind: "story", entryScene: input.entryScene, keys});
  const hud = screen("hud");
  edges.push({id: "plays", source: "story", sourceHandle: "plays", target: hud.id, ref: {kind: "plays"}, origin: "default", editable: false});

  // The end of the Story.
  const after = afterStoryEndOf(navigation);
  nodes.push({id: "ending", kind: "ending", after: after.value, authored: after.authored});
  edges.push({id: "end", source: "story", sourceHandle: "end", target: "ending", ref: {kind: "end"}, origin: "default", editable: false});
  const confirmations = input.settings["player.confirmations"];
  const asks = Boolean(confirmations && typeof confirmations === "object" && "exit" in (confirmations as object));
  nodes.push({id: "quit", kind: "quit", asks});

  const sceneNodes = new Set<string>();
  const land = (target: NavTarget): string | null => {
    if (target.kind === "screen") {
      if (gameplayRoutes.has(target.route) && target.route !== "hud") return null;
      return screen(target.route).id;
    }
    if (target.kind === "title") return screen("title").id;
    if (target.kind === "story" && target.scene) {
      const id = sceneId(target.scene);
      if (!sceneNodes.has(target.scene)) {
        sceneNodes.add(target.scene);
        nodes.push({id, kind: "scene", scene: target.scene});
        edges.push({id: `scene-plays:${target.scene}`, source: id, sourceHandle: "plays", target: "story", ref: {kind: "plays"}, origin: "default", editable: false});
      }
      return id;
    }
    return nodeOfTarget(target);
  };

  if (after.value.kind !== "stay") {
    const target = after.value.kind === "screen" ? land({kind: "screen", route: after.value.route})
      : after.value.kind === "title" ? land({kind: "title"}) : "quit";
    // Not authored: the Player's own default (back to the title), drawn as one.
    if (target) edges.push({id: "after", source: "ending", sourceHandle: "after", target, ref: {kind: "after"}, origin: after.authored ? "setting" : "default", editable: true});
  }
  for (const row of keys) {
    if (row.target.kind !== "screen") continue;
    const target = land(row.target);
    if (target) edges.push({id: `key:${row.id}`, source: "story", sourceHandle: `key:${row.id}`, target, ref: {kind: "key", row: row.id}, origin: row.origin, editable: row.editable});
  }

  // Buttons. Screens reached only through a button are added as they come up.
  for (let at = 0; at < nodes.length; at += 1) {
    const node = nodes[at]!;
    if (node.kind !== "screen") continue;
    for (const button of node.screen.buttons ?? []) {
      const target = land(button.target);
      if (!target) continue;
      edges.push({
        id: `button:${node.screen.route}:${button.key}`, source: node.id, sourceHandle: `button:${button.key}`, target,
        ref: {kind: "button", route: node.screen.route, key: button.key},
        origin: node.screen.status === "stock" ? "default" : "button",
        editable: node.screen.status === "studio",
      });
    }
  }

  // The save screen opens only in a game (engine ed3312ae): on the title, also after the story ended and returned there, save.open does nothing.
  const title = screenNodes.get("title");
  for (const button of title?.screen.buttons ?? [])
    if (isSaveOnTitle("title", button.target))
      problems.push({id: `save-on-title:${button.key}`, node: title!.id, message: "saveOnTitle", detail: button.label ?? button.name});
  for (const node of nodes)
    if (node.kind === "splash" && node.route) screenNodes.get(node.route)?.splashOf.push(node.index);
  const known = new Set(input.scenes ?? []);
  for (const node of nodes) {
    if (node.kind === "screen" && node.screen.status === "missing" && !node.registered)
      problems.push({id: `target-missing:${node.screen.route}`, node: node.id, message: "targetMissing", detail: node.screen.route});
    if (node.kind === "scene" && input.scenes && !known.has(node.scene))
      problems.push({id: `scene-missing:${node.scene}`, node: node.id, message: "targetMissing", detail: node.scene});
  }
  return {nodes, edges, byId: new Map(nodes.map((node) => [node.id, node])), startRoute, problems};
}

// Layout ------------------------------------------------------------------------------

export interface Point {
  x: number;
  y: number;
}

/**
 * Columns from left to right in the order a player meets them: launch, the
 * startup screens, the title, what the title opens, and so on. Nodes nothing
 * reaches go in a last column.
 */
export function layoutGameFlow(flow: GameFlow, heightOf: (node: FlowNode) => number, options: {columnWidth?: number; gap?: number} = {}): Map<string, Point> {
  const columnWidth = options.columnWidth ?? 340;
  const gap = options.gap ?? 36;
  const column = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const edge of flow.edges) outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
  column.set("launch", 0);
  const queue = ["launch"];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const at = column.get(id)!;
    for (const next of outgoing.get(id) ?? []) {
      if (column.has(next)) continue;
      column.set(next, at + 1);
      queue.push(next);
    }
  }
  const last = Math.max(0, ...column.values());
  for (const node of flow.nodes) if (!column.has(node.id)) column.set(node.id, last + 1);
  const byColumn = new Map<number, FlowNode[]>();
  for (const node of flow.nodes) {
    const at = column.get(node.id) ?? 0;
    byColumn.set(at, [...(byColumn.get(at) ?? []), node]);
  }
  const positions = new Map<string, Point>();
  for (const [at, list] of byColumn) {
    let y = 0;
    for (const node of list) {
      positions.set(node.id, {x: at * columnWidth, y});
      y += heightOf(node) + gap;
    }
  }
  return positions;
}
