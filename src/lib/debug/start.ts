import {cli, fs} from "@/lib/host/bridge";
import {setupRequests} from "./store";

// Breakpoints from the first line of Play: `prismatix run --dev --debug
// <file>` (engine 768d773c) takes the author's breakpoints and watches as a
// JSON array and the game applies them before its story's first line, so a
// breakpoint there stops it; the game's debugger keeps them through every
// reload after. The file sits in the project's .prismatix/ (the CLI's own
// working folder, never committed). Nothing is written or passed when the
// author has set nothing, or when the project's engine predates --debug (the
// game channel then sets them up once it answers, as before).

/** The file Play hands the game; project-relative. */
export const debugSetupPath = ".prismatix/studio-debug.json";

/** What the last Play passed with --debug, so the game channel can tell whether the author changed it since. */
let passed: {root: string; text: string} | null = null;

const support = new Map<string, Promise<boolean>>();

/** Whether the project's CLI takes `run --debug` (its `help run` names it); asked once per project and session. */
export function debugFlagSupported(root: string): Promise<boolean> {
  let known = support.get(root);
  if (!known) {
    known = cli.exec(["help", "run"], {projectRoot: root, timeoutMs: 30_000}).then(
      (result) => /--debug <file>/u.test(result.stdout),
      // A question that failed is asked again next time (the engine may be found later).
      () => {
        support.delete(root);
        return false;
      });
    support.set(root, known);
  }
  return known;
}

/** The `--debug` arguments for a Play of `root` (none when nothing is set or the engine cannot take them). */
export async function debugStartArgs(root: string): Promise<string[]> {
  const requests = setupRequests();
  if (requests.length === 0) {
    passed = null;
    return [];
  }
  if (!await debugFlagSupported(root)) return [];
  const text = JSON.stringify(requests);
  const file = `${root.replace(/\/+$/u, "")}/${debugSetupPath}`;
  try {
    await fs.write(file, text);
  } catch {
    return [];
  }
  passed = {root, text};
  return ["--debug", file];
}

/** Whether the game of `root` started with the breakpoints and watches the author has now. */
export function startedWithCurrentSetup(root: string): boolean {
  return passed !== null && passed.root === root && passed.text === JSON.stringify(setupRequests());
}

/** Tests: forget what was asked and passed. */
export function resetDebugStart() {
  passed = null;
  support.clear();
}
