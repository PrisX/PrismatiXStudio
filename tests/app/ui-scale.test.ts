// Interface size (src/lib/ui-scale.ts): 90–150 % from one root variable,
// stored in the settings file, changed by mod+= / mod+- / mod+0 unless a
// workspace's own canvas zoom has those keys.
// Run: pnpm test

import {installEnv} from "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";

const {applyUiScale, applyStoredUiScale, bumpUiScale, setUiScale, stepUiScale, storedUiScale, uiScale, uiScaleCommands, uiScaleShortcuts, uiScales} = await import("../../src/lib/ui-scale.ts");
const {useCommands} = await import("../../src/lib/commands.ts");
const {getPref, setPref} = await import("../../src/lib/prefs.ts");

function root() {
  const properties = new Map<string, string>();
  return {properties, dataset: {} as Record<string, string | undefined>, style: {setProperty: (name: string, value: string) => void properties.set(name, value)}};
}

test("the steps are 90, 100, 110, 125 and 150 %, and anything else (or nothing) is 100 %", () => {
  assert.deepEqual([...uiScales], [0.9, 1, 1.1, 1.25, 1.5]);
  assert.equal(storedUiScale(undefined), 1, "first launch");
  assert.equal(storedUiScale(1.25), 1.25);
  assert.equal(storedUiScale(3), 1);
  assert.equal(storedUiScale("1.5"), 1);
});

test("a step up or down stays inside the range", () => {
  assert.equal(stepUiScale(1, 1), 1.1);
  assert.equal(stepUiScale(1.1, 1), 1.25);
  assert.equal(stepUiScale(1.5, 1), 1.5);
  assert.equal(stepUiScale(1, -1), 0.9);
  assert.equal(stepUiScale(0.9, -1), 0.9);
});

test("it is applied as one root variable", () => {
  const target = root();
  applyUiScale(1.25, target);
  assert.equal(target.properties.get("--ui-scale"), "1.25");
  assert.equal(target.dataset.uiScale, "1.25");
});

test("a change is stored in the settings file (100 % removes the key) and applied at the next start", async () => {
  const env = installEnv();
  try {
    await setUiScale(1.25);
    await env.settle();
    assert.equal(env.bridge.settings.uiScale, 1.25);
    assert.equal(getPref("uiScale"), 1.25);
    assert.equal(uiScale(), 1.25);

    await bumpUiScale(0);
    await env.settle();
    assert.equal("uiScale" in env.bridge.settings, false, "back to the default");
    assert.equal(uiScale(), 1);

    await setPref("uiScale", 1.5);
    applyStoredUiScale();
    assert.equal(uiScale(), 1.5, "the stored size is used at start");
  } finally {
    await setUiScale(1);
    env.restore();
  }
});

test("mod+= / mod+- / mod+0 are commands; mod++ and Ctrl with Shift are aliases", () => {
  const commands = uiScaleCommands({larger: "Larger", smaller: "Smaller", reset: "Reset"}, "General");
  const keys = commands.map((command) => command.shortcut);
  for (const key of [...uiScaleShortcuts.larger, ...uiScaleShortcuts.smaller, ...uiScaleShortcuts.reset]) assert.ok(keys.includes(key), key);
  assert.deepEqual(commands.filter((command) => !command.hidden).map((command) => command.shortcut), ["mod+=", "mod+-", "mod+0"], "one of each in the palette");
  for (const command of commands) assert.equal(command.allowInInput, true, "works while typing too");
});

test("the keys run the interface size, and stand back while a canvas zoom has them", async () => {
  const env = installEnv();
  const unregister = useCommands.getState().register(uiScaleCommands({larger: "Larger", smaller: "Smaller", reset: "Reset"}, "General"));
  try {
    const larger = useCommands.getState().commands.get("ui.scale.larger")!;
    assert.equal(larger.enabled!(), true);
    larger.run();
    await env.settle();
    assert.equal(uiScale(), 1.1);

    const canvas = useCommands.getState().register([{id: "screens.zoomIn", title: "Zoom in", shortcut: "mod+=", run: () => undefined}]);
    assert.equal(larger.enabled!(), false, "the canvas zoom wins while it is on screen");
    assert.equal(useCommands.getState().commands.get("ui.scale.smaller")!.enabled!(), true, "other keys are unaffected");
    canvas();
    assert.equal(larger.enabled!(), true);
  } finally {
    unregister();
    await setUiScale(1);
    env.restore();
  }
});

test("the keys as the keyboard sends them reach those commands", async () => {
  const {normalizeEvent} = await import("../../src/lib/commands.ts");
  const {platform} = await import("../../src/lib/host/native.ts");
  const mod = platform === "macos" ? {metaKey: true, ctrlKey: false} : {ctrlKey: true, metaKey: false};
  const press = (key: string, code: string, shiftKey = false) => normalizeEvent({key, code, shiftKey, altKey: false, ...mod} as KeyboardEvent);
  const all = [...uiScaleShortcuts.larger, ...uiScaleShortcuts.smaller, ...uiScaleShortcuts.reset] as string[];
  assert.ok(all.includes(press("=", "Equal")), "Ctrl+=");
  assert.ok(all.includes(press("+", "Equal", true)), "Ctrl+Shift+= (Ctrl++ on a US keyboard)");
  assert.ok(all.includes(press("+", "NumpadAdd")), "keypad +");
  assert.ok(all.includes(press("-", "Minus")), "Ctrl+-");
  assert.ok(all.includes(press("-", "NumpadSubtract")), "keypad -");
  assert.ok(all.includes(press("0", "Digit0")), "Ctrl+0");
  assert.ok(all.includes(press("0", "Numpad0")), "keypad 0");
});
