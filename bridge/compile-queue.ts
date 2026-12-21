import path from "node:path";

// One compile of a project at a time. Opening a project starts both its check
// (`validate`) and the Preview's build (`build`); each compiles every screen
// of the project's UI, and with a cold UI cache (the first open after an
// engine update) two of them at once took a CLI worker past its 2 GB heap:
// the command failed (the Preview showed its sketch with "did not compile")
// or the whole bridge aborted. One after the other, the second finds the
// cache the first wrote and is quick. Other commands, and other projects,
// still run side by side.

const compiling = new Set(["validate", "build"]);

/** Whether this CLI command line compiles the project (and so waits its turn). */
export function compilesProject(args: readonly string[]): boolean {
  return compiling.has(args[0] ?? "");
}

const queues = new Map<string, Promise<unknown>>();

const keyOf = (root: string) => path.resolve(root).toLowerCase();

/** Runs `work` after every earlier one for the same project has finished (failed or not). */
export function oneAtATime<T>(root: string, work: () => Promise<T>): Promise<T> {
  const key = keyOf(root);
  const before = queues.get(key) ?? Promise.resolve();
  const turn = before.catch(() => undefined).then(work);
  const settled = turn.catch(() => undefined);
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return turn;
}
