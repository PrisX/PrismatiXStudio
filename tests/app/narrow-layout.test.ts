// Small windows and large interface sizes (960×560, 1280 at 150 %): toolbars
// fold their secondary actions into ⋯ instead of pushing them out of sight
// (components/studio/toolbar-overflow.tsx), and three-column editors open
// their side panels over the middle instead of squeezing it (lib/use-width.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {nextFit} from "../../src/components/studio/toolbar-overflow.tsx";
import {dockedSides} from "../../src/lib/use-width.ts";

const root = path.resolve(import.meta.dirname, "../..");

test("a toolbar folds when it overflows and unfolds once it has the width it needed", () => {
  const shown = {fits: true, need: 0};
  assert.equal(nextFit(shown, 600, 600), shown, "fits: nothing changes");
  const folded = nextFit(shown, 500, 760);
  assert.deepEqual(folded, {fits: false, need: 760});
  assert.equal(nextFit(folded, 700, 520), folded, "still narrower than it needed: stays folded");
  assert.deepEqual(nextFit(folded, 760, 520), {fits: true, need: 760});
  assert.equal(nextFit(shown, 0, 900), shown, "not measured yet");
});

test("side panels dock by the window's width in interface px", () => {
  assert.deepEqual(dockedSides(1280, 1), {left: true, right: true}, "1280 at 100 %: as before");
  assert.deepEqual(dockedSides(1280, 1.5), {left: false, right: true}, "1280 at 150 %");
  assert.deepEqual(dockedSides(960, 1), {left: false, right: true}, "960 at 100 %");
  assert.deepEqual(dockedSides(960, 1.5), {left: false, right: false}, "960 at 150 %");
});

test("Play, Motion, Project, Ship fold their side lists into named icons when narrow; Screen flow's layout grows with the interface size", () => {
  const read = (file: string) => readFileSync(path.join(root, file), "utf8");
  for (const file of ["src/workspaces/play/PlayWorkspace.tsx", "src/workspaces/motion/MotionWorkspace.tsx", "src/workspaces/project/ProjectWorkspace.tsx", "src/workspaces/ship/ShipWorkspace.tsx"]) {
    const source = read(file);
    assert.match(source, /dockedSides\(useViewportWidth\(\), useUiScale/u, file);
    assert.match(source, /className="w-12 [^"]*overflow-y-auto/u, `${file}: the icon column scrolls rather than clips`);
  }
  // The drawers (Play's controls, Motion's lists) keep focus inside and close with Esc.
  assert.match(read("src/workspaces/play/PlayWorkspace.tsx"), /useFocusTrap\(drawerRef, !docked\.left && drawerOpen/u);
  assert.match(read("src/workspaces/motion/MotionWorkspace.tsx"), /useFocusTrap\(drawerRef, !docked\.left && drawerOpen/u);
  const nodes = read("src/workspaces/gameflow/canvas/nodes.tsx");
  assert.match(nodes, /export function estimateHeight\(node: FlowNode, scale = uiScale\(\)\)/u);
  assert.match(read("src/workspaces/gameflow/canvas/GameFlowCanvas.tsx"), /columnWidth: 340 \* scale, gap: 36 \* scale/u);
});

test("Screens' editor toolbar and timeline use the fold, not a hidden sideways scroll", () => {
  const screens = readFileSync(path.join(root, "src/workspaces/screens/ScreensWorkspace.tsx"), "utf8");
  assert.match(screens, /useToolbarFits\(headerRef/u);
  const items = screens.split(/\r?\n/u).filter((line) => line.includes("<OverflowItem"));
  for (const label of ["cmd.fit", "cmd.openTsx", "cmd.zoomIn", "cmd.grid"]) assert.ok(items.some((line) => line.includes(`t("${label}")`)), label);
  const timeline = readFileSync(path.join(root, "src/workspaces/screens/AnimationTimeline.tsx"), "utf8");
  assert.match(timeline, /useToolbarFits\(barRef/u);
  assert.ok(timeline.split(/\r?\n/u).some((line) => line.includes("<OverflowItem") && line.includes("motion.cmd.loop")));
});
