import {storySyntaxRevision, storySyntaxSdkVersion} from "./sdk/story-syntax.js";

// The Story syntax the Studio bundles (src/lib/story/sdk/, copied from the
// Authoring SDK by `pnpm sync:sdk`) against the SDK a project builds with.
// The block editor reads Story with the bundled one; validation, Play and
// builds use the project's. Two versions may read a line differently.

export const bundledStorySyntax = {version: storySyntaxSdkVersion, revision: storySyntaxRevision} as const;

/**
 * What the project's engine does with two `[choice]` blocks in a row, as the
 * bridge found by compiling two of them and counting the menus
 * (bridge/story-capabilities.ts): null until it has answered.
 */
let probedAdjacentChoices: "separate" | "merge" | null = null;

/** The engine's answer (store.open asks once per project; "unknown" keeps the revision's rule). */
export function setAdjacentChoicesProbe(answer: "separate" | "merge" | "unknown" | null) {
  probedAdjacentChoices = answer === "separate" || answer === "merge" ? answer : null;
}

/**
 * Whether the engine reads two `[choice]` blocks with nothing but blank
 * lines, comments or `[id]` lines between them as one menu. While it does,
 * block-mode edits never make two choices meet that way. The project's
 * engine says which (its compile of two such blocks); before it has
 * answered, Story syntax revision 4 and before are taken to merge them.
 */
export function adjacentChoicesMerge(revision: number = bundledStorySyntax.revision): boolean {
  if (probedAdjacentChoices !== null) return probedAdjacentChoices === "merge";
  return revision <= 4;
}

export type StorySyntaxSkew = "same" | "compatible" | "material" | "unknown";

function parts(version: string): [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/u.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

/**
 * How far the project's SDK version is from the bundled one: `material`
 * when the grammar may differ (another major version, or another minor
 * version before 1.0), `compatible` for patch releases or prerelease tags.
 */
export function storySyntaxSkew(bundled: string, project: string | null | undefined): StorySyntaxSkew {
  if (!project) return "unknown";
  const ours = parts(bundled);
  const theirs = parts(project);
  if (!ours || !theirs) return "unknown";
  if (bundled.trim() === project.trim()) return "same";
  if (ours[0] !== theirs[0] || (ours[0] === 0 && ours[1] !== theirs[1])) return "material";
  return "compatible";
}
