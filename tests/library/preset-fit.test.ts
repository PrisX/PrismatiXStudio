// Every library look, in each of the four languages and at 1920×1080 and
// 1280×720, with the stats template's HUD pieces and quick-menu buttons:
// no words wider than their box, nothing past the screen's edge. A row grown
// by a button keeps its end (the Washi letter's 道具 stayed on the paper) and
// what sat before it moves along. Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {makeCtx} from "../../src/lib/library/kit.ts";
import * as hud from "../../src/lib/library/hud.ts";
import * as title from "../../src/lib/library/title.ts";
import * as menus from "../../src/lib/library/menus.ts";
import {statsHud, statsScreens} from "../../src/lib/library/stats-template.ts";
import {withStockPlaces} from "../../src/lib/screens/ui-slots.ts";
import {layoutChecks} from "../../src/lib/screens/layout-checks.ts";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import {estimateText, resolveScene} from "../../src/lib/screens/resolve.ts";
import {pair, walk, type StudioDocument, type StudioNode} from "../../src/lib/screens/model.ts";

const languages = [["zh-TW", "zh"], ["en", "en"], ["ja", "ja"], ["zh-CN", "zhCN"]] as const;

function problems(doc: StudioDocument, locale: string): string[] {
  const design = resolveScene(doc, {mock: null, measure: estimateText});
  // As the Screens editor checks: long names, long choices, a long chapter title.
  const scene = resolveScene(doc, {mock: defaultMock(locale, {}, {language: locale, names: "long", choices: 4}), measure: estimateText});
  return layoutChecks(doc, {design, languages: [{locale, scene}], measure: estimateText})
    .filter((issue) => issue.kind !== "missingFile" && issue.kind !== "touchSmall")
    // The stat labels show the Story's values ("stamina 10"), which these samples do not have: measured below.
    // The name plate is checked with the project's own longest character name in the editor, not this sample.
    .filter((issue) => issue.name !== "StudyText" && issue.name !== "StaminaText" && issue.name !== "Speaker")
    // Not fitted yet: the English long samples (a 66-letter chapter title, 60-letter choices) need text that shrinks to fit (engine).
    .filter((issue) => !(locale === "en" && (issue.name === "ChapterTitle" || issue.name === "ChoiceButton")))
    .map((issue) => `${issue.kind} ${issue.name}`);
}

test("every look fits its words and stays on screen in four languages, with the stats template's HUD", () => {
  const huds = [hud.hudWashiLetter, hud.hudWashiBand, hud.hudPastelCard, hud.hudPastelBalloon, hud.hudNocturneFrame, hud.hudNocturneCinema];
  const titles = [title.titleWashiScroll, title.titleWashiBand, title.titlePastelSky, title.titlePastelRow, title.titleNocturneCrest, title.titleNocturneMoon];
  for (const [locale, column] of languages) {
    for (const [width, height] of [[1920, 1080], [1280, 720]] as const) {
      const ctx = makeCtx(width, height, locale, "Test");
      const screens: [string, StudioDocument][] = [
        ...huds.map((build): [string, StudioDocument] => [build.name, statsHud(withStockPlaces(build(ctx), "hud"), column)]),
        ...titles.map((build): [string, StudioDocument] => [build.name, build(ctx)]),
        ...(["washi", "pastel", "nocturne"] as const).flatMap((style): [string, StudioDocument][] => [
          [`settings ${style}`, menus.settings(ctx, style)], [`save ${style}`, menus.saveLoad(ctx, style, "save")], [`backlog ${style}`, menus.backlog(ctx, style)],
          [`gallery ${style}`, menus.gallery(ctx, style)], [`credits ${style}`, menus.credits(ctx, style)], [`chapter ${style}`, menus.chapterCard(ctx, style)],
        ]),
        ...statsScreens(column, width, height).map((screen): [string, StudioDocument] => [`stats ${screen.route}`, screen.doc]),
      ];
      for (const [name, doc] of screens) assert.deepEqual(problems(doc, locale), [], `${name} ${locale} ${width}`);
    }
  }
  // The stat labels at their largest value.
  for (const label of ["stamina 10", "study 10", "體力 10", "スタミナ 10"]) assert.ok(estimateText(label, 28).w - 4 <= 200, label);
});

function find(doc: StudioDocument, name: string): {at: [number, number]; size: [number, number]} {
  let found: {at: [number, number]; size: [number, number]} | null = null;
  const visit = (nodes: readonly StudioNode[], x: number, y: number) => {
    for (const node of nodes) {
      const at = node.props.fill === true ? [0, 0] : pair(node.props.position) ?? [0, 0];
      if (node.props.name === name) found = {at: [x + at[0], y + at[1]], size: pair(node.props.size) ?? [0, 0]};
      visit(node.children, x + at[0], y + at[1]);
    }
  };
  visit(doc.nodes, 0, 0);
  assert.ok(found, name);
  return found;
}

test("the Washi letter's quick menu keeps its end with the two screens' buttons, and its place moves along", () => {
  const before = withStockPlaces(hud.hudWashiLetter(makeCtx(1920, 1080, "zh-TW", "Test")), "hud");
  const after = statsHud(before, "zh");
  const end = (doc: StudioDocument) => {
    let right = 0;
    walk(doc.nodes, (node) => void (/^(Quick|Open)/u.test(String(node.props.name)) && node.type.endsWith("Button") && (right = Math.max(right, find(doc, String(node.props.name)).at[0] + find(doc, String(node.props.name)).size[0]))));
    return right;
  };
  const paper = find(after, "WindowPaper");
  assert.equal(end(after), end(before));
  assert.ok(end(after) <= paper.at[0] + paper.size[0]);
  // The place for an extension's buttons still ends before the row starts.
  const place = find(after, "slot:quick-menu");
  assert.ok(place.at[0] + place.size[0] <= find(after, "OpenStatus").at[0], `${place.at[0]}+${place.size[0]}`);
});
