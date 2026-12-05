import {pathToFileURL} from "node:url";

// What the project's Authoring SDK does with Story the Studio's block editor
// must agree with, found out by asking it once per SDK (not from its
// version number alone): the editor's guards follow the engine that builds
// the game.

export interface StoryCapabilities {
  /**
   * Two `[choice]` blocks in a row: "separate" when the engine makes them two
   * menus, "merge" when it reads them as one (Story syntax revision 4 and
   * before), "unknown" when it could not be asked.
   */
  adjacentChoices: "separate" | "merge" | "unknown";
}

/** Two choices with nothing between them; each option has a body line. */
export const adjacentChoicesProbe = "*probe\n[choice]\n- A\n  a\n[endchoice]\n[choice]\n- B\n  b\n[endchoice]\nend\n";

interface Operation {kind?: string}

/** How many menus a compiled program shows: runs of choice options in a row. */
export function menuCount(operations: readonly Operation[]): number {
  let menus = 0;
  let inMenu = false;
  for (const operation of operations) {
    const option = operation.kind === "choiceOption";
    if (option && !inMenu) menus += 1;
    inMenu = option;
  }
  return menus;
}

const known = new Map<string, Promise<StoryCapabilities>>();

async function probe(sdkPath: string): Promise<StoryCapabilities> {
  try {
    const sdk = await import(pathToFileURL(sdkPath).href) as {
      parseStory?: (source: string, path: string) => unknown;
      compileStory?: (document: unknown, options: {documentId: string}) => {runtimeIr?: {operations?: Operation[]}; valid?: boolean};
    };
    if (typeof sdk.parseStory !== "function" || typeof sdk.compileStory !== "function") return {adjacentChoices: "unknown"};
    const compiled = sdk.compileStory(sdk.parseStory(adjacentChoicesProbe, "Story/probe.pxstory"), {documentId: "probe"});
    const menus = menuCount(compiled.runtimeIr?.operations ?? []);
    return {adjacentChoices: menus === 2 ? "separate" : menus === 1 ? "merge" : "unknown"};
  } catch {
    return {adjacentChoices: "unknown"};
  }
}

/** The capabilities of the SDK at `sdkPath` (asked once). */
export function storyCapabilities(sdkPath: string | null): Promise<StoryCapabilities> {
  if (!sdkPath) return Promise.resolve({adjacentChoices: "unknown"});
  let found = known.get(sdkPath);
  if (!found) {
    found = probe(sdkPath);
    known.set(sdkPath, found);
  }
  return found;
}
