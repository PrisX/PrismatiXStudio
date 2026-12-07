// The layout problems the Screens editor lists (src/lib/screens/layout-checks.ts):
// files the project lacks, controls outside the screen (with the move that
// brings them in), text that does not fit in one of the game's languages,
// and controls too small to tap in a game played by touch.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {layoutChecks, textOverflows, touchShare} from "../../src/lib/screens/layout-checks.ts";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import {moveBy} from "../../src/lib/screens/ops.ts";
import {estimateText, resolveScene} from "../../src/lib/screens/resolve.ts";
import type {StudioDocument} from "../../src/lib/screens/model.ts";
import {find, n, screen} from "./helpers.ts";

const measure = estimateText;

function check(doc: StudioDocument, options: {files?: string[]; touch?: boolean; languages?: string[]} = {}) {
  const design = resolveScene(doc, {mock: null, measure});
  const languages = (options.languages ?? ["zh-TW"]).map((locale) => ({
    locale, scene: resolveScene(doc, {mock: defaultMock(locale, {}, {language: locale, names: "long", choices: 4}), measure}),
  }));
  return layoutChecks(doc, {design, languages, files: options.files ? new Set(options.files) : undefined, touch: options.touch, measure});
}

test("a file the project does not have is named, once per control; font faces and present files are not", () => {
  const doc = screen([
    n("Image", {name: "Backdrop", path: "Assets/Backgrounds/gone.jpg", position: [0, 0], size: [400, 300]}),
    n("TextureButton", {name: "Start", normalPath: "Assets/UI/start-normal.png", hoverPath: "Assets/UI/start-hover.png", position: [100, 400], size: [200, 60]}),
    n("Text", {name: "Title", text: "Hi", font: "|b", position: [100, 100], size: [300, 60]}),
  ]);
  const issues = check(doc, {files: ["Assets/UI/start-normal.png"]}).filter((issue) => issue.kind === "missingFile");
  assert.deepEqual(issues.map((issue) => [issue.name, issue.file]), [["Backdrop", "Assets/Backgrounds/gone.jpg"], ["Start", "Assets/UI/start-hover.png"]]);
  assert.equal(issues[0]!.code, "PXSTUDIO-UI-FILE");
  // Without the project's files there is nothing to compare with.
  assert.equal(check(doc).filter((issue) => issue.kind === "missingFile").length, 0);
});

test("a control outside the screen, wholly or partly, is listed with the move that brings it in", () => {
  const doc = screen([
    n("Button", {name: "Lost", text: "Lost", position: [2000, 100], size: [200, 60]}),
    n("Button", {name: "Edge", text: "Edge", position: [1800, 1050], size: [200, 60]}),
    n("Button", {name: "Fine", text: "Fine", position: [100, 100], size: [200, 60]}),
    // A backdrop bigger than the screen covers it on purpose.
    n("ColorRect", {name: "Wash", position: [-40, -40], size: [2000, 1160]}),
  ]);
  const issues = check(doc);
  const lost = issues.find((issue) => issue.name === "Lost")!;
  const edge = issues.find((issue) => issue.name === "Edge")!;
  assert.equal(lost.kind, "outside");
  assert.deepEqual(lost.move, {dx: -280, dy: 0});
  assert.equal(edge.kind, "partlyOutside");
  assert.deepEqual(edge.move, {dx: -80, dy: -30});
  assert.ok(!issues.some((issue) => issue.name === "Fine" || issue.name === "Wash"));
  // The fix, applied as the problems list does, leaves nothing to report.
  let fixed = doc;
  for (const issue of [lost, edge]) fixed = moveBy(fixed, resolveScene(fixed, {mock: null, measure}), [issue.nodeId], issue.move!.dx, issue.move!.dy);
  assert.equal(check(fixed).filter((issue) => issue.kind === "outside" || issue.kind === "partlyOutside").length, 0);
  assert.deepEqual(find(fixed, "Edge").props.position, [1720, 1020]);
});

test("text that fits in one language but not another names the language", () => {
  // Bound to the speaker: a long name in each language.
  const doc = screen([
    n("Text", {name: "NamePlate", bind: {text: "dialogue.speaker"}, position: [100, 800], size: [330, 40], fontSize: 28}),
    n("Text", {name: "Wide", bind: {text: "dialogue.speaker"}, position: [100, 900], size: [1200, 40], fontSize: 28}),
    // Sized by its text: always fits.
    n("Text", {name: "Auto", bind: {text: "dialogue.speaker"}, position: [100, 1000], fontSize: 28}),
  ]);
  const issues = check(doc, {languages: ["zh-TW", "en"]}).filter((issue) => issue.kind === "overflow");
  assert.equal(issues.length, 1);
  assert.equal(issues[0]!.name, "NamePlate");
  // "艾莉西亞・馮・羅森堡" (10 × 28 px) fits in 330 px; "Alexandria Wintermoor-Valentine" does not.
  assert.deepEqual(issues[0]!.languages, ["en"]);
});

test("wrapped text overflows only when its lines are taller than the box", () => {
  const doc = screen([
    n("Text", {name: "Tall", text: "one two three four five six seven eight nine ten", wrap: true, position: [0, 0], size: [200, 120], fontSize: 20}),
    n("Text", {name: "Short", text: "one two three four five six seven eight nine ten", wrap: true, position: [0, 200], size: [200, 40], fontSize: 20}),
  ]);
  const scene = resolveScene(doc, {mock: null, measure});
  assert.equal(textOverflows(scene.byId.get(find(doc, "Tall").id)!, measure), false);
  assert.equal(textOverflows(scene.byId.get(find(doc, "Short").id)!, measure), true);
});

test("controls smaller than a fingertip are listed only for a game played by touch", () => {
  const least = Math.round(1080 * touchShare);
  const doc = screen([
    n("Button", {name: "Tiny", text: "Q.Save", position: [100, 100], size: [120, 40]}),
    n("Button", {name: "Big", text: "Start", position: [100, 300], size: [320, 96]}),
  ]);
  assert.equal(check(doc).filter((issue) => issue.kind === "touchSmall").length, 0);
  const issues = check(doc, {touch: true}).filter((issue) => issue.kind === "touchSmall");
  assert.deepEqual(issues.map((issue) => [issue.name, issue.size]), [["Tiny", {actual: 40, least}]]);
});
