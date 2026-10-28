// A project store (src/lib/project/store.ts) running against a fake bridge,
// reset between tests. The modules are the real ones; only what is behind the
// bridge client, the clock and the browser globals is replaced.
//
//   const h = setupHarness();               // registers beforeEach/afterEach
//   test("...", async () => {
//     h.project({"Story/main.pxstory": "..."});   // seed files
//     await h.open();
//     ...
//     await h.clock.advance(700);          // let the autosave debounce pass
//   });

import {afterEach, beforeEach} from "node:test";
import {installEnv, type ProjectEnv} from "./project-env.ts";
import {toasts} from "./sonner-stub.ts";
import {clearHistory} from "../../src/lib/project/history.ts";
import {missingFiles, useProject} from "../../src/lib/project/store.ts";

export const root = "/work/game";
export const manifestPath = `${root}/prismatix.json`;
export const storyPath = `${root}/Story/main.pxstory`;

export interface Harness extends ProjectEnv {
  root: string;
  /** Seeds a project: a manifest plus these files (paths relative to the root). */
  project(files?: Record<string, string>, manifest?: Record<string, unknown>): void;
  /** Opens the seeded project and lets everything it starts settle. */
  open(): Promise<void>;
  /** The store's document at a path relative to the root. */
  doc(relative: string): ReturnType<typeof useProject.getState>["documents"][string] | undefined;
  abs(relative: string): string;
  /** Reads a document into the store (its batch waits 16 ms of virtual time). */
  load(path: string): Promise<string>;
}

export function setupHarness(): Harness {
  const harness = {root} as Harness;

  beforeEach(() => {
    const env = installEnv();
    Object.assign(harness, env);
    toasts.length = 0;
  });

  afterEach(async () => {
    // Close first (it stops the save and retry timers), then let what is
    // already under way finish, so no state outlives the test.
    useProject.getState().close();
    await harness.clock.advance(5000);
    useProject.setState({documents: {}, files: [], revision: 0, editedAt: 0, loading: false});
    missingFiles.clear();
    clearHistory();
    harness.restore();
  });

  harness.abs = (relative) => `${root}/${relative}`;
  harness.project = (files = {}, manifest = {name: "Test Game", defaultLocale: "en"}) => {
    harness.bridge.seed(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    for (const [relative, text] of Object.entries(files)) harness.bridge.seed(`${root}/${relative}`, text);
  };
  harness.open = async () => {
    const opening = useProject.getState().open(root);
    await harness.clock.advance(0);
    await opening;
    await harness.clock.advance(20);
  };
  harness.load = async (path) => {
    const reading = useProject.getState().loadText(path);
    await harness.clock.advance(20);
    return reading;
  };
  harness.doc = (relative) => useProject.getState().documents[`${root}/${relative}`];
  return harness;
}

export {useProject};
