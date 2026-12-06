// player.musicTracks and player.presentationTransitions, as checked by
// Contracts/project.schema.json and the Authoring SDK. Kept free of the
// project store so tests can import it.

import {builtInPlayerRoutes} from "../story/sdk/player-builtins.js";

export const transitionPresets = ["none", "fade", "crossfade", "slide-left", "slide-right"] as const;
export type TransitionPreset = typeof transitionPresets[number];

export const transitionMoments = ["route", "splash", "title", "load"] as const;
export type TransitionMoment = typeof transitionMoments[number];

export interface RouteOverride {
  from: string;
  to: string;
  preset: TransitionPreset;
  duration: number;
}

export type PresentationTransitions = {
  [K in `${TransitionMoment}Preset`]?: TransitionPreset;
} & {
  [K in `${TransitionMoment}Duration`]?: number;
} & {
  routeOverrides?: RouteOverride[];
};

/** Routes the stock Player always has (the SDK's builtInPlayerRoutes); every uiEntryPoints key adds one. */
export const stockRoutes: readonly string[] = builtInPlayerRoutes;

export function playerRoutes(uiEntryPoints: Record<string, unknown> | undefined): string[] {
  return [...new Set<string>([...stockRoutes, ...Object.keys(uiEntryPoints ?? {})])];
}

/** The file name a track publishes as `musicUnlocked.<stem>`. */
export function musicStem(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/u, "");
}

/** Stems shared by more than one track: those tracks share one unlock. */
export function duplicateStems(tracks: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const track of tracks) {
    const stem = musicStem(track);
    if (seen.has(stem)) duplicates.add(stem);
    seen.add(stem);
  }
  return duplicates;
}

export type RouteOverrideProblem =
  | {kind: "unknown"; route: string}
  | {kind: "same"}
  | {kind: "duplicate"};

/** What the SDK rejects in each override (PXBUILD1057, PXBUILD1058), or null. */
export function routeOverrideProblems(overrides: readonly RouteOverride[], routes: readonly string[]): (RouteOverrideProblem | null)[] {
  const known = new Set(routes);
  const seen = new Set<string>();
  return overrides.map(({from, to}) => {
    const pair = `${from}\n${to}`;
    const duplicate = seen.has(pair);
    seen.add(pair);
    if (!known.has(from)) return {kind: "unknown", route: from};
    if (!known.has(to)) return {kind: "unknown", route: to};
    if (from === to) return {kind: "same"};
    return duplicate ? {kind: "duplicate"} : null;
  });
}

/** Drops unset keys; an empty object means the setting is removed. */
export function cleanTransitions(value: PresentationTransitions): PresentationTransitions | undefined {
  const next: Record<string, unknown> = {...value};
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  if (Array.isArray(next.routeOverrides) && next.routeOverrides.length === 0) delete next.routeOverrides;
  return Object.keys(next).length === 0 ? undefined : next as PresentationTransitions;
}

/** A from/to pair not yet overridden, preferring title -> settings. */
export function freeRoutePair(overrides: readonly RouteOverride[], routes: readonly string[]): {from: string; to: string} {
  const used = new Set(overrides.map(({from, to}) => `${from}\n${to}`));
  const candidates = [["title", "settings"], ...routes.flatMap((from) => routes.filter((to) => to !== from).map((to) => [from, to]))];
  const [from, to] = candidates.find(([a, b]) => routes.includes(a!) && routes.includes(b!) && !used.has(`${a}\n${b}`)) ?? ["title", "settings"];
  return {from: from!, to: to!};
}
