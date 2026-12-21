// Which Story files the game never plays, for the Story workspace's scene list
// and the scene's header. No React: node tests run it.
//
// - "notInGame": the game does not contain the file at all. With a story
//   index the game is the scenes the index lists; without one it is
//   Story/main.pxstory alone. Custom-command files (the manifest's
//   storyMacros) and another language's copy of a scene in the game are not
//   scenes, so they are never flagged.
// - "noWayIn": a scene the game contains that nothing leads to from its entry
//   scene: no jump, call or choice on any path (lib/flow/graph.ts), and no
//   screen naming it (a title button, replay or extras: those count as ways
//   in). Known only once every scene has been read.

import type {SceneInfo} from "./types";

export type SceneReachKind = "notInGame" | "noWayIn";

export interface SceneReach {
  /** Lower-cased absolute paths of Story files the game does not contain. */
  notInGame: ReadonlySet<string>;
  /** Ids of scenes in the game that nothing leads to. */
  noWayIn: ReadonlySet<string>;
}

export const noReach: SceneReach = {notInGame: new Set(), noWayIn: new Set()};

/** A folder named like a language tag (zh-TW, en, ja, zh-Hant-TW). */
const localeFolder = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/iu;

const parts = (path: string) => path.replaceAll("\\", "/").split("/");

export function sceneReach(input: {
  files: readonly {path: string; kind: string}[];
  scenes: readonly SceneInfo[];
  /** Absolute paths of the custom-command files (manifest storyMacros). */
  macroFiles: readonly string[];
  /** Scene ids the story map finds no way into (FlowGraph scenes' `unreachable`). */
  unreachable: Iterable<string>;
}): SceneReach {
  const inGame = new Set(input.scenes.flatMap((scene) => [scene.path, ...Object.values(scene.sources)]).filter(Boolean).map((path) => path.toLowerCase()));
  const names = new Set([...inGame].map((path) => parts(path).at(-1)!));
  const macros = new Set(input.macroFiles.map((path) => path.toLowerCase()));
  const notInGame = new Set<string>();
  for (const file of input.files) {
    if (file.kind !== "file" || !file.path.toLowerCase().endsWith(".pxstory")) continue;
    const lower = file.path.toLowerCase();
    if (inGame.has(lower) || macros.has(lower)) continue;
    // Another language's copy of a scene the game plays (Story/zh-CN/main.pxstory).
    const segments = parts(lower);
    if (segments.length >= 2 && localeFolder.test(segments.at(-2)!) && names.has(segments.at(-1)!)) continue;
    notInGame.add(lower);
  }
  const known = new Set(input.scenes.map((scene) => scene.id));
  const noWayIn = new Set([...input.unreachable].filter((id) => known.has(id)));
  return {notInGame, noWayIn};
}

/** What to mark on a Story file: by its path, or by the scene it is a source of. */
export function reachOf(reach: SceneReach, path: string | null | undefined, sceneId?: string | null): SceneReachKind | null {
  if (path && reach.notInGame.has(path.toLowerCase())) return "notInGame";
  if (sceneId && reach.noWayIn.has(sceneId)) return "noWayIn";
  return null;
}
