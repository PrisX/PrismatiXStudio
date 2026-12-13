// A character's nameStyle (src/lib/cast/name-style.ts): the colour moving
// from nameColor, validation, the Speaker label it styles, and the library
// HUDs' per-character name plates. Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {validateCharacter} from "../../src/lib/cast/character.ts";
import {applySpeakerStyle, nameColorOf, nameStyleProps, normalizeColor, showsSpeakerPlate, updateNameStyle, validateNameStyle} from "../../src/lib/cast/name-style.ts";
import type {CharacterDocument} from "../../src/lib/project/types.ts";
import {makeCtx} from "../../src/lib/library/kit.ts";
import {hudNocturneCinema, hudNocturneFrame, hudPastelBalloon, hudPastelCard, hudWashiBand, hudWashiLetter} from "../../src/lib/library/hud.ts";
import {applyHudState, defaultHudState} from "../../src/lib/screens/hud-states.ts";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import {walk, type StudioDocument, type StudioNode} from "../../src/lib/screens/model.ts";
import {find} from "../screens/helpers.ts";

const character = (extra: Partial<CharacterDocument> = {}): CharacterDocument => ({
  format: "PrismatiXCharacter", schemaRevision: 1, revision: 1, displayName: "白音", aliases: ["shirone"], nameColor: "#E0688A", expressions: [], ...extra,
});
const exists = (paths: string[]) => (rel: string) => paths.includes(rel);
const safe = (path: string) => !path.startsWith("/") && !path.includes("..");

test("nameStyle.color wins over nameColor", () => {
  assert.equal(nameColorOf(character()), "#E0688A");
  assert.equal(nameColorOf(character({nameStyle: {color: "#FFFFFF"}})), "#FFFFFF");
  assert.equal(nameColorOf(character({nameColor: undefined, nameStyle: {outlineSize: 2}})), undefined);
  assert.equal(nameColorOf(null), undefined);
});

test("changing the colour moves it from nameColor into nameStyle, in place", () => {
  const next = updateNameStyle(character(), {color: "#F4BFD0"});
  assert.equal(next.nameColor, undefined);
  assert.deepEqual(next.nameStyle, {color: "#F4BFD0"});
  assert.deepEqual(Object.keys(next), ["format", "schemaRevision", "revision", "displayName", "aliases", "nameStyle", "expressions"]);
});

test("other fields leave nameColor alone, and it still shows as the colour", () => {
  const next = updateNameStyle(character(), {outlineSize: 3, outlineColor: "#4E3A52FF"});
  assert.equal(next.nameColor, "#E0688A");
  assert.deepEqual(next.nameStyle, {outlineSize: 3, outlineColor: "#4E3A52FF"});
  assert.deepEqual(Object.keys(next), ["format", "schemaRevision", "revision", "displayName", "aliases", "nameColor", "nameStyle", "expressions"]);
  assert.equal(nameColorOf(next), "#E0688A");
});

test("clearing the last field removes nameStyle; clearing the colour removes nameColor too", () => {
  const styled = updateNameStyle(character({nameColor: undefined}), {bold: true});
  assert.deepEqual(Object.keys(styled), ["format", "schemaRevision", "revision", "displayName", "aliases", "nameStyle", "expressions"]);
  assert.equal(updateNameStyle(styled, {bold: undefined}).nameStyle, undefined);
  const cleared = updateNameStyle(character(), {color: undefined});
  assert.equal(cleared.nameColor, undefined);
  assert.equal(cleared.nameStyle, undefined);
});

test("picked colours are written upper-case without an opaque alpha", () => {
  assert.equal(normalizeColor("#e0688aff"), "#E0688A");
  assert.equal(normalizeColor("e0688a80"), "#E0688A80");
  assert.equal(normalizeColor("red"), undefined);
});

test("validation checks colours, ranges and project files", () => {
  const keys = (style: unknown, files: string[] = []) => validateNameStyle(style, exists(files), safe).map((issue) => `${issue.key} ${JSON.stringify(issue.values ?? {})}`);
  assert.deepEqual(keys({
    color: "#E0688AFF", gradient: ["#FFFFFF", "#FFC6D6"], outlineColor: "#4E3A52FF", outlineSize: 3,
    shadow: {color: "#00000080", x: 2, y: 2, blur: 2}, font: "Content/Fonts/Name.ttf", bold: true, italic: false, plate: "Content/UI/Plates/shirone.png",
  }, ["Content/Fonts/Name.ttf", "Content/UI/Plates/shirone.png"]), []);
  assert.deepEqual(keys({color: "pink", outlineSize: 13, shadow: {color: "#000", blur: 9}, bold: 5, italic: -21, gradient: ["#FFFFFF", "#000000", "diagonal"]}), [
    'issue.colorPattern {"value":"pink"}',
    'issue.nameStyleRange {"field":"outlineSize","min":0,"max":12,"value":13}',
    'issue.nameStyleValue {"field":"gradient"}',
    'issue.colorPattern {"value":"#000"}',
    'issue.nameStyleRange {"field":"shadow.blur","min":0,"max":8,"value":9}',
    'issue.nameStyleRange {"field":"bold","min":0,"max":4,"value":5}',
    'issue.nameStyleRange {"field":"italic","min":-20,"max":20,"value":-21}',
  ]);
  assert.deepEqual(keys({font: "Content/Fonts/Missing.ttf", plate: "../outside.png"}), [
    'issue.nameFontNotFound {"path":"Content/Fonts/Missing.ttf"}',
    'issue.unsafePath {"path":"../outside.png"}',
  ]);
  assert.deepEqual(keys("bold"), ['issue.nameStyleValue {"field":"nameStyle"}']);
  // validateCharacter reports them with the character's other problems.
  const issues = validateCharacter(character({nameStyle: {plate: "Content/UI/Plates/none.png"}}), [], () => false);
  assert.ok(issues.some((issue) => issue.key === "issue.plateNotFound" && issue.field === "nameStyle"));
});

