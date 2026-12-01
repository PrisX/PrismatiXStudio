// Play following edits (src/lib/play/follow.ts): saves close together are one
// reload after a pause, a reload never overlaps another, a build that fails
// leaves the game alone and says so, turning it off stops it, and where the
// reloaded game opens.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {EditFollower, followTarget, textOnlyEdit, type FollowOutcome, type FollowState} from "../../src/lib/play/follow.ts";

/** A follower on a manual clock; `outcomes` answers the reloads in turn. */
function rig(options: {enabled?: boolean; outcomes?: FollowOutcome[]} = {}) {
  let now = 0;
  let id = 0;
  const timers = new Map<number, {due: number; run(): void}>();
  const states: FollowState[] = [];
  const outcomes = [...(options.outcomes ?? [])];
  const world = {canFollow: true, busy: false, reloads: 0, pending: null as null | ((outcome: FollowOutcome) => void), hold: false};
  const follower = new EditFollower({
    canFollow: () => world.canFollow,
    busy: () => world.busy,
    reload: () => {
      world.reloads += 1;
      if (world.hold) return new Promise<FollowOutcome>((resolve) => (world.pending = resolve));
      return Promise.resolve(outcomes.shift() ?? "reloaded");
    },
    onState: (state) => states.push(state),
    setTimer: (run, ms) => {
      timers.set(++id, {due: now + ms, run});
      return id;
    },
    clearTimer: (timer) => void timers.delete(timer as number),
  }, {enabled: options.enabled, pauseMs: 800});
  const advance = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].due - b[1].due)[0];
      if (!next || next[1].due > until) break;
      timers.delete(next[0]);
      now = next[1].due;
      next[1].run();
      for (let round = 0; round < 5; round += 1) await Promise.resolve();
    }
    now = until;
    for (let round = 0; round < 5; round += 1) await Promise.resolve();
  };
  return {follower, world, states, advance};
}

describe("following edits", () => {
  test("saves close together are one reload, after the pause", async () => {
    const {follower, world, advance} = rig();
    follower.saved();
    await advance(500);
    follower.saved();
    await advance(500);
    follower.saved();
    assert.equal(follower.state, "waiting");
    await advance(799);
    assert.equal(world.reloads, 0, "still within the pause after the last save");
    await advance(1);
    assert.equal(world.reloads, 1);
    assert.equal(follower.state, "current");
  });

  test("a failed build does not reload: the state says failed until a save builds", async () => {
    const {follower, world, states, advance} = rig({outcomes: ["failed", "reloaded"]});
    follower.saved();
    await advance(800);
    assert.equal(world.reloads, 1);
    assert.equal(follower.state, "failed");
    await advance(10_000);
    assert.equal(world.reloads, 1, "nothing retries by itself");
    follower.saved();
    await advance(800);
    assert.equal(follower.state, "current");
    assert.deepEqual(states, ["waiting", "reloading", "failed", "waiting", "reloading", "current"]);
  });

  test("a save during a reload is reloaded once right after it, never alongside", async () => {
    const {follower, world, advance} = rig();
    world.hold = true;
    follower.saved();
    await advance(800);
    assert.equal(follower.state, "reloading");
    follower.saved();
    follower.saved();
    await advance(2000);
    assert.equal(world.reloads, 1, "no second reload while the first runs");
    world.hold = false;
    world.pending!("reloaded");
    await advance(0);
    assert.equal(follower.state, "waiting");
    await advance(800);
    assert.equal(world.reloads, 2);
    assert.equal(follower.state, "current");
  });

  test("while saves are still being written, the reload waits another pause", async () => {
    const {follower, world, advance} = rig();
    world.busy = true;
    follower.saved();
    await advance(2400);
    assert.equal(world.reloads, 0);
    world.busy = false;
    await advance(800);
    assert.equal(world.reloads, 1);
  });

  test("turned off: saves are not taken, and a waiting reload is dropped", async () => {
    const {follower, world, advance} = rig();
    follower.saved();
    follower.setEnabled(false);
    assert.equal(follower.state, "off");
    await advance(2000);
    assert.equal(world.reloads, 0);
    assert.equal(follower.saved(), false, "Play prepares in the background instead");
    await advance(2000);
    assert.equal(world.reloads, 0);
    follower.setEnabled(true);
    assert.equal(follower.state, "idle");
    assert.equal(follower.saved(), true);
    await advance(800);
    assert.equal(world.reloads, 1);
  });

  test("starting off (the stored setting) takes no saves", async () => {
    const {follower, world, advance} = rig({enabled: false});
    assert.equal(follower.state, "off");
    assert.equal(follower.saved(), false);
    await advance(2000);
    assert.equal(world.reloads, 0);
  });

  test("no game on screen: nothing is taken; a game that closed during the pause is not reloaded", async () => {
    const {follower, world, advance} = rig();
    world.canFollow = false;
    assert.equal(follower.saved(), false);
    world.canFollow = true;
    follower.saved();
    world.canFollow = false;
    await advance(800);
    assert.equal(world.reloads, 0);
    assert.equal(follower.state, "idle");
  });

  test("a Play by hand drops the waiting reload", async () => {
    const {follower, world, advance} = rig();
    follower.saved();
    follower.reset();
    await advance(2000);
    assert.equal(world.reloads, 0);
    assert.equal(follower.state, "idle");
  });
});

describe("where the reloaded game opens", () => {
  const scene = "*start\n@mia Hello there.\nA quiet room.\n[bg room]\n";

  test("text-only edits of dialogue and narration keep the line", () => {
    assert.equal(textOnlyEdit(scene, scene.replace("Hello there.", "Hi!")), true);
    assert.equal(textOnlyEdit(scene, scene.replace("A quiet room.", "A loud room.")), true);
    assert.equal(followTarget("main:3", true), "main:3");
  });

  test("structural edits start the scene over", () => {
    assert.equal(textOnlyEdit(scene, scene.replace("[bg room]", "[bg hall]")), false, "a command changed");
    assert.equal(textOnlyEdit(scene, `${scene}New line.\n`), false, "a line added");
    assert.equal(textOnlyEdit(scene, scene.replace("@mia", "@ken")), false, "another speaker");
    assert.equal(textOnlyEdit(scene, scene.replace("*start", "*begin")), false, "a label renamed");
    assert.equal(followTarget("main:3", false), "main");
  });

  test("a label, a scene and the title stay where they are", () => {
    assert.equal(followTarget("main:after_school", false), "main:after_school");
    assert.equal(followTarget("main", false), "main");
    assert.equal(followTarget(null, false), undefined);
  });
});
