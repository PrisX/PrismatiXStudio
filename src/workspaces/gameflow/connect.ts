import {toast} from "sonner";
import {useProject} from "@/lib/project/store";
import {
  gameplayRoutes, isSaveOnTitle, parseTargetKey, stockScreens, targetKey, type FlowNode, type GameFlow, type NavTarget,
} from "@/lib/gameflow/model";
import {
  retargetButton, setAfterStoryEnd, setInputRoute, setMenuRoute, setRightClick, targetText, tr,
} from "./actions";

// What a row's handle may point at, and what pointing it there writes. A row
// is a button of a Studio screen (its action), the end of the Story
// (afterStoryEnd), or a key during the game (Esc, right click, an authored
// input action). Dragging from the handle, picking on the canvas and the
// inspector's pickers all end here.

export type RowKind =
  | {kind: "button"; route: string; key: string; name: string; editable: boolean; current: NavTarget}
  | {kind: "after"; current: string}
  | {kind: "menu"; current: string | null}
  | {kind: "rightClick"; current: string}
  | {kind: "input"; id: string; current: string}
  | {kind: "fixed"};

export function rowOf(flow: GameFlow, source: string, handle: string): RowKind {
  const node = flow.byId.get(source);
  if (!node) return {kind: "fixed"};
  if (node.kind === "screen" && handle.startsWith("button:")) {
    const key = handle.slice(7);
    const button = node.screen.buttons?.find((item) => item.key === key);
    if (!button) return {kind: "fixed"};
    return {kind: "button", route: node.screen.route, key, name: button.label ?? button.name, editable: node.screen.status === "studio", current: button.target};
  }
  if (node.kind === "ending" && handle === "after") {
    const after = node.after;
    return {kind: "after", current: after.kind === "screen" ? `screen:${after.route}` : after.kind};
  }
  if (node.kind === "story" && handle.startsWith("key:")) {
    const row = node.keys.find((item) => `key:${item.id}` === handle);
    if (!row || !row.editable) return {kind: "fixed"};
    const current = row.target.kind === "screen" ? `screen:${row.target.route}` : row.target.kind;
    if (row.id === "menu") return {kind: "menu", current: row.target.kind === "screen" ? current : null};
    if (row.id === "rightClick") return {kind: "rightClick", current};
    if (row.id.startsWith("input:")) return {kind: "input", id: row.id.slice(6), current};
  }
  return {kind: "fixed"};
}

/** Every screen route a row could go to (registered, then stock ones not yet registered). */
export function screenRoutes(): string[] {
  const routes = Object.keys(useProject.getState().manifest?.uiEntryPoints ?? {});
  return [...routes, ...stockScreens.filter((route) => !routes.includes(route))].filter((route) => !gameplayRoutes.has(route));
}

export interface TargetOption {
  key: string;
  label: string;
  group: "screens" | "game" | "other";
}

/** The destinations a row offers, as picker options (values are target keys). */
export function targetOptions(row: RowKind, scenes: readonly string[]): TargetOption[] {
  const screens = (exclude: string[] = []) => screenRoutes().filter((route) => !exclude.includes(route))
    .map((route): TargetOption => ({key: `screen:${route}`, label: route, group: "screens"}));
  switch (row.kind) {
    case "button":
      return [
        // The title has no game to save (engine ed3312ae): its buttons are not offered the save screen.
        ...screens(row.route === "title" ? ["title", "save"] : ["title"]),
        {key: "title", label: tr("target.title"), group: "screens"},
        {key: "story", label: tr("target.story"), group: "game"},
        ...scenes.map((scene): TargetOption => ({key: `story:${scene}`, label: tr("target.storyScene", {scene}), group: "game"})),
        {key: "continue", label: tr("target.continue"), group: "game"},
        {key: "back", label: tr("target.back"), group: "other"},
        {key: "quit", label: tr("target.quit"), group: "other"},
        {key: "none", label: tr("target.none"), group: "other"},
      ];
    case "after":
      return [
        // The Player returns to the title by default (engine 0.1.0-rc.2 on).
        {key: "title", label: `${tr("target.title")} (${tr("origin.default")})`, group: "screens"},
        ...screens(["title"]),
        {key: "stay", label: tr("target.stay"), group: "other"},
        {key: "quit", label: tr("target.quit"), group: "other"},
      ];
    case "menu":
      return [{key: "none", label: `${tr("target.none")} (${tr("origin.default")})`, group: "other"}, ...screens(["title"])];
    case "rightClick":
      return [
        {key: "hideHud", label: `${tr("target.hideHud")} (${tr("origin.default")})`, group: "other"},
        {key: "none", label: tr("target.none"), group: "other"},
        ...screens(["title"]),
      ];
    case "input":
      return screens(["title"]);
    case "fixed":
      return [];
  }
}