test("the style goes onto the HUD's Speaker label, only where it says something", () => {
  assert.deepEqual(nameStyleProps({gradient: ["#FFFFFF", "#FFC6D6"], shadow: {color: "#00000080"}, bold: true, font: "Content/Fonts/Name.ttf"}, "#E0688A"), {
    style: {textColor: "#E0688A"}, textGradient: ["#FFFFFF", "#FFC6D6"], textShadow: {color: "#00000080"}, font: "Content/Fonts/Name.ttf", bold: true,
  });
  // Washi's band: the name sits on the paper and takes the character's colour.
  const hud = hudWashiBand(makeCtx(1920, 1080, "en", "Test"));
  const before = find(hud, "Speaker");
  const styled = applySpeakerStyle(hud, {color: "#FFFFFF", outlineSize: 3, outlineColor: "#4E3A52FF", italic: 8});
  const speaker = find(styled, "Speaker");
  assert.equal((speaker.props.style as Record<string, unknown>).textColor, "#FFFFFF");
  assert.equal(speaker.props.outlineSize, 3);
  assert.equal(speaker.props.italic, 8);
  assert.equal(speaker.props.fontSize, before.props.fontSize, "the label's own size stays");
  assert.equal(find(hud, "Speaker"), before, "the HUD itself is not changed");
  assert.equal(applySpeakerStyle(hud, undefined), hud);
  // After School's pink plate keeps its white name for every speaker (keepColor, engine d707182f): colour and
  // gradient are not applied, the outline and the rest still are.
  const plate = hudPastelCard(makeCtx(1920, 1080, "en", "Test"));
  const kept = find(applySpeakerStyle(plate, {color: "#3355AA", gradient: ["#FFFFFF", "#FFC6D6"], outlineSize: 3}), "Speaker");
  assert.equal(kept.props.keepColor, true);
  assert.equal((kept.props.style as Record<string, unknown>).textColor, (find(plate, "Speaker").props.style as Record<string, unknown>).textColor);
  assert.equal(kept.props.textGradient, undefined);
  assert.equal(kept.props.outlineSize, 3);
});

test("every library HUD shows a character's own plate in place of its plate art", () => {
  const plates = (doc: StudioDocument) => {
    const found: StudioNode[] = [];
    walk(doc.nodes, (node) => {
      if (node.props.name === "NamePlateCustom") found.push(node);
    });
    return found;
  };
  for (const build of [hudWashiLetter, hudWashiBand, hudPastelCard, hudPastelBalloon, hudNocturneFrame, hudNocturneCinema]) {
    const doc = build(makeCtx(1920, 1080, "zh-TW", "Test"));
    const [custom, ...rest] = plates(doc);
    assert.ok(custom && rest.length === 0, build.name);
    assert.equal(custom.type, "Image");
    assert.deepEqual(custom.props.bind, {path: "dialogue.speakerPlate"});
    assert.equal(custom.props.visibleWhen, "dialogue.hasSpeakerPlate");
    assert.ok(showsSpeakerPlate(doc));
    let hidden = 0;
    walk(doc.nodes, (node) => {
      if (node.props.visibleWhen === "!dialogue.hasSpeakerPlate") hidden += 1;
    });
    assert.ok(hidden >= 1, `${build.name} hides its default plate art`);
  }
  const art = find(hudPastelCard(makeCtx(1920, 1080, "en", "Test")), "NamePlateArt");
  assert.equal(art.props.visibleWhen, "!dialogue.hasSpeakerPlate");
});

test("the preview data has no plate until a speaker has one", () => {
  const base = defaultMock("en");
  assert.equal(base.values["dialogue.speakerPlate"], "");
  assert.equal(base.values["dialogue.hasSpeakerPlate"], false);
  const sample = {...base, values: {...base.values, "dialogue.speakerPlate": "Content/UI/Plates/shirone.png"}};
  assert.equal(applyHudState(sample, defaultHudState, "en").values["dialogue.hasSpeakerPlate"], true);
  assert.equal(applyHudState(sample, {mode: "nvl", overlays: []}, "en").values["dialogue.hasSpeakerPlate"], false);
});
