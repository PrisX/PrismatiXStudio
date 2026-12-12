// The Screens editor's sketch against the engine's frame of the same screen
// (src/lib/screens/resolve.ts, mock.ts): what is not on screen when it opens
// (a confirmation, the name input, a notice the Player reveals later, a timed
// choice's timer) is drawn faintly while designing and left out of the
// sample, as the engine leaves it out; everything inside such a layer is too.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import {resolveScene} from "../../src/lib/screens/resolve.ts";
import {n, screen} from "./helpers.ts";

const doc = screen([
  n("Image", {name: "Backdrop", fill: true, path: "Assets/bg.png"}),
  n("Modal", {name: "ConfirmDialog", fill: true, visibleWhen: "dialog.visible", panel: {x: 600, y: 360, width: 720, height: 360}}, [
    n("Group", {name: "DialogCard", position: [0, 0], size: [720, 360]}, [n("Text", {name: "DialogPrompt", text: "Sure?"})]),
  ]),
  n("Group", {name: "TextInputPanel", visible: false, visibleWhen: "input.visible"}),
  n("Control", {name: "NoticePanel", runtimeType: "EdgeRevealContainer", position: [360, 24], size: [1200, 54],
    runtimeProperties: {edge: "Top", fadeWithReveal: true, revealTrigger: "Manual"}}, [n("Text", {name: "ChapterNotice"})]),
  n("Control", {name: "PinnedNotice", runtimeType: "EdgeRevealContainer", runtimeProperties: {fadeWithReveal: true, pinned: true}}),
  n("Control", {name: "ChoiceTimer", runtimeType: "ProgressBar", visible: false, visibleWhen: "dialogue.choiceTimed"}),
  n("Group", {name: "ADVPanel"}, [n("Text", {name: "Dialogue"})]),
]);

const box = (scene: ReturnType<typeof resolveScene>, name: string) => scene.boxes.find((item) => item.node.props.name === name)!;

test("designing, what the Player shows later is drawn faintly, with everything inside it", () => {
  const scene = resolveScene(doc, {mock: null});
  for (const name of ["ConfirmDialog", "DialogCard", "DialogPrompt", "TextInputPanel", "NoticePanel", "ChapterNotice", "ChoiceTimer"]) {
    assert.equal(box(scene, name).startsHidden, true, name);
    assert.equal(box(scene, name).shown, true, `${name} is still there to edit`);
  }
  for (const name of ["Backdrop", "ADVPanel", "Dialogue", "PinnedNotice"]) assert.equal(box(scene, name).startsHidden, false, name);
});

test("with sample data the screen is as it opens: no confirmation, notice or timer, as in the engine's frame", () => {
  const scene = resolveScene(doc, {mock: defaultMock("en")});
  for (const name of ["ConfirmDialog", "DialogPrompt", "TextInputPanel", "NoticePanel", "ChoiceTimer"]) assert.equal(box(scene, name).shown, false, name);
  for (const name of ["Backdrop", "ADVPanel", "Dialogue", "PinnedNotice"]) assert.equal(box(scene, name).shown, true, name);
});