/** The target a click or drop on `nodeId` means, if any. */
export function targetOfNode(node: FlowNode | undefined): NavTarget | null {
  if (!node) return null;
  switch (node.kind) {
    case "screen": return node.screen.route === "title" ? {kind: "title"} : {kind: "screen", route: node.screen.route};
    case "story": return {kind: "story"};
    case "scene": return {kind: "story", scene: node.scene};
    case "quit": return {kind: "quit"};
    default: return null;
  }
}

/** Points a row at a target key (one of targetOptions). Returns false when the row cannot go there. */
export async function setRowTarget(row: RowKind, key: string): Promise<boolean> {
  switch (row.kind) {
    case "button": {
      if (!row.editable) {
        toast(tr("toast.readOnly"));
        return false;
      }
      const target = parseTargetKey(key);
      if (!target || targetKey(target) === targetKey(row.current)) return false;
      if (isSaveOnTitle(row.route, target)) {
        toast(tr("toast.noSaveOnTitle"));
        return false;
      }
      return retargetButton(row.route, row.key, row.name, target);
    }
    case "after": {
      if (key === row.current) return false;
      if (key === "stay" || key === "title" || key === "quit") return setAfterStoryEnd(key, targetText({kind: key} as NavTarget | {kind: "stay"}));
      if (key.startsWith("screen:")) return setAfterStoryEnd(key.slice(7), key.slice(7));
      return false;
    }
    case "menu": {
      if (key === "none") return row.current === null ? false : setMenuRoute(null, tr("target.none"));
      if (!key.startsWith("screen:") || key === row.current) return false;
      return setMenuRoute(key.slice(7), key.slice(7));
    }
    case "rightClick": {
      if (key === row.current) return false;
      if (key === "hideHud" || key === "none") return setRightClick(key, targetText({kind: key} as {kind: "hideHud"} | NavTarget));
      if (key.startsWith("screen:")) return setRightClick(key.slice(7), key.slice(7));
      return false;
    }
    case "input": {
      if (!key.startsWith("screen:") || key === row.current) return false;
      return setInputRoute(row.id, key.slice(7));
    }
    case "fixed":
      return false;
  }
}

/** A drop of a row's connection on a node. */
export function connectRowTo(flow: GameFlow, source: string, handle: string, nodeId: string): Promise<boolean> {
  const row = rowOf(flow, source, handle);
  const target = targetOfNode(flow.byId.get(nodeId));
  if (row.kind === "fixed") return Promise.resolve(false);
  if (!target) {
    toast(tr("toast.cannotTarget"));
    return Promise.resolve(false);
  }
  const key = targetKey(target);
  if (row.kind === "button" && isSaveOnTitle(row.route, target)) {
    toast(tr("toast.noSaveOnTitle"));
    return Promise.resolve(false);
  }
  const allowed = targetOptions(row, target.kind === "story" && target.scene ? [target.scene] : []).some((option) => option.key === key);
  if (!allowed) {
    toast(tr("toast.cannotTarget"));
    return Promise.resolve(false);
  }
  return setRowTarget(row, key);
}

/** What Delete (or Back to default) does to a row: the Player's default, or no action for a button. */
export function resetRow(row: RowKind): Promise<boolean> {
  switch (row.kind) {
    case "button": return setRowTarget(row, "none");
    case "after": return setRowTarget(row, "title");
    case "menu": return setRowTarget(row, "none");
    case "rightClick": return setRowTarget(row, "hideHud");
    default: return Promise.resolve(false);
  }
}
