// One compile of a project at a time (bridge/compile-queue.ts): the check of
// a project and the Preview's build of it compile the same UI, and two of
// them at once with a cold UI cache ran a CLI worker out of memory (the stage
// showed 「遊戲沒有編譯成功」 right after opening a project, or the bridge
// stopped). They now run one after the other for the same project; other
// projects and other commands do not wait.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {compilesProject, oneAtATime} from "../../bridge/compile-queue.ts";

/** A piece of work that finishes when told to, recording when it started and ended. */
function work(log: string[], name: string, fail = false) {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const run = async () => {
    log.push(`${name} start`);
    await done;
    log.push(`${name} end`);
    if (fail) throw new Error(`${name} failed`);
    return name;
  };
  return {run, finish};
}

const turn = () => new Promise((resolve) => setImmediate(resolve));

describe("one compile of a project at a time", () => {
  test("only a check or a build compiles the project", () => {
    assert.equal(compilesProject(["validate", "--json"]), true);
    assert.equal(compilesProject(["build", "--out", "x"]), true);
    for (const args of [["--version"], ["ui", "compile"], ["ids", "move"], ["l10n", "extract"], []]) assert.equal(compilesProject(args), false, args.join(" "));
  });

  test("the same project: the second waits for the first, also when the first fails", async () => {
    const log: string[] = [];
    const check = work(log, "check", true);
    const build = work(log, "build");
    const first = oneAtATime("C:/Games/Demo", check.run);
    const second = oneAtATime("c:\\games\\demo\\", build.run); // the same folder spelled another way
    await turn();
    assert.deepEqual(log, ["check start"]);
    check.finish();
    await assert.rejects(first, /check failed/u);
    await turn();
    assert.deepEqual(log, ["check start", "check end", "build start"]);
    build.finish();
    assert.equal(await second, "build");
  });

  test("another project does not wait", async () => {
    const log: string[] = [];
    const a = work(log, "a");
    const b = work(log, "b");
    const first = oneAtATime("C:/Games/One", a.run);
    const second = oneAtATime("C:/Games/Two", b.run);
    await turn();
    assert.deepEqual(log, ["a start", "b start"]);
    a.finish();
    b.finish();
    assert.deepEqual(await Promise.all([first, second]), ["a", "b"]);
  });
});
