import {create} from "zustand";
import {call} from "@/lib/host/bridge";
import {builtForEngine} from "@/lib/story/sdk/engine-identity.js";

// The Studio requires the engine it was built for: its Story editor, its
// views of compiled games and its checks are made for that engine's SDK, so
// another engine would misread Story or refuse what the Studio writes. On
// launch and whenever the engine location changes, the engine the Studio
// would run (bridge/engine-identity.ts) is compared with the one it was
// built for (src/lib/story/sdk/engine-identity.js, written by
// `pnpm sync:sdk`): the SDK version, the engine commit when both are known,
// a fingerprint of the SDK modules, and the compiled-story format the SDK
// writes and the Players read. A Studio built with an engine inside compares
// the engine it found with that one; a development run (no bundled engine)
// compares with the SDK copy it was synced from, and says so.
//
// On a mismatch one dialog says which engine was found, where, and what is
// expected, with the way out (use the bundled engine, or choose another
// folder); until then Check, Play and Ship are paused, calmly, as for a
// project not trusted yet (lib/project/trust.ts pausedFor). A project run
// with its own engine (trusted, "project") is not affected: that engine is
// the one it pins. No React: node tests run the comparison.

/** An engine as the bridge describes it (bridge/engine-identity.ts). */
export interface EngineIdentity {
  location: string;
  kind: "checkout" | "bundled";
  version: string | null;
  commit: string | null;
  fingerprint: string | null;
  contentFormat: number | null;
  runtimeContentFormats: number[];
}

/** The engine this Studio was built for. */
export interface ExpectedEngine {
  readonly version: string;
  readonly commit: string | null;
  readonly fingerprint: string;
  readonly contentFormat: number | null;
}

export const expectedEngine: ExpectedEngine = builtForEngine;

/** What differs: the release, the commit, the SDK's build, the format the SDK writes, the format a Player reads. */
export type EngineDifference = "version" | "commit" | "build" | "format" | "playerFormat";

/** How `found` differs from `expected`; empty when it is the engine the Studio was built for. */
export function engineDifferences(expected: ExpectedEngine, found: EngineIdentity): EngineDifference[] {
  const differences: EngineDifference[] = [];
  if (found.version !== expected.version) differences.push("version");
  if (expected.commit && found.commit && found.commit !== expected.commit) differences.push("commit");
  if (found.fingerprint !== expected.fingerprint) differences.push("build");
  if (found.contentFormat !== expected.contentFormat) differences.push("format");
  if (found.runtimeContentFormats.some((format) => format !== expected.contentFormat)) differences.push("playerFormat");
  return differences;
}

/** A commit as people read it (the first 8 characters). */
export const shortCommit = (commit: string | null | undefined): string | null => (commit ? commit.slice(0, 8) : null);

export interface EngineMatchState {
  /** "unknown": not checked yet, or no engine found (lib/engine-missing.ts says that). */
  status: "unknown" | "checking" | "match" | "mismatch";
  found: EngineIdentity | null;
  /** The engine the Studio carries; null in a development run. */
  bundled: EngineIdentity | null;
  differences: EngineDifference[];
  /** The dialog is wanted (lib/onboarding.ts decides when it shows). */
  open: boolean;
  setOpen(open: boolean): void;
}

export const useEngineMatch = create<EngineMatchState>((set) => ({
  status: "unknown",
  found: null,
  bundled: null,
  differences: [],
  open: false,
  setOpen: (open) => set({open}),
}));

let sequence = 0;

/**
 * Compares the engine the Studio would run with the one it was built for and
 * records the answer; on a mismatch the dialog is wanted (`show`: false keeps
 * it closed, for a quiet re-check). Answers whether the engine matches (an
 * engine not found counts as no mismatch: the engine-missing dialog says that).
 */
export async function checkEngineMatch(show = true): Promise<boolean> {
  const ticket = ++sequence;
  useEngineMatch.setState({status: "checking"});
  let answer: {found: EngineIdentity | null; bundled: EngineIdentity | null};
  try {
    answer = await call<{found: EngineIdentity | null; bundled: EngineIdentity | null}>("engine.identity");
  } catch {
    if (ticket === sequence) useEngineMatch.setState({status: "unknown", found: null, differences: []});
    return true;
  }
  if (ticket !== sequence) return useEngineMatch.getState().status !== "mismatch";
  const differences = answer.found ? engineDifferences(expectedEngine, answer.found) : [];
  const status = !answer.found ? "unknown" : differences.length > 0 ? "mismatch" : "match";
  useEngineMatch.setState({status, found: answer.found, bundled: answer.bundled, differences,
    open: status === "mismatch" ? show || useEngineMatch.getState().open : false});
  return status !== "mismatch";
}

/** Whether the Studio's own engine is held back now (a mismatch); `projectEngine`: the open project runs its own. */
export function engineHeld(projectEngine = false): boolean {
  return !projectEngine && useEngineMatch.getState().status === "mismatch";
}
