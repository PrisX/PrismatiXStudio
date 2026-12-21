import {translate, type Locale} from "@/lib/i18n";
import {diagnostics as table} from "@/lib/i18n/messages/diagnostics";
import {story as storyMessages, storyNames} from "@/lib/i18n/messages/story";
import {diagnosticHints} from "../story/sdk/diagnostic-hints.js";
import {storyPositionSuggestion, storyTransitionSuggestion} from "../story/sdk/story-staging.js";

// The problems a beginner meets, in the author's language. The engine writes
// its diagnostics in English: a message, often a hint, and a code. For the
// codes below, the Studio reads the variable parts (names, the "did you mean"
// suggestion, paths, the fix command) out of the engine's text and puts them
// into its own wording (messages/diagnostics.ts), in both languages.
//
// It degrades to the engine's own text: an unknown code, or a message whose
// shape is not one of the known ones, shows exactly what the engine wrote.
// Since engine bfd31802 every diagnostic carries a hint: its own (written for
// the line, often the corrected line itself), else the code's catalogue hint
// (@prisx/prismatix-authoring-sdk/diagnostic-hints). The catalogue's hint is worded
// here per code; an own hint of a shape the Studio does not know keeps the
// Studio's message, and the engine's hint is shown as it is in English and
// stays one click away (Details) in Chinese, so a problem never reads half in
// one language and half in the other.

type Key = keyof typeof table.zh;
type Values = Record<string, string | number>;
/** A message of the table and the values to fill in. */
type Part = readonly [Key, Values?];

export interface DiagnosticRecord {
  code?: string;
  message?: string;
  hint?: unknown;
  details?: unknown;
}

/**
 * The wording of a problem: message, hint (absent: none), and details (null:
 * hide the engine's). `engineHint`: the engine's own hint was not worded (its
 * shape is new to the Studio); the caller shows it where the language allows.
 */
export interface Worded {
  message: string;
  hint?: string;
  details?: null;
  engineHint?: true;
}

interface Wording {
  message: Part;
  hint?: Part | null;
  hideDetails?: boolean;
  engineHint?: true;
}

/** A hint shape: a pattern over the engine's hint and the Studio's wording of it. */
type HintShape = readonly [RegExp, (match: RegExpExecArray) => Part];

const unmatched = Symbol("unmatched");

/** Whether the record's hint is its code's catalogue hint (nothing written for this line). */
export function isCatalogueHint(record: DiagnosticRecord): boolean {
  const hint = typeof record.hint === "string" ? record.hint.trim() : "";
  return hint !== "" && record.code !== undefined && (diagnosticHints as Record<string, string | undefined>)[record.code]?.trim() === hint;
}

/**
 * The Studio's words for each catalogue hint it shows (lib/i18n/messages/
 * diagnostics.ts): no command lines, no file names of the engine. A code
 * missing here shows no hint in Chinese (its English text stays in Details).
 */
const catalogueWording: Record<string, Key> = {
  PXSTORY1102: "catalogue.character", PXSTORY1113: "catalogue.character", PXSTORY1130: "catalogue.character",
  PXSTORY1114: "catalogue.expression", PXSTORY1117: "catalogue.choiceTarget", PXSTORY1118: "catalogue.jumpTarget",
  PXSTORY1119: "catalogue.callTarget", PXSTORY1101: "label.duplicateHint", PXSTORY1304: "catalogue.scene",
  PXSTORY1305: "catalogue.sceneLabel", PXSTORY1199: "catalogue.command", PXSTORY1017: "catalogue.argument",
  PXSTORY1016: "catalogue.argumentTwice", PXSTORY1122: "catalogue.declare", PXSTORY1133: "catalogue.condition", PXSTORY1254: "expression.incompleteHint",
  PXBUILD1044: "catalogue.missingPicture", PXSTORY1160: "catalogue.picture", PXSTORY1161: "asset.ambiguousHint",
  PXSTORY1405: "ids.reviewHint", PXSTORY1408: "ids.reviewHint", PXSTORY1409: "ids.reviewHint", PXSTORY1413: "ids.reviewHint",
  PXSTORY1415: "ids.reviewHint", PXSTORY1414: "ids.rewriteFirstHint", PXSTORY1416: "catalogue.insertedTwin",
  PXSTORY1417: "ids.movesOutOfStepHint", PXSTORY1012: "catalogue.closingBracket", PXSTORY1013: "catalogue.closingQuote",
  PXSTORY1240: "catalogue.option", PXSTORY1336: "body.labelHint", PXSTORY1337: "body.outsideHint", PXSTORY1326: "sub.localOutsideHint",
  PXSTORY1324: "sub.jumpIntoHint", PXSTORY1256: "name.lookAlikeHint", PXSTORY1179: "catalogue.onlyW", PXSTORY1189: "catalogue.closeTag",
  PXSTORY1197: "catalogue.optionTag", PXSTORY1257: "sub.argumentTextHint", PXSTORY1312: "catalogue.loopResult",
  PXSTORY1325: "sub.returnOutsideHint", PXSTORY1241: "catalogue.endchoice", PXSTORY1294: "syntax.fullWidthHint",
  PXSTORY1310: "catalogue.list", PXSTORY1242: "syntax.choiceEmptyHint", PXSTORY1110: "catalogue.bg", PXSTORY1112: "catalogue.show",
  PXSTORY1120: "catalogue.wait", PXSTORY1121: "syntax.requires.setHint", PXSTORY1420: "catalogue.input", PXSTORY1421: "catalogue.inputMax",
  PXSTORY1010: "catalogue.label", PXSTORY1116: "catalogue.choiceLine", PXSTORY1180: "catalogue.notTag", PXSTORY1182: "catalogue.closeTag",
  PXSTORY1184: "catalogue.ruby", PXSTORY1181: "catalogue.sizeColor", PXBUILD1108: "screen.noDialogueHint", PXBUILD1100: "catalogue.uiData", PXBUILD1079: "catalogue.unknownAction", PXBUILD1147: "catalogue.placeOff", PXBUILD1020: "catalogue.gpuTier",
  PXBUILD1106: "catalogue.uiNames", PXBUILD1141: "catalogue.neverSet", PXBUILD1140: "asset.unusedHint",
  PXSTORY1290: "catalogue.loops", PXSTORY1292: "catalogue.loopOnly", PXSTORY1253: "catalogue.declare",
  // Staging (b873de50).
  PXSTORY1285: "transition.unknownHint", PXSTORY1286: "transition.argumentForHint", PXSTORY1287: "transition.needsRuleHint",
  PXSTORY1148: "music.tracksHint", PXSTORY1143: "music.loopPointsHint", PXSTORY1263: "arrange.modeHint", PXSTORY1235: "show.zRangeHint",
  PXSTORY1419: "ids.inStoryHint", PXBUILD1112: "titleBgm.notListHint",
  PXSTORY1422: "ids.takenHintAny", PXSTORY1423: "ids.nameTakenHint", PXSTORY1424: "ids.unplacedHintAny", PXSTORY1245: "hide.imageOnlyHint",
  PXSTORY1195: "macro.callHint", PXSTORY1198: "macro.wrongTypeHint", PXSTORY1192: "macro.paramTypeHint",
  // Custom commands and saving lines as one (b941f9f6).
  PXSTORY1190: "macro.closeHint", PXSTORY1191: "macro.pickAnother", PXSTORY1193: "macro.noLabelsHint", PXSTORY1194: "macro.cycleHint",
  PXSTORY1196: "macro.sharedOnlyHint", PXSTORY1442: "extract.selectLinesHint",
  // Automatic direction and the stage dressing (923dc056).
  PXSTORY1430: "direction.needsHint", PXSTORY1431: "direction.needsHint", PXSTORY1432: "direction.needsHint", PXSTORY1433: "direction.lineHint",
  PXSTORY1434: "particles.kindHint", PXSTORY1435: "particles.hint", PXSTORY1436: "tone.hint", PXSTORY1437: "mask.hint",
  PXSTORY1438: "cover.hint", PXSTORY1439: "caption.hint", PXSTORY1440: "dressing.durationHint", PXSTORY1441: "dressing.colorHint",
  PXSTORY1142: "tone.lookHint", PXSTORY1201: "argument.requiredHint", PXBUILD1145: "extensionData.missingHint", PXJS7002: "extensionData.missingHint", PXBUILD1148: "extensionData.unshippedHint", PXSDKSEM1149: "ext.dataFieldTextHint",
  // Depth, the camera and performances (3072e160).
  PXSTORY1444: "camera.pickMoveHint", PXSTORY1445: "camera.amountHint", PXSTORY1446: "camera.pickWhoHint", PXSTORY1447: "camera.valuesHint",
  PXSTORY1448: "depth.pickWhoHint", PXSTORY1449: "depth.valueHint", PXSTORY1450: "perform.file.exampleHint", PXSTORY1451: "perform.pickHint",
  PXSTORY1452: "perform.waitHint", PXSTORY1453: "perform.valuesHint", PXSTORY1454: "perform.stepAnyHint", PXSTORY1455: "camera.keepOneHint", PXBUILD1122: "perform.list.hint",
  PXBUILD1123: "perform.list.missingHint",
  // [motion] without its file. Before rc.6 the same code also marked a camera move or preset written with framing values (PXSTORY1455 since).
  PXSTORY1220: "catalogue.motionFile",
  PXCLI1702: "ids.renewableHint", PXBUILD1058: "flow.routeOverridesOnceHint", PXBUILD1143: "screen.twoExtensionsAnyHint", PXUISTUDIO2146: "screen.itemConditionHint", PXUISTUDIO2147: "screen.itemBindingTypeHint",
};

/** Own hints (written for the line) whose shape is the same on every line of a code. */
const codeHints: Record<string, readonly HintShape[]> = {
  PXSTORY1013: [[/^Close the quote: (\[.+\])$/u, (m) => ["hint.writeAs", {line: m[1]!}]]],
  PXSTORY1420: [[/^\[input var=/u, () => ["catalogue.input"]]],
  PXSTORY1189: [[/^Close it on the same line: /u, () => ["catalogue.closeTag"]]],
  PXSTORY1197: [[/^An option's text takes /u, () => ["catalogue.optionTag"]]],
  PXSTORY1182: [[/^Close it with its \[\/name\] tag/u, () => ["markup.closeOrLeaveHint"]]],
  PXSTORY1181: [[/^\[size=\d+%?\] or /u, () => ["catalogue.sizeColor"]]],
  PXSTORY1184: [[/^Put the tag around \[ruby=/u, () => ["catalogue.ruby"]]],
};

/** The Studio's own words for the code's catalogue hint, if it has some. */
const catalogueHint = (record: DiagnosticRecord): Part | undefined => {
  const key = record.code ? catalogueWording[record.code] : undefined;
  return key ? [key] : undefined;
};

/** A hint that is one corrected Story line (advice in parentheses after it is left out): "改成 …". */
const correctedLine = /^((?:\[[^\]]+\]|\*\S+|- \S.*?|@\S.*?))(?: {2,}\(.+\))?$/u;

/**
 * The Studio's wording of the record's hint: one of `shapes`; `absent` when
 * the record has none or only its catalogue hint (then the catalogue's
 * wording). `unmatched` when the record has a hint of another shape.
 */
function hintOf(record: DiagnosticRecord, shapes: readonly HintShape[], absent?: Part): Part | undefined | typeof unmatched {
  const hint = typeof record.hint === "string" ? record.hint.trim() : "";
  if (hint === "") return absent;
  // The catalogue's hint first: it is the same for every line, so a shape written for own hints may misread it.
  const catalogue = isCatalogueHint(record) ? absent ?? catalogueHint(record) : undefined;
  if (catalogue) return catalogue;
  for (const [pattern, word] of [...shapes, ...(record.code ? codeHints[record.code] ?? [] : [])]) {
    const match = pattern.exec(hint);
    if (match) return word(match);
  }
  // The corrected line itself (the fix button writes it).
  const line = correctedLine.exec(hint);
  if (line && !/<|\.\.\.|…/u.test(line[1]!)) return ["hint.writeAs", {line: line[1]!.trim()}];
  return unmatched;
}

const didYouMean: HintShape = [/^Did you mean (.+)\?$/u, (m) => ["hint.didYouMean", {suggestion: m[1]!}]];

/** Whether the engine refused its runtime because it comes from another build (runtime-discovery.ts checkContentFormat). */
export function runtimeFromOtherBuild(text: string): boolean {
  return /they come from different PrismatiX builds/u.test(text);
}

type Rule = (record: DiagnosticRecord, message: string) => Wording | null;

const rules = new Map<string, Rule[]>();

function rule(codes: readonly string[], ...fns: Rule[]) {
  for (const code of codes) rules.set(code, [...(rules.get(code) ?? []), ...fns]);
}

/** A rule over one message shape, with the hint shapes it takes (and the hint to show when it has none). */
function shape(pattern: RegExp, word: (match: RegExpExecArray) => Part | null, hints: readonly HintShape[] = [], absent?: (match: RegExpExecArray) => Part | undefined): Rule {
  return (record, message) => {
    const match = pattern.exec(message);
    if (!match) return null;
    const part = word(match);
    if (!part) return null;
    const hint = hintOf(record, hints, absent?.(match));
    // An own hint of a shape new to the Studio: the message is still worded; the engine's hint is passed on.
    if (hint === unmatched) return {message: part, engineHint: true};
    return {message: part, ...(hint ? {hint} : {})};
  };
}

const listOf = (text: string) => text.split(/,\s*/u).filter(Boolean).join(locale() === "en" ? ", " : "、");

// The locale a wording is made in (set for the duration of one call).
let current: Locale = "zh-TW";
const locale = () => current;

// Story: names that do not exist ------------------------------------------------------

const characterHints: HintShape[] = [
  didYouMean,
  [/^Add it with prismatix add character (\S+)$/u, (m) => ["character.unknownHint.add", {name: m[1]!}]],
  [/^Known characters: (.+); add another with prismatix add character (\S+)$/u, (m) => ["character.unknownHint.known", {list: listOf(m[1]!), name: m[2]!}]],
];
rule(["PXSTORY1102", "PXSTORY1113", "PXSTORY1130"], shape(/^Unknown character alias: (.+)$/u, (m) => ["character.unknown", {name: m[1]!}], characterHints));

rule(["PXSTORY1114"], shape(/^Unknown expression (\S+) for (.+)$/u, (m) => ["expression.unknown", {expression: m[1]!, character: m[2]!}], [
  didYouMean,
  [/^(.+) has no expressions$/u, (m) => ["expression.unknownHint.none", {character: m[1]!}]],
  [/^(.+?) has (.+)$/u, (m) => ["expression.unknownHint.list", {character: m[1]!, list: listOf(m[2]!)}]],
]));

// Staging (engine b873de50) -----------------------------------------------------------------

/** A position or transition in the author's words: a style's from the engine's catalog (engine f25faca6), none and auto the Story editor's. */
const staged = (value: string) => {
  if (value === "none" || value === "auto") return translate(storyMessages, locale(), `tr.family.${value}`);
  return storyNames(locale()).value(value, "transition", "style") ?? value;
};
/**
 * A position or transition the engine reads as another (`centre`, `1`,
 * `crossfade`, `false`): its hint is the line with the word it means (the
 * rest as written), or a made-up line and the list when it means none.
 */
function stagingWord(kind: "position" | "transition"): Rule {
  return (record, message) => {
    const from = (kind === "position" ? /^Unknown character position: (\S+)$/u : /^Unknown transition (\S+)$/u).exec(message)?.[1];
    if (from === undefined) return null;
    const meant = kind === "position" ? storyPositionSuggestion(from) : storyTransitionSuggestion(from);
    const hint = typeof record.hint === "string" ? record.hint.trim() : "";
    const corrected = meant !== undefined && /^\[[^\]]*\]$/u.test(hint);
    return kind === "position"
      ? {message: ["position.unknown", {position: from}], hint: corrected ? ["position.didYouMean", {position: staged(meant)}] : ["position.unknownHint"]}
      : {message: ["transition.unknown", {style: from}], hint: corrected ? ["transition.didYouMean", {style: staged(meant)}] : ["transition.unknownHint"]};
  };
}

rule(["PXSTORY1128", "PXSTORY1131"], stagingWord("position"));
rule(["PXSTORY1285"], stagingWord("transition"),
  shape(/^\[transition\.default\] needs a transition$/u, () => ["transition.unknownHint"]));
rule(["PXSTORY1286"],
  shape(/^(\S+)= goes with (fade|wipe transitions), not (\S+)$/u,
    (m) => ["transition.argumentFor", {argument: paramLabel(m[1]!), owner: translate(table, locale(), m[2] === "fade" ? "transition.ownerFade" : "transition.ownerWipe")}],
    [[/.*/u, () => ["transition.argumentForHint"]]]),
  shape(/^(?:fade |show |)(color|hold|softness|reverse|z)\b.*$/u, (m) => ["transition.badValue", {argument: paramLabel(m[1]!)}], [[/.*/u, () => ["transition.badValueHint"]]]),
  shape(/^transition=auto picks its own fade.*$/u, () => ["transition.badValue", {argument: paramLabel("transition")}], [[/.*/u, () => ["transition.badValueHint"]]]));
rule(["PXSTORY1287"], shape(/^wipe needs a rule image/u, () => ["transition.needsRule"], [[/.*/u, () => ["transition.needsRuleHint"]]]));
rule(["PXSTORY1148"], shape(/^(?:bgm|bgm\.queue) (?:lists tracks with then between them|needs a track.*)$/u, () => ["music.tracks"], [[/.*/u, () => ["music.tracksHint"]]]));
rule(["PXSTORY1143"],
  shape(/^loop-end must come after loop-start$/u, () => ["music.loopOrder"], [[/.*/u, () => ["music.loopPointsHint"]]]),
  shape(/^loop-(?:start|end)=\S+ is \S+ samples.*$/u, () => ["music.loopSamples"], [[/.*/u, () => ["music.loopPointsHint"]]]),
  shape(/^loop(?:-start|-end| points).*$/u, () => ["music.loopPoints"], [[/.*/u, () => ["music.loopPointsHint"]]]));
rule(["PXSTORY1263"], shape(/^arrange must be on or off$/u, () => ["arrange.mode"], [[/.*/u, () => ["arrange.modeHint"]]]));
rule(["PXSTORY1235"], shape(/^show z must be .*$/u, () => ["show.zRange"], [[/.*/u, () => ["show.zRangeHint"]]]));

// Automatic direction and the stage dressing (engine 923dc056) -------------------------------------

/** A value as the editor names it, on its command's argument first ([particles layer=back] 角色後). */
const dressingValue = (value: string, command: string, param?: string) => storyNames(locale()).value(value, command, param) ?? value;
const dressingParam = (name: string, command: string) => storyNames(locale()).param(name, command) ?? name;

/** What a corrected line (`[tone evening]`, `[particles snow amount=heavy]`) puts in: its first bare word, or `param`'s value. */
export function hintValue(hint: string, param?: string): string | undefined {
  const line = /^\[\S+((?:\s+[^\]]*)?)\]$/u.exec(hint.trim());
  if (!line) return undefined;
  const tokens = line[1]!.trim().match(/"(?:[^"\\]|\\.)*"|\S+/gu) ?? [];
  const unquote = (text: string) => text.replace(/^"(.*)"$/u, "$1");
  if (param) {
    const found = tokens.find((token) => token.startsWith(`${param}=`));
    return found === undefined ? undefined : unquote(found.slice(param.length + 1));
  }
  const bare = tokens.find((token) => !/^[A-Za-z_][\w.-]*=/u.test(token));
  return bare === undefined ? undefined : unquote(bare);
}

/**
 * A dressing problem: the message in the editor's words, and its hint: the
 * catalogue's in words (`absent`), or a corrected line as the value it puts
 * in ("改成「黃昏」", "把數量改成「濃密」"); the fix button writes the line.
 */
function dressing(pattern: RegExp, word: (match: RegExpExecArray) => Part, command: string | ((match: RegExpExecArray) => string),
  options: {param?: (match: RegExpExecArray) => string | undefined; valueParam?: string; absent?: Key} = {}): Rule {
  return (record, message) => {
    const match = pattern.exec(message);
    if (!match) return null;
    const name = typeof command === "string" ? command : command(match);
    const hint = typeof record.hint === "string" ? record.hint.trim() : "";
    const absent: Part | undefined = options.absent ? [options.absent] : undefined;
    if (hint === "" || isCatalogueHint(record)) return {message: word(match), ...(absent ? {hint: absent} : {})};
    const param = options.param?.(match);
    const value = /^\[[^\]]*\]$/u.test(hint) ? hintValue(hint, param) : undefined;
    if (value === undefined) return absent ? {message: word(match), hint: absent} : {message: word(match), engineHint: true};
    return {
      message: word(match),
      hint: param ? ["dressing.setHint", {param: dressingParam(param, name), value: param === "duration" || param === "color" ? value : dressingValue(value, name, param)}]
        : ["dressing.didYouMean", {value: dressingValue(value, name, options.valueParam)}],
    };
  };
}

rule(["PXSTORY1430"], dressing(/^\[direction\] needs on or off/u, () => ["direction.needs"], "direction", {absent: "direction.needsHint"}));
rule(["PXSTORY1431"], dressing(/^direction must be on or off, not (.*)$/u, (m) => ["direction.mode", {value: m[1]!}], "direction", {valueParam: "mode"}));
rule(["PXSTORY1432"], dressing(/^direction (focus|camera|motion)= is on or off, not (.*)$/u,
  (m) => ["direction.part", {part: dressingParam(m[1]!, "direction"), value: m[2]!}], "direction", {param: (m) => m[1]}));
rule(["PXSTORY1433"], dressing(/^A line's direction= is off .*, not (.*)$/u, (m) => ["direction.line", {value: m[1]!}], "@", {absent: "direction.lineHint"}));
rule(["PXSTORY1434"],
  dressing(/^\[particles\] needs what falls or floats$/u, () => ["particles.needs"], "particles", {absent: "particles.kindHint"}),
  dressing(/^particles are .+, not (.+)$/u, (m) => ["particles.kind", {value: m[1]!}], "particles", {absent: "particles.kindHint"}));
rule(["PXSTORY1435"],
  dressing(/^particles amount is light, normal or heavy, not .+$/u, () => ["particles.amount"], "particles", {param: () => "amount", absent: "particles.hint"}),
  dressing(/^particles wind is a number from -3/u, () => ["particles.wind"], "particles", {param: () => "wind", absent: "particles.hint"}),
  dressing(/^particles layer is front .+, not .+$/u, () => ["particles.layer"], "particles", {param: () => "layer", absent: "particles.hint"}),
  dressing(/^\[particles none\] takes only layer= and duration=$/u, () => ["particles.none"], "particles", {absent: "particles.hint"}));
rule(["PXSTORY1142"],
  dressing(/^\[tone\] needs a look or a colour$/u, () => ["tone.needs"], "tone", {absent: "tone.lookHint"}),
  dressing(/^tone is .+, not (.+)$/u, (m) => ["tone.look", {value: m[1]!}], "tone", {absent: "tone.lookHint"}));
rule(["PXSTORY1436"],
  dressing(/^tone (\S+) has its own colour; color= is for a tone of your own$/u, (m) => ["tone.colorWithLook", {look: dressingValue(m[1]!, "tone", "mode")}], "tone", {absent: "tone.hint"}),
  dressing(/^tone color must be #RRGGBB$/u, () => ["tone.color"], "tone", {absent: "tone.hint"}),
  dressing(/^tone amount is from 0 to 1$/u, () => ["tone.amount"], "tone", {param: () => "amount", absent: "tone.hint"}));
rule(["PXSTORY1437"],
  dressing(/^\[mask\] needs a shape or an image$/u, () => ["mask.needs"], "mask", {absent: "mask.hint"}),
  dressing(/^a mask is a shape .+ or an image=, not both$/u, () => ["mask.both"], "mask", {absent: "mask.hint"}),
  dressing(/^mask is .+ or image=, not (.+)$/u, (m) => ["mask.kind", {value: m[1]!}], "mask", {absent: "mask.hint"}),
  dressing(/^mask amount is from 0 to 1$/u, () => ["mask.amount"], "mask", {param: () => "amount", absent: "mask.hint"}));
rule(["PXSTORY1438"],
  dressing(/^(letterbox|curtain) is on or off, not (.+)$/u, (m) => ["cover.mode", {command: commandLabel(m[1]!), value: m[2]!}], (m) => m[1]!, {valueParam: "mode", absent: "cover.hint"}),
  dressing(/^(letterbox|curtain) is on or off$/u, (m) => ["cover.modeMissing", {command: commandLabel(m[1]!)}], (m) => m[1]!, {absent: "cover.hint"}),
  dressing(/^letterbox size is each bar's height/u, () => ["cover.size"], "letterbox", {param: () => "size", absent: "cover.hint"}));
rule(["PXSTORY1439"],
  dressing(/^\[caption\] needs its words$/u, () => ["caption.needs"], "caption", {absent: "caption.hint"}),
  dressing(/^caption style is place or subtitle, not (.+)$/u, (m) => ["caption.style", {value: m[1]!}], "caption", {param: () => "style", absent: "caption.hint"}),
  dressing(/^caption at= is .+, not (.+)$/u, (m) => ["caption.at", {value: m[1]!}], "caption", {param: () => "at", absent: "caption.hint"}),
  dressing(/^\[caption none\] takes nothing else$/u, () => ["caption.none"], "caption", {absent: "caption.hint"}));
rule(["PXSTORY1440"], dressing(/^\[(\S+)\] duration must be a time of at most 60s, not (.+)$/u,
  (m) => ["dressing.duration", {command: commandLabel(m[1]!), value: m[2]!}], (m) => m[1]!, {param: () => "duration", absent: "dressing.durationHint"}));
rule(["PXSTORY1441"], dressing(/^(\S+) color must be #RRGGBB$/u, (m) => ["dressing.color", {command: commandLabel(m[1]!)}], (m) => m[1]!,
  {param: () => "color", absent: "dressing.colorHint"}));
// Author-defined commands: the call is checked against the [macro] line.
const callHint: HintShape = [/^Write the call as \[.+\]$/u, () => ["macro.callHint"]];
rule(["PXSTORY1195"],
  shape(/^(\S+) needs (\S+)$/u, (m) => ["macro.callMissing", {name: m[1]!, param: m[2]!}], [callHint]),
  shape(/^(\S+) has no parameter (\S+)$/u, (m) => ["macro.callExtra", {name: m[1]!, param: m[2]!}], [callHint]),
  shape(/^(\S+) takes \d+ value\(s\); .+ is one too many$/u, (m) => ["macro.callTooMany", {name: m[1]!}], [callHint]),
  shape(/^(\S+) is given twice$/u, (m) => ["macro.callTwice", {param: m[1]!}], [callHint]),
  // Several problems at once (joined with "; "): the first one's words.
  shape(/^(\S+) needs (\S+);.*$/u, (m) => ["macro.callMissing", {name: m[1]!, param: m[2]!}], [callHint]));
rule(["PXSTORY1198"], shape(/^(\S+): (\S+) must be (a number|true or false|a stage position|a transition|a character of the project|one of .+|a \S+ file of the project).*$/u,
  (m) => ["macro.wrongType", {name: m[1]!, param: m[2]!, type: translate(table, locale(), (
    m[3] === "a number" ? "macro.type.number" : m[3] === "true or false" ? "macro.type.flag" : m[3]!.startsWith("a stage position") ? "macro.type.position"
      : m[3] === "a transition" ? "macro.type.transition" : m[3] === "a character of the project" ? "macro.type.character"
      : m[3]!.startsWith("one of") ? "macro.type.choice" : "macro.type.asset") as Key)}],
  [[/^Write the call as \[.+\]$/u, () => ["macro.wrongTypeHint"]]]));
// Saving selected lines as a command (SDK extractStoryCommand): each refusal says what to select.
const wholeBlock: HintShape = [/^Select a whole block: /u, () => ["extract.wholeBlockHint"]];
rule(["PXSTORY1442"],
  shape(/^Lines (\d+)-(\d+) are not lines of this Story$/u, (m) => ["extract.notLines", {from: m[1]!, to: m[2]!}], [[/^Select one or more whole lines/u, () => ["extract.selectLinesHint"]]]),
  shape(/^Line (\d+) goes on past the selection \(to line (\d+)\)$/u, (m) => ["extract.pastEnd", {start: m[1]!, end: m[2]!}],
    [[/^Select through line (\d+), or stop before line (\d+)$/u, (m) => ["extract.pastEndHint", {end: m[1]!, start: m[2]!}]]]),
  shape(/^The selection starts inside the lines (\d+)-(\d+)$/u, (m) => ["extract.startsInside", {start: m[1]!, end: m[2]!}],
    [[/^Start the selection at line (\d+)$/u, (m) => ["extract.startAtHint", {line: m[1]!}]]]),
  shape(/^The selection has no Story lines$/u, () => ["extract.empty"], [[/^Select the lines the command should do$/u, () => ["extract.emptyHint"]]]),
  shape(/^The selected lines do not stand alone: /u, () => ["extract.notAlone"], [wholeBlock]),
  shape(/^Line (\d+) \(.*\) belongs to a block that starts before the selection$/u, (m) => ["extract.blockBefore", {line: m[1]!}], [wholeBlock]),
  shape(/^Line (\d+) opens a block that ends after the selection$/u, (m) => ["extract.blockAfter", {line: m[1]!}], [wholeBlock]),
  shape(/^These lines could not be turned into a command$/u, () => ["extract.failed"], [[/^Copy them into a \[macro /u, () => ["extract.byHandHint"]]]));
rule(["PXSTORY1193"],
  shape(/^Line (\d+) \(.*\) cannot be in a command$/u, (m) => ["extract.notInCommand", {line: m[1]!}], [[/^Leave labels, \[id\] and \[macro\] out/u, () => ["extract.noLabelsHint"]]]),
  shape(/^macro (\S+) cannot contain labels, \[id\] or another \[macro\]/u, (m) => ["macro.noLabels", {name: m[1]!}]));
rule(["PXSTORY1191"],
  shape(/^(.+) cannot be a command name$/u, (m) => ["macro.badName", {name: m[1]!}], [[/^Use letters and digits of any language/u, () => ["macro.badNameHint"]]]),
  shape(/^\[(.+)\] is already a command$/u, (m) => ["macro.taken", {name: m[1]!}],
    [[/^Pick another name, such as (\S+)$/u, (m) => ["macro.takenHint", {suggestion: m[1]!}]], [/^Pick another name$/u, () => ["macro.pickAnother"]]]),
  shape(/^macro needs a name: /u, () => ["macro.needsName"], [[/./u, () => ["macro.badNameHint"]]]),
  shape(/^macro (\S+) would hide the \S+ command$/u, (m) => ["macro.hides", {name: m[1]!}]),
  shape(/^macro (\S+) is defined twice$/u, (m) => ["macro.twice", {name: m[1]!}]),
  shape(/^macro (\S+) is already defined at (.+)$/u, (m) => ["macro.definedAt", {name: m[1]!, where: m[2]!}]));
rule(["PXSTORY1190"],
  shape(/^macro is missing its \[endmacro\]$/u, () => ["macro.unclosed"], [[/^Close it with a line that is exactly \[endmacro\]/u, () => ["macro.closeHint"]]]),
  shape(/^\[endmacro\] closes no \[macro\]$/u, () => ["macro.strayEnd"], [[/^Delete this line, or open the macro above it/u, () => ["macro.strayEndHint"]]]));
rule(["PXSTORY1194"], shape(/^macro (\S+) calls itself$/u, (m) => ["macro.cycle", {name: m[1]!}]));
rule(["PXSTORY1196"], shape(/^A storyMacros file holds only \[macro\] definitions and comments$/u, () => ["macro.sharedOnly"]));
rule(["PXSTORY1192"], shape(/^macro (\S+) parameter (\S+)(?::| has no type| must be).*$/u, (m) => ["macro.paramType", {name: m[1]!, param: m[2]!}], [[/.*/u, () => ["macro.paramTypeHint"]]]));
const labelHints: HintShape[] = [
  didYouMean,
  [/^Add a label line \*(\S+) where the story should continue$/u, (m) => ["label.addHint", {label: m[1]!}]],
  // bfd31802: a name holding an invisible character is never suggested; the hint says what to retype.
  [/^The name holds an invisible character \(U\+[0-9A-F]+\) after ".*"; retype it as (.+)$/u, (m) => ["name.invisibleHint", {name: m[1]!}]],
  [/^The label on line (\d+) holds an invisible character; retype that line as \*(.+)$/u, (m) => ["label.invisibleLineHint", {line: m[1]!, label: m[2]!}]],
];
rule(["PXSTORY1117"], shape(/^Unknown choice target: (.+)$/u, (m) => ["label.unknownChoice", {label: m[1]!}], labelHints));
rule(["PXSTORY1118"],
  shape(/^Unknown jump target:$/u, () => ["label.missingJump"], [[/^Write the label to jump to: \[jump name\]$/u, () => ["label.missingJumpHint"]]]),
  shape(/^Unknown jump target: (.+)$/u, (m) => ["label.unknownJump", {label: m[1]!}], labelHints));
rule(["PXSTORY1119"],
  shape(/^Unknown call target:$/u, () => ["label.missingCall"], [[/^Write the label to call: \[call name\]$/u, () => ["label.missingCallHint"]]]),
  shape(/^Unknown call target: (.+)$/u, (m) => ["label.unknownCall", {label: m[1]!}], labelHints));
// Since bfd31802 the hint names the first one's line and a free name; a project build names the label as written.
rule(["PXSTORY1101"], shape(/^Duplicate label: (.+)$/u, (m) => ["label.duplicate", {label: m[1]!}], [
  [/^\*(.+?) is already on line (\d+); rename this one \(for example \*(\S+)\)/u, (m) => ["label.duplicateHintLine", {label: m[1]!, line: m[2]!, suggestion: `*${m[3]!}`}]],
], () => ["label.duplicateHint"]));

rule(["PXSTORY1304"], shape(/^Unknown Story scene: (.+)$/u, (m) => ["scene.unknown", {scene: m[1]!}], [
  [/^Did you mean scene=(.+)\?$/u, (m) => ["scene.didYouMean", {suggestion: m[1]!}]],
  [/^Scenes are listed in the story index: (.+)$/u, (m) => ["scene.knownHint", {list: listOf(m[1]!)}]],
]));
rule(["PXSTORY1305"], shape(/^Story scene (\S+) does not define label (.+)$/u, (m) => ["scene.noLabel", {scene: m[1]!, label: m[2]!}], [
  [/^Did you mean (.+?)\? The labels of (\S+) are in (.+)$/u, (m) => ["scene.noLabelDidYouMean", {suggestion: m[1]!, scene: m[2]!, file: m[3]!}]],
  [/^Add the label \*(.+?) to (.+), or leave the label out to start at the scene's beginning$/u, (m) => ["scene.noLabelAdd", {label: m[1]!, file: m[2]!}]],
]));

rule(["PXSTORY1199"], shape(/^Unknown Story command: (.+)$/u, (m) => ["command.unknown", {name: m[1]!}], [
  [/^Did you mean \[(.+)\]\?$/u, (m) => ["command.didYouMean", {suggestion: m[1]!}]],
  [/^docs\/story-reference\.md lists every command$/u, () => ["hint.storyReference"]],
]));

/** A command or one of its arguments in the Story editor's words (`[bg]` → 背景, `duration` → 時間); the name itself when it has none. */
function commandLabel(name: string) {
  return storyNames(locale()).command(name) ?? name;
}
function paramLabel(name: string) {
  return storyNames(locale()).param(name) ?? name;
}

rule(["PXSTORY1017"],
  // [hide character=yuki] (engine 21853683): the character goes by place; the hint is the line written so (the fix writes it).
  shape(/^Unknown hide argument: character$/u, () => ["hide.byPlace"], [[/^\[hide [^\]]+\]$/u, () => ["hide.byPlaceHint"]]]),
  shape(/^Unknown speaker option: (.+)$/u, (m) => ["argument.unknownSpeaker", {name: m[1]!}]),
  shape(/^Unknown (\S+) argument: (.+)$/u, (m) => ["argument.unknown", {command: commandLabel(m[1]!), name: m[2]!}], [
    [/^Did you mean (.+)=\?$/u, (m) => ["argument.didYouMean", {suggestion: paramLabel(m[1]!)}]],
    [/^\[(.+)\] takes no named arguments$/u, (m) => ["argument.none", {command: commandLabel(m[1]!)}]],
    [/^docs\/story-reference\.md lists what \[(.+)\] takes$/u, (m) => ["argument.reference", {command: commandLabel(m[1]!)}]],
    [/^\[(.+?)\] takes (.+)$/u, (m) => ["argument.takes", {command: commandLabel(m[1]!),
      list: listOf(m[2]!.split(/,\s*/u).map((item) => paramLabel(item.replace(/=$/u, ""))).join(", "))}]],
    // time= (as KAG writes it), a stop's fade=, [move]'s position=, intro=: the line as this language writes it.
    [/^\[[^\]]*\](?:: .+)?$/u, () => ["argument.writtenAsHint"]],
  ]));
// A required field left out (an extension's [map.open] without its map): named as the fields panel names it, no syntax.
rule(["PXSTORY1201"], shape(/^Command (\S+) requires argument (\S+)$/u, (m) => ["argument.required", {command: commandLabel(m[1]!), name: paramLabel(m[2]!)}], [],
  () => ["argument.requiredHint"]));
rule(["PXSTORY1016"],
  shape(/^Duplicate command argument: (.+)$/u, (m) => ["argument.duplicate", {name: paramLabel(m[1]!)}]));

const variableHints: HintShape[] = [
  didYouMean,
  [/^Declare it with \[var (\S+)=0\]$/u, (m) => ["variable.declareHint", {name: m[1]!}]],
];
rule(["PXSTORY1122"], shape(/^Unknown game variable: (.+)$/u, (m) => ["variable.unknown", {name: m[1]!}], variableHints));
rule(["PXSTORY1133"], shape(/^Invalid (?:condition expression|choice condition): Unknown game variable '([^']+)'$/u,
  (m) => ["variable.unknownInCondition", {name: m[1]!}], variableHints, (m) => ["variable.declareHint", {name: m[1]!}]));
// A calculation in a condition or [set] the compiler cannot read (C7): said in the author's words, never cut off,
// and a list check written like another language's (contains, includes) points to has() and the 包含 menu.
const functionsHint: HintShape = [/^random\(1, 6\), chance\(30\)/u, () => ["expression.functionsHint"]];
const operatorsHint: HintShape = [/^Use \+ - \* \/ % \( \), comparisons and && \|\| ! with numbers, variables and quoted text$/u, () => ["expression.incompleteHint"]];
rule(["PXSTORY1133", "PXSTORY1254"], shape(/^Invalid (?:condition expression|choice condition|\[set\] expression|\[\w+\] expression): Unknown function '([^']+)'; Story expressions can call .+$/u,
  (m) => ["expression.unknownFunction", {name: m[1]!}], [functionsHint],
  (m) => (/^(?:contains|includes|in|has_item|hasItem|inList)$/iu.test(m[1]!) ? ["expression.useHas"] : ["expression.functionsHint"])));
rule(["PXSTORY1133", "PXSTORY1254"], shape(/^Invalid (?:condition expression|choice condition|\[set\] expression|\[\w+\] expression): Expected an expression at column (\d+)$/u,
  (m) => ["expression.incomplete", {column: m[1]!}], [operatorsHint], () => ["expression.incompleteHint"]));
rule(["PXSTORY1253"], (record, message) => {
  const match = /^Text shows \{([^}]+)\}, but no variable (\S+) is declared; the Player shows nothing there$/u.exec(message);
  if (!match) return null;
  const details = typeof record.details === "string" ? record.details.trim() : "";
  // The engine's advice is in `details` here: worded as the hint, so it is not shown twice.
  if (details !== "" && !/^Declare it with \[var \S+=""\] or fix the name$/u.test(details)) return null;
  if (hintOf(record, []) === unmatched) return null;
  return {message: ["variable.notDeclaredInText", {braced: `{${match[1]!}}`}], hint: ["variable.notDeclaredInTextHint", {name: match[2]!}], hideDetails: details !== ""};
});
rule(["PXBUILD1141"], shape(/^Story reads (\S+), but nothing sets it, so it is always (.+)$/u, (m) => ["variable.neverSet", {name: m[1]!, value: m[2]!}], [
  [/^Set it somewhere with \[set (\S+)=\.\.\.\] or \[add \S+ 1\], or list PXBUILD1141 in ignoreWarnings in prismatix\.json if something else sets it$/u, (m) => ["variable.neverSetHintAdd", {name: m[1]!}]],
  [/^Set it somewhere with \[set (\S+)=\.\.\.\], or list PXBUILD1141 in ignoreWarnings in prismatix\.json if something else sets it$/u, (m) => ["variable.neverSetHint", {name: m[1]!}]],
]));

// Files ------------------------------------------------------------------------------

rule(["PXBUILD1044"], shape(/^Project dependency source is missing: (.+)$/u, (m) => ["asset.missing", {file: m[1]!}], [
  [/^Referenced from (.+?)\. Add the file, or fix the path: it starts at the project folder and its letter case must match$/u, (m) => ["asset.missingHintFrom", {from: m[1]!}]],
  [/^Add the file, or fix the path: it starts at the project folder and its letter case must match$/u, () => ["asset.missingHint"]],
]));

// An extension's declared data file (PXBUILD1145): made from its editor, not with a command line.
rule(["PXBUILD1145"], shape(/^(.+?) is missing: \S+ reads it$/u, (m) => ["extensionData.missing", {file: m[1]!}], [
  [/^Run prismatix extension data --init to write (?:its|the file's) default, then fill it in$/u, () => ["extensionData.missingHint"]],
]));

const categories = new Set(["bg", "rule", "sprite", "voice", "bgm", "se", "ambience", "video"]);
const categoryName = (category: string) => translate(table, current, `category.${category}` as Key);
rule(["PXSTORY1160"], shape(/^No (\S+) asset named (.+) under (.+)$/u,
  (m) => categories.has(m[1]!) ? ["asset.noNamed", {category: categoryName(m[1]!), name: m[2]!, roots: m[3]!}] : null, [
    didYouMean,
    [/^Put the file in (.+), or write its path from the project folder$/u, (m) => ["asset.putHint", {roots: m[1]!}]],
  ]));
rule(["PXSTORY1161"], shape(/^Story (\S+) name (.+) matches several files; write more of the path$/u,
  (m) => categories.has(m[1]!) ? ["asset.ambiguous", {category: categoryName(m[1]!), name: m[2]!}] : null, [], () => ["asset.ambiguousHint"]));

const unusedHint: HintShape = [/^Remove it if you no longer need it\. To stop this check, list PXBUILD1140 in ignoreWarnings in prismatix\.json$/u, () => ["asset.unusedHint"]];
rule(["PXBUILD1140"],
  shape(/^(\d+) more media files are not used by any Story, screen or character$/u, (m) => ["asset.unusedMore", {count: m[1]!}], [unusedHint]),
  shape(/^(.+) is not used by any Story, screen or character, but the game still ships it$/u, (m) => ["asset.unused", {file: m[1]!}], [unusedHint]),
  shape(/^(.+) is not used by any Story, screen or character$/u, (m) => ["asset.unusedPlain", {file: m[1]!}], [unusedHint]));

// Save IDs ---------------------------------------------------------------------------

function idCounts(text: string): string | null {
  if (text === "moved or rewritten") return translate(table, current, "ids.counts.moved");
  const parts = text.split(", ").map((part) => {
    const match = /^(\d+) (new|removed)$/u.exec(part);
    return match ? translate(table, current, match[2] === "new" ? "ids.counts.new" : "ids.counts.removed", {count: match[1]!}) : null;
  });
  return parts.every((part) => part !== null) ? parts.join(current === "en" ? ", " : "、") : null;
}

const reviewHint: HintShape = [/^Saved games find their place by these IDs: run prismatix ids --sync to see the changes, then prismatix ids --sync --write$/u, () => ["ids.reviewHint"]];
rule(["PXSTORY1405"],
  shape(/^Story lines changed since their save IDs were written \((.+)\); checks and playtests use temporary IDs for them$/u,
    (m) => {
      const counts = idCounts(m[1]!);
      return counts === null ? null : ["ids.unsaved", {counts}];
    }, [
      [/^Before you release, run prismatix ids --sync to review the changes, then prismatix ids --sync --write$/u, () => ["ids.unsavedHintReview"]],
      [/^Before you release, check old saves, then run prismatix ids --sync --write --accept-removals$/u, () => ["ids.unsavedHintRemovals"]],
      [/^Before you release, run prismatix ids --sync --write$/u, () => ["ids.unsavedHint"]],
    ]),
  shape(/^Story identity map has (\d+) entries but source has (\d+) operations; run prismatix ids .+$/u,
    (m) => ["ids.mapCount", {entries: m[1]!, operations: m[2]!}], [reviewHint]));
rule(["PXSTORY1408"], shape(/^Story operation (\d+) changed kind or command; review its saved identity$/u, (m) => ["ids.changedKind", {index: m[1]!}], [reviewHint]));
rule(["PXSTORY1409"], shape(/^Story operation (\d+) appears to have moved; review its saved identity$/u, (m) => ["ids.moved", {index: m[1]!}], [reviewHint]));

// Since engine e3233a78 an ambiguous sync names the lines in its hint; the
// Studio puts them in the message and says what to do in its own words.
/** "5 and 7", "5" (the engine's line lists) in the author's language. */
const lineList = (text: string) => text.split(/ and |,\s*/u).map((item) => item.replace(/^line /u, "").trim()).filter(Boolean).join(locale() === "en" ? ", " : "、");
const sameTextHint = /^Lines (.+?) read the same, so it cannot be told which one moved or changed\. Undo the move, run prismatix ids --sync --write, then move the line again with no other edit \(or change one of the lines so they differ\)$/u;
rule(["PXSTORY1413"],
  (record, message) => {
    if (message !== "Story operation appears to have moved; review its saved identity manually") return null;
    const match = sameTextHint.exec(typeof record.hint === "string" ? record.hint.trim() : "");
    return match ? {message: ["ids.sameText", {lines: lineList(match[1]!)}], hint: ["ids.sameTextHint"]} : null;
  },
  (record, message) => {
    if (message !== "Removed Story operation appears elsewhere; review its saved identity manually") return null;
    const match = /^Operation \d+ of the sidecar is gone from its place and reads the same as line (.+?)\. Lines .+$/u.exec(typeof record.hint === "string" ? record.hint.trim() : "");
    return match ? {message: ["ids.removedTwin", {lines: lineList(match[1]!)}], hint: ["ids.sameTextHint"]} : null;
  });
// Engine bd84de27: lines rewritten while others were added or removed can be given new IDs.
rule(["PXCLI1702"], shape(/^(\d+) save IDs? of (.+?) can be dropped and (\d+) lines? given new ones$/u,
  (m) => ["ids.renewable", {removed: m[1]!, path: m[2]!, added: m[3]!}],
  [[/^If (?:these|the) lines were written anew/u, () => ["ids.renewableHint"]]], () => ["ids.renewableHint"]));
rule(["PXSTORY1414"], (record, message) => {
  if (!message.startsWith("Story edits are ambiguous: changed and inserted/removed operations overlap")) return null;
  const match = /^Lines (\d+) to (\d+) were both rewritten and added or removed\. /u.exec(typeof record.hint === "string" ? record.hint.trim() : "");
  return match ? {message: ["ids.rewriteAndInsert", {first: match[1]!, last: match[2]!}], hint: ["ids.rewriteFirstHint"]} : null;
});
rule(["PXSTORY1415"], (record, message) => {
  if (message !== "Story operation changed kind or command; review its saved identity manually") return null;
  const match = /^Line (\d+) was .+ and is now .+: a save made there cannot resume on it\. /u.exec(typeof record.hint === "string" ? record.hint.trim() : "");
  return match ? {message: ["ids.kindChangedLine", {line: match[1]!}], hint: ["ids.kindChangedHint"]} : null;
});
rule(["PXSTORY1416"], (record, message) => {
  if (message !== "Inserted Story operation duplicates an existing operation; review identities manually") return null;
  const match = /^Line (\d+) reads the same as (.+?), so it cannot be told which one is new\. /u.exec(typeof record.hint === "string" ? record.hint.trim() : "");
  if (!match) return null;
  const others = match[2] === "a line that was removed" ? translate(table, current, "ids.removedLine") : translate(table, current, "ids.lineList", {lines: lineList(match[2]!)});
  return {message: ["ids.insertedTwin", {line: match[1]!, others}], hint: ["ids.insertSeparatelyHint"]};
});
// An [id] line (engine ed4b6373): a line's save identity is kept in the .pxids.json file; `ids --write` moves it there.
rule(["PXSTORY1419"], (_record, message) => (message.startsWith("[id] lines are not Story")
  ? {message: ["ids.inStory"], hint: ["ids.inStoryHint"]} : null));
// Moving [id] lines into the save ID file (engine fdad6bc3, ids --write): what stops a line moving.
rule(["PXSTORY1422"], (_record, message) => {
  const match = /^Line \d+: \[id ([^\]]+)\] names line (\d+), which the identity file already knows as \S+$/u.exec(message);
  return match ? {message: ["ids.taken", {target: match[2]!}], hint: ["ids.takenHint", {name: match[1]!}]} : null;
});
rule(["PXSTORY1423"], shape(/^Line \d+: the identity file already gives (\S+) to operation \d+$/u,
  (m) => ["ids.nameTaken", {name: m[1]!}], [[/^Each name is one line's\./u, () => ["ids.nameTakenHint"]]]));
rule(["PXSTORY1424"], shape(/^The line \[id ([^\]]+)\] names cannot be found in the identity file$/u,
  (m) => ["ids.unplaced", {name: m[1]!}], [
    [/ line (\d+) stops it being brought in line: /u, (m) => ["ids.unplacedHint", {line: m[1]!}]],
    [/^The identity file is behind the Story/u, () => ["ids.unplacedHintAny"]],
  ]));
// [hide yuki image=cg1], [hide image=cg1 transition=fade] (engine 21853683): a layer's hide takes only a time.
rule(["PXSTORY1245"], shape(/^hide image= takes only a duration; hide characters in a separate \[hide\]$/u,
  () => ["hide.imageOnly"], [], () => ["hide.imageOnlyHint"]));
// player.titleBgm written as one path: the list of rules is the only form (the Player › Title music group writes it).
rule(["PXBUILD1112"], (_record, message) => (message.startsWith("player.titleBgm is a list of rules")
  ? {message: ["titleBgm.notList"], hint: ["titleBgm.notListHint"]} : null));
// inputBindings (engine ed4b6373): the Game data › Input actions tab converts them in one step.
rule(["PXSDKSEM1121"], (_record, message) => (message.startsWith("inputBindings is not a game catalogue field")
  ? {message: ["input.bindings"], hint: ["input.bindingsHint"]} : null));
rule(["PXSTORY1417"], (record, message) => {
  if (!/^(?:Moved lines need the Story the sidecar was written for \(previousSource\)|previousSource is not the Story this sidecar was written for|Moved line \d+ -> \d+(?: \(\d+ lines\))? names no matching operation)$/u.test(message)) return null;
  return hintOf(record, [[/./u, () => ["ids.movesOutOfStepHint"]]]) === unmatched ? null : {message: ["ids.movesOutOfStep"], hint: ["ids.movesOutOfStepHint"]};
});

// Story syntax -----------------------------------------------------------------------

const fixed = (codes: readonly string[], text: string, key: Key, hints: readonly HintShape[] = [], absent?: Key) =>
  rule(codes, shape(new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}$`, "u"), () => [key], hints, absent ? () => [absent] : undefined));

// An extension manifest's two sides (engine docs/studio-extensions.md "Diagnostics"): the Extensions editor's engine check shows them.
fixed(["PXSDKSEM1126"], "A Studio side (\"studio\") needs \"schemaRevision\": 2; this manifest is revision 1", "ext.studioRevision", [[/./u, () => ["ext.studioRevisionHint"]]], "ext.studioRevisionHint");
fixed(["PXSDKSEM1127"], "An extension has a game side (\"entry\") or a Studio side (\"studio\"), or both", "ext.noSide", [], "ext.noSideHint");
rule(["PXSDKSEM1128"], shape(/^A Studio-only extension \(no "entry"\) cannot have "(\w+)"; add an "entry" to give it a game side$/u,
  (m) => ["ext.studioOnlyField", {field: m[1]!}], [], () => ["ext.studioOnlyFieldHint"]));
fixed(["PXSDKSEM1129"], "studio.requiredStudioVersion is not a SemVer range", "ext.studioRange", [], "ext.studioRangeHint");
rule(["PXSDKSEM1130"], shape(/^Studio (?:assetTypes|parameterOptions|importers) ids must be unique$/u, () => ["ext.duplicateId"], [], () => ["ext.duplicateIdHint"]));
rule(["PXSDKSEM1131"], shape(/^A Studio inspector names an asset type the extension does not declare/u, () => ["ext.inspectorType"], [], () => ["ext.inspectorTypeHint"]));
fixed(["PXSDKSEM1132"], "An extension has at most one Studio inspector per asset type", "ext.inspectorTwice", [], "ext.inspectorTwiceHint");
fixed(["PXSDKSEM1141"], "A Studio importer's accept list is for pick \"files\"; a folder is picked whole", "ext.importerAccept", [], "ext.importerAcceptHint");
// A data file field's words (title, labels, description, descriptions; engine 325c4258).
rule(["PXSDKSEM1149"], shape(/^Extension data field text: (title|labels|description|descriptions)\b/u,
  (m) => [m[1]!.startsWith("description") ? "ext.dataFieldDescription" : "ext.dataFieldName"], [], () => ["ext.dataFieldTextHint"]));
// A file an extension's data names in a field its schema does not mark ships only if something else names it (engine 0.1.0-rc.4).
rule(["PXBUILD1148"], shape(/^(\S+) names (\S+) \(\S*\), which does not ship with the game$/u,
  (m) => ["extensionData.unshipped", {data: m[1]!.split("/").pop() ?? m[1]!, file: m[2]!.split("/").pop() ?? m[2]!}],
  [[/resourceFilter/u, () => ["extensionData.unshippedHint"]]], () => ["extensionData.unshippedHint"]));
// A data file the game lacks reads as its declared default (engine 8e5a8b95).
rule(["PXJS7002"], shape(/^extension data file is missing: (\S+)$/u, (m) => ["extensionData.missing", {file: m[1]!.split("/").pop() ?? m[1]!}],
  [[/which this game does not have/u, () => ["extensionData.missingHint"]]], () => ["extensionData.missingHint"]));
fixed(["PXSTORY1012"], "Command is missing a closing bracket", "syntax.closingBracket");
fixed(["PXSTORY1013"], "Unterminated quoted command argument", "syntax.unterminatedQuote");
fixed(["PXSTORY1240"], "A [choice] block holds `- text -> label` lines", "syntax.choiceLines");
fixed(["PXSTORY1240"], "A choice option needs -> and a label: `- text -> label`", "syntax.choiceArrow");
fixed(["PXSTORY1240"], "A choice option needs text before ->", "syntax.choiceText");
fixed(["PXSTORY1240"], "A quoted choice text must be followed by -> label", "syntax.choiceQuoted");
// Revision 4: an option's lines (its body), names in any language, subroutines, loops.
fixed(["PXSTORY1240"], "-> needs the label to go to after it", "syntax.arrowNoLabel", [[/^- .+ -> label, or - .+ \(without ->\) to go on after the choice$/u, () => ["syntax.arrowNoLabelHint"]]]);
fixed(["PXSTORY1240"], "An option starts with - and a space", "syntax.optionSpace");
rule(["PXSTORY1240"], shape(/^\[(\S+)\] in a \[choice\] block belongs to an option$/u, (m) => ["syntax.lineBeforeOption", {command: m[1]!}], [], () => ["syntax.lineBeforeOptionHint"]));
rule(["PXSTORY1336"], shape(/^\*(.+) is inside an option's body; a label cannot be$/u, (m) => ["body.label", {label: m[1]!}],
  [[/^Move \*(.+) out of the choice/u, () => ["body.labelHint"]]]));
rule(["PXSTORY1337"],
  shape(/^\[(\S+)\] opened in an option's body must end in it$/u, (m) => ["body.unclosed", {command: m[1]!}], [[/^Add \[end/u, () => ["body.unclosedHint"]]]),
  shape(/^\[(\S+)\] in an option's body (?:belongs to|closes) an \[(\S+)\] opened outside the body$/u, (m) => ["body.outside", {command: m[1]!, opener: m[2]!}],
    [[/./u, () => ["body.outsideHint"]]]));
rule(["PXSTORY1326"], shape(/^\[local\] belongs in a subroutine; outside one, (.+) is a game variable$/u, (m) => ["sub.localOutside", {name: m[1]!}],
  [[/^\[var .+\]$/u, () => ["sub.localOutsideHint"]]]));
rule(["PXSTORY1324"],
  shape(/^(.+) goes to \*(.+), a subroutine; it runs only through \[call\]$/u, (m) => ["sub.jumpInto", {label: m[2]!}], [[/^\[call /u, () => ["sub.jumpIntoHint"]]]),
  shape(/^(.+) goes into \*(.+), a subroutine, at \*(.+); it runs only through \[call\]$/u, (m) => ["sub.jumpInto", {label: m[2]!}], [[/^\[call /u, () => ["sub.jumpIntoHint"]]]),
  shape(/^(.+) leaves the subroutine \*(.+), whose call would stay open$/u, (m) => ["sub.jumpOut", {label: m[2]!}], [[/./u, () => ["sub.jumpOutHint"]]]),
  // The story running on into a subroutine from the line above it.
  shape(/^The story runs into \*(.+), a subroutine, from the line above; it runs only through \[call\]$/u, (m) => ["sub.runsInto", {label: m[1]!}],
    [[/^Put \[end\] /u, (m) => ["sub.runsIntoHint", {label: /before \*(\S+)/u.exec(m.input)?.[1] ?? ""}]]]));
rule(["PXSTORY1256"], shape(/^Variables (\S+) \(.+\) and (\S+) \(.+\) look the same but are different names$/u, (m) => ["name.lookAlike", {first: m[1]!, second: m[2]!}],
  [[/^Use one spelling/u, () => ["name.lookAlikeHint"]]]));
fixed(["PXSTORY1179"], "A line holding only [w] shows nothing; [wait] waits for a click without text", "markup.onlyW");
fixed(["PXSTORY1189"], "[s] is not closed: to stop the story here use [end]; for strikethrough close it with [/s]", "markup.sUnclosed");
fixed(["PXSTORY1189"], "[u] is not closed: close the underline with [/u]", "markup.uUnclosed");
fixed(["PXSTORY1189"], "[link=...] is not closed: close the link text with [/link]", "markup.linkUnclosed");
rule(["PXSTORY1197"], shape(/^\[(.+)\] does not work in a choice option's text: an option is shown whole and clicked$/u, (m) => ["markup.notInOption", {tag: m[1]!}]));
rule(["PXSTORY1257"], shape(/^Argument (\S+): (.+)$/u, (m) => ["sub.argumentText", {name: m[1]!}], [[/^\[call .+\]$/u, () => ["sub.argumentTextHint"]]]));
rule(["PXSTORY1312"], shape(/^(\S+) is the \[for\] loop's variable; it takes each item in turn$/u, (m) => ["loop.resultIsLoop", {name: m[1]!}],
  [[/^Put the result in another variable: -> (\S+)$/u, (m) => ["loop.resultIsLoopHint", {name: m[1]!}]]]));
fixed(["PXSTORY1325"], "[return value] gives a value back to a [call], but this line is not in a subroutine", "sub.returnOutside",
  [[/^Put it under a label/u, () => ["sub.returnOutsideHint"]]]);
fixed(["PXSTORY1241"], "[choice] block is missing its [endchoice]", "syntax.choiceUnclosed",
  [[/^Add a line \[endchoice\] after the last option/u, () => ["syntax.choiceUnclosedHint"]]]);
// bfd31802: [endchoice] with more after it (a comment) is reported at that line, with the line as it should be.
rule(["PXSTORY1241"], shape(/^\[choice\] block is missing its \[endchoice\]; line (\d+) has more after \[endchoice\], which must be alone on its line$/u,
  (m) => ["syntax.endchoiceExtra", {line: m[1]!}], [
    [/^\[endchoice\] {2,}\(put the comment on a line of its own: .+\)$/u, () => ["syntax.endchoiceCommentHint"]],
    [/^\[endchoice\]$/u, () => ["syntax.endchoiceExtraHint"]],
  ]));
rule(["PXSTORY1241"], shape(/^\[choice\] block is missing its \[endchoice\]; line (\d+) writes it with full-width brackets ［ ］$/u,
  (m) => ["syntax.endchoiceFullWidth", {line: m[1]!}], [[/^\[endchoice\]$/u, () => ["syntax.fullWidthHint"]]]));
// Engine e3233a78: slips of an input method, an arrow look-alike, words after an option's label.
const dashSlip = shape(/^This line starts with (\S), not the hyphen of an option, so it is text in the option above$/u,
  (m) => ["syntax.dashSlip", {dash: m[1]!}], [[/^- .+$/u, () => ["syntax.dashSlipHint"]]]);
rule(["PXSTORY1294", "PXSTORY1240"], dashSlip);
rule(["PXSTORY1294"], shape(/^This command is written with full-width brackets ［ ］, so it is shown as text$/u, () => ["syntax.fullWidthCommand"],
  [[/^\[.+\]$/u, () => ["syntax.fullWidthHint"]]]));
rule(["PXSTORY1240"],
  shape(/^(.+) is not the arrow of a choice option; write -> \(a hyphen and >\)$/u, (m) => ["syntax.arrowLookalike", {arrow: m[1]!}],
    [[/^- .+ {2,}\(quote the text if .+\)$/u, (m) => ["syntax.arrowLookalikeHint", {arrow: /quote the text if (.+?) is part of it/u.exec(m[0])?.[1] ?? "→"}]]]),
  shape(/^(.+) after the label is not part of an option; after -> come the label and if <condition>$/u, (m) => ["syntax.afterLabel", {words: m[1]!}],
    [[/^- .+ if <condition> .+$/u, () => ["syntax.afterLabelConditionHint"]], [/^- .+$/u, () => ["hint.removeExtra"]]]));
// [list.add] and the like take one calculation after the list (and the key); commas only inside parentheses.
const oneLineEach: HintShape = [/^\[[^\]]+\](?: \[[^\]]+\])+$/u, () => ["list.oneLineEachHint"]];
rule(["PXSTORY1310"],
  // bfd31802: [list.clear L x] and [table.clear T x] report the words left over.
  shape(/^(list|table)\.clear takes only the (?:list|table); (.+) is left over$/u, (m) => [m[1] === "list" ? "list.clearOnly" : "table.clearOnly", {words: m[2]!}],
    [[/^\[(?:list|table)\.clear [^\]]+\]/u, () => ["hint.removeExtra"]]]),
  shape(/^(?:list|table)\.\S+ takes its values without commas$/u, () => ["list.noCommas"], [oneLineEach, [/^\[.+\]$/u, () => ["list.removeCommasHint"]]]),
  shape(/^table\.remove takes only a key; (.+) is left over$/u, (m) => ["list.removeKeyOnly", {words: m[1]!}], [[/^\[table\.remove .+\]$/u, () => ["hint.removeExtra"]]]),
  shape(/^(?:list|table)\.\S+ takes one calculation as (?:an item|a value|an amount); (.+) is left over$/u, (m) => ["list.leftover", {words: m[1]!}],
    [oneLineEach, [/^\[.+\], or join the words into one calculation with an operator such as \+$/u, () => ["list.joinHint"]]]));
fixed(["PXSTORY1241"], "[endchoice] closes no [choice] block", "syntax.endchoiceAlone", [[/^Delete this line/u, () => ["syntax.endchoiceAloneHint"]]]);
// bfd31802: [choice] then [endchoice] with no option is PXSTORY1242 (it was 1241 and 1116).
fixed(["PXSTORY1242"], "[choice] block has no options", "syntax.choiceEmpty", [[/^Write each option under \[choice\]/u, () => ["syntax.choiceEmptyHint"]]]);
fixed(["PXSTORY1110"], "bg requires a resource", "syntax.requires.bg");
fixed(["PXSTORY1112"], "show requires a character alias", "syntax.requires.show");
fixed(["PXSTORY1120"], "wait requires a duration", "syntax.requires.wait");
rule(["PXSTORY1120"], shape(/^wait takes a duration, not (.+)$/u, (m) => ["syntax.waitNotDuration", {value: m[1]!}]));
fixed(["PXSTORY1121"], "set requires a variable and value", "syntax.requires.set",
  [[/^Write \[set name=value\] or \[set name = expression\]$/u, () => ["syntax.requires.setHint"]]]);
fixed(["PXSTORY1420"], "input needs var= naming a variable", "syntax.input.var");
fixed(["PXSTORY1421"], "input max must be an integer from 1 to 256", "syntax.input.max");

// Loops (bfd31802: the messages name [for] and [endfor] as well as [while]) ----------------

const loopKind = (kind: string) => kind === "for" ? "for" : "while";
rule(["PXSTORY1290"],
  shape(/^\[(else|elseif)\] inside a \[(while|for)\] belongs to an \[if\] opened before the loop$/u, (m) => ["loop.elseOutside", {command: m[1]!}],
    [[/^Close the loop with \[end(while|for)\] first, or open an \[if\] inside the loop$/u, (m) => ["loop.closeFirstHint", {kind: loopKind(m[1]!)}]]]),
  shape(/^\[endif\] inside a \[(while|for)\] closes an \[if\] opened before the loop$/u, () => ["loop.endifOutside"],
    [[/^Close the loop with \[end(while|for)\] first$/u, (m) => ["loop.closeLoopFirstHint", {kind: loopKind(m[1]!)}]]]),
  shape(/^\[(endwhile|endfor)\] closes no loop$/u, (m) => ["loop.closesNothing", {command: m[1]!}], [[/^Start the loop with /u, () => ["loop.closesNothingHint"]]]),
  shape(/^\[(endwhile|endfor)\] closes a \[(while|for)\] loop$/u, (m) => ["loop.wrongEnd", {command: m[1]!, kind: m[2]!}],
    [[/^Close it with \[end(while|for)\]$/u, (m) => ["loop.wrongEndHint", {kind: loopKind(m[1]!)}]]]),
  shape(/^\[(endwhile|endfor)\] comes before the \[endif\] of an \[if\] inside the loop$/u, (m) => ["loop.endBeforeEndif", {command: m[1]!}],
    [[/^Close the \[if\] with \[endif\] before /u, (m) => ["loop.endifFirstHint", {command: /\[(end\w+)\]$/u.exec(m.input)?.[1] ?? "endwhile"}]]]),
  shape(/^\[(while|for)\] is missing its \[end(?:while|for)\]$/u, (m) => ["loop.unclosed", {kind: m[1]!}],
    [[/^Add \[end(while|for)\] after the lines the loop repeats$/u, (m) => ["loop.unclosedHint", {kind: loopKind(m[1]!)}]]]));
rule(["PXSTORY1292"], shape(/^\[(break|continue)\] is only allowed inside a \[while\] or \[for\] loop$/u, (m) => ["loop.onlyInside", {command: m[1]!}], [
  [/^Use \[jump label\] to go elsewhere/u, () => ["loop.breakHint"]],
  [/^Put \[continue\] between /u, () => ["loop.continueHint"]],
]));

// Sections, options and text tags ----------------------------------------------------------

fixed(["PXSTORY1010"], "Label must be a stable identifier", "label.notIdentifier", [], "label.notIdentifierHint");
const nameHints: HintShape[] = [
  [/^Names have no spaces; join the words with _ \((.+)\)$/u, (m) => ["name.noSpaces", {name: m[1]!}]],
  [/^Names use letters and digits of any language, _, - and \.; other signs belong in text$/u, () => ["name.signs"]],
];
rule(["PXSTORY1010"], shape(/^Label must be a name: letters and digits of any language, _, - and \. \((.*)\)$/u, (m) => ["label.notName", {name: m[1]!}], nameHints));
// bfd31802: `*a b` (a label with a space, not a subroutine's parameter) and a label holding an invisible character.
rule(["PXSTORY1010"], shape(/^A label name has no spaces \((.+)\)$/u, (m) => ["label.noSpaces", {name: m[1]!}]));
rule(["PXSTORY1010"], shape(/^Label (.+) holds an invisible character \(U\+[0-9A-F]+\) after ".*"$/u, (m) => ["label.invisible", {label: m[1]!}],
  [[/^The name holds an invisible character \(U\+[0-9A-F]+\) after ".*"; retype it as (.+)$/u, (m) => ["name.invisibleHint", {name: m[1]!}]]]));
fixed(["PXSTORY1116"], "choice requires text and goto", "option.needsTextAndTarget");
rule(["PXSTORY1180"], shape(/^\[(.+)\] is not a text tag; the Player hides it$/u, (m) => ["markup.notTag", {tag: m[1]!}]));
rule(["PXSTORY1182"],
  shape(/^\[(\S+)\] is not closed; it lasts to the end of the line$/u, (m) => ["markup.notClosed", {tag: m[1]!}]),
  shape(/^\[\/?(.+?)\] closes no open \[(.+)\]$/u, (m) => ["markup.closesNothing", {tag: m[2]!}]));
rule(["PXSTORY1184"], shape(/^\[(.+)\] inside a ruby base is shown as written; put (?:style tags )?(?:it )?around \[ruby\]$/u, (m) => ["markup.insideRuby", {tag: m[1]!}]));
rule(["PXSTORY1181"],
  shape(/^\[size=(.*)\] must be 1-400 pixels or 10%-400%$/u, (m) => ["markup.size", {value: m[1]!}]),
  shape(/^\[color=(.*)\] must be #RRGGBB or #RRGGBBAA$/u, (m) => ["markup.color", {value: m[1]!}]),
  shape(/^\[font=\] needs a font file$/u, () => ["markup.font"]));

// Fonts, the engine itself ------------------------------------------------------------

rule(["PXCLI1060"], shape(/^(\d+) character\(s\) of Story, UI or locale strings have no glyph in any (\S+) fontChain font and would show as empty boxes; add a font that covers them to the locale's fontChain$/u,
  (m) => ["font.missingGlyphs", {count: m[1]!, locale: m[2]!}], [], () => ["font.missingGlyphsHint"]));
// The engine since 7760dd28: the hint names the one command that fixes it (the language's stock font) or the file to change.
rule(["PXCLI1060"], shape(/^(\d+) character\(s\) would show as empty boxes in (\S+): no font of its fontChain has them$/u,
  (m) => ["font.missingGlyphs", {count: m[1]!, locale: m[2]!}], [
    [/^Run `prismatix add fonts` to give \S+ (.+), which has them\.$/u, (m) => ["font.addFontsHint", {font: m[1]!}]],
    [/^Add a font that has them to "fontChain" in \S+\.$/u, () => ["font.missingGlyphsHint"]],
  ], () => ["font.missingGlyphsHint"]));

// Translation and voice by line ID (engine d61b4c56) -------------------------------------
// `prismatix l10n` and `prismatix voice`: refusals, the import's per-line checks (each message starts
// with the line: `id (file:line)`), the recordings' checks, and the warnings every check gives.

const anyHint = (key: Key): HintShape[] => [[/[\s\S]*/u, () => [key]]];
rule(["PXCLI1705"],
  shape(/^The project has only its source language \((\S+)\)$/u, (m) => ["l10n.onlySource", {locale: m[1]!}], anyHint("l10n.onlySourceHint"), () => ["l10n.onlySourceHint"]),
  shape(/^Name the language: the project translates into (.+)$/u, (m) => ["l10n.nameLocale", {list: listOf(m[1]!)}], anyHint("l10n.isSourceHint")),
  shape(/^(\S+) is the language the game is written in$/u, (m) => ["l10n.isSource", {locale: m[1]!}], anyHint("l10n.isSourceHint")),
  shape(/^(.+) is not a language tag$/u, (m) => ["l10n.badTag", {locale: m[1]!}], anyHint("l10n.badTagHint")));
// Their hints name the language again: worded from the message.
rule(["PXCLI1705"], (_record, message) => {
  const listed = /^The project does not list (\S+) in supportedLocales$/u.exec(message);
  if (listed) return {message: ["l10n.notListed", {locale: listed[1]!}], hint: ["l10n.notListedHint", {locale: listed[1]!}]};
  const m = /^The file is for (\S+), not (\S+)$/u.exec(message);
  return m ? {message: ["l10n.wrongFile", {file: m[1]!, locale: m[2]!}], hint: ["l10n.wrongFileHint", {file: m[1]!, locale: m[2]!}]} : null;
});
rule(["PXCLI1703"], shape(/^The project does not compile, so its lines cannot be listed$/u, () => ["l10n.notCompiling"], anyHint("l10n.notCompilingHint"), () => ["l10n.notCompilingHint"]));
rule(["PXCLI1704"], (record, message) => {
  const m = /^(.+?) cannot be read: /u.exec(message);
  if (!m) return null;
  const importing = typeof record.hint === "string" && record.hint.startsWith("Import");
  return {message: ["l10n.unreadable", {file: m[1]!}], hint: [importing ? "l10n.unreadableImportHint" : "l10n.unreadableHint"]};
});
rule(["PXCLI1706"], shape(/^(\d+) Story file\(s\) have lines without written IDs/u, (m) => ["l10n.noIds", {count: m[1]!}], anyHint("l10n.noIdsHint"), () => ["l10n.noIdsHint"]));
/** `id (file:line)` as the import writes the line a problem is about. */
const lineRef = String.raw`(\S+(?: \([^)]*\))?)`;
const lineRule = (code: string, pattern: string, word: (m: RegExpExecArray) => Part, hint: (m: RegExpExecArray) => Part) =>
  rule([code], (_record, message) => {
    const m = new RegExp(`^${lineRef}${pattern}$`, "u").exec(message);
    return m ? {message: word(m), hint: hint(m)} : null;
  });
lineRule("PXCLI1707", " is no line of the project any more", (m) => ["l10n.deleted", {line: m[1]!}], () => ["l10n.deletedHint"]);
lineRule("PXCLI1707", " is in the file twice", (m) => ["l10n.twice", {line: m[1]!}], () => ["l10n.twiceHint"]);
lineRule("PXCLI1708", " has a new ID, (\\S+): the line moved; its translation goes to the new ID", (m) => ["l10n.moved", {line: m[1]!, id: m[2]!}], () => ["l10n.movedHint"]);
lineRule("PXCLI1709", " was translated from an older version of the line; it is kept and marked stale", (m) => ["l10n.older", {line: m[1]!}], () => ["l10n.olderHint"]);
rule(["PXCLI1710"], shape(/^(\S+): (\d+) of (\d+) lines and UI strings have no translation; the game shows them in (\S+)$/u,
  (m) => ["l10n.untranslated", {locale: m[1]!, missing: m[2]!, total: m[3]!, source: m[4]!}], anyHint("l10n.untranslatedHint"), () => ["l10n.untranslatedHint"]));
rule(["PXL10N1101"], (record, message) => {
  const m = new RegExp(`^${lineRef}: (.+) (is not in the source line|appears more often than in the source line)$`, "u").exec(message);
  if (!m) return null;
  const hint = typeof record.hint === "string" ? record.hint : "";
  const list = /: (.+)$/u.exec(hint)?.[1];
  return {message: [m[3]!.startsWith("is not") ? "l10n.extraCode" : "l10n.extraCodeAgain", {line: m[1]!, code: m[2]!}],
    hint: list !== undefined && hint.startsWith("Use only") ? ["l10n.extraCodeHint", {list}] : ["l10n.extraCodeNoneHint"]};
});
lineRule("PXL10N1102", ": the translation lost (.+)", (m) => ["l10n.lostCode", {line: m[1]!, code: m[2]!}], (m) => ["l10n.lostCodeHint", {code: m[2]!}]);
lineRule("PXL10N1103", ": the translation leaves out (.+)", (m) => ["l10n.leftOut", {line: m[1]!, code: m[2]!}], (m) => ["l10n.leftOutHint", {code: m[2]!}]);
lineRule("PXL10N1104", ": (.+) closes nothing", (m) => ["l10n.closesNothing", {line: m[1]!, code: m[2]!}], () => ["l10n.orderHint"]);
lineRule("PXL10N1104", ": (.+) closes (.+) out of order", (m) => ["l10n.outOfOrder", {line: m[1]!, code: m[2]!, open: m[3]!}], () => ["l10n.orderHint"]);
lineRule("PXL10N1104", ": (.+) is outside its \\[if\\]", (m) => ["l10n.elseOutside", {line: m[1]!, code: m[2]!}], () => ["l10n.elseOutsideHint"]);
lineRule("PXL10N1104", ": (.+) is never closed", (m) => ["l10n.neverClosed", {line: m[1]!, code: m[2]!}], () => ["l10n.neverClosedHint"]);
lineRule("PXL10N1105", ": the translation shows (\\d+) characters; its screen fits (\\d+)", (m) => ["l10n.tooLong", {line: m[1]!, shown: m[2]!, max: m[3]!}], () => ["l10n.tooLongHint"]);
rule(["PXCLI1711"], shape(/^(.+) belongs to no line$/u, (m) => ["voice.orphan", {file: m[1]!}], anyHint("voice.orphanHint"), () => ["voice.orphanHint"]));
rule(["PXCLI1712"], shape(/^(\S+) has more than one recording: (.+)$/u, (m) => ["voice.duplicate", {id: m[1]!, files: listOf(m[2]!)}], anyHint("voice.duplicateHint"), () => ["voice.duplicateHint"]));
rule(["PXCLI1713"], (_record, message) => {
  const m = /^(.+?): (.+)$/u.exec(message);
  const worded = m ? voiceProblemWording(m[1]!, m[2]!) : undefined;
  return worded ? {message: worded.message, hint: worded.hint} : null;
});
rule(["PXPLAYER5034"], shape(/^(\d+) UI string\(s\) have no (\S+) text and show in (\S+)$/u,
  (m) => ["player.uiFallback", {count: m[1]!, locale: m[2]!, source: m[3]!}], [], () => ["player.uiFallbackHint"]));

/** A recording's problem (`voice check`'s `problems[].message`, PXCLI1713) as a wording and its fix. */
function voiceProblemWording(file: string, text: string): {message: Part; hint: Part} | undefined {
  let m: RegExpExecArray | null;
  if (text === "the recording is silent") return {message: ["voice.silent", {file}], hint: ["voice.trimHint"]};
  if ((m = /^the loudest moment is (-?[\d.]+) dBFS: nearly silent$/u.exec(text))) return {message: ["voice.quiet", {file, db: m[1]!}], hint: ["voice.trimHint"]};
  if ((m = /^(\d+) place\(s\) at full scale: the recording clips$/u.exec(text))) return {message: ["voice.clipping", {file, count: m[1]!}], hint: ["voice.clipHint"]};
  if ((m = /^(\d+) Hz is too low for voice/u.exec(text))) return {message: ["voice.lowRate", {file, rate: m[1]!}], hint: ["voice.rateHint"]};
  if ((m = /^(\d+) Hz, while most recordings are (\d+) Hz$/u.exec(text))) return {message: ["voice.otherRate", {file, rate: m[1]!, usual: m[2]!}], hint: ["voice.rateHint"]};
  if ((m = /^([\d.]+) s of silence before the line starts$/u.exec(text))) return {message: ["voice.leading", {file, seconds: m[1]!}], hint: ["voice.trimHint"]};
  if ((m = /^([\d.]+) s of silence after the line ends$/u.exec(text))) return {message: ["voice.trailing", {file, seconds: m[1]!}], hint: ["voice.trimHint"]};
  if (text.startsWith("not a WAV")) return {message: ["voice.unreadable", {file}], hint: ["voice.unreadableHint"]};
  return undefined;
}

/** A recording's problem from `voice check --json` in `locale`, or null for a shape the Studio does not know. */
export function wordVoiceProblem(problem: {file: string; message: string}, inLocale: Locale): {message: string; hint: string} | null {
  const worded = voiceProblemWording(problem.file, problem.message);
  if (!worded) return null;
  const fill = ([key, values]: Part) => translate(table, inLocale, key, values);
  return {message: fill(worded.message), hint: fill(worded.hint)};
}

// Depth, the camera and performances (engine 3072e160) -------------------------------------
// The engine's hints are Story syntax ([camera push-in amount=0.5]): the Studio
// says what to pick in the block editor instead. Moves, distances and
// performances go by the engine's own labels (推近, 遠景, 衝擊); a project
// performance by its name; a file by its base name.

/** A message shape whose hint, own or the catalogue's, is always the Studio's. */
const ownHint = (pattern: RegExp, word: (m: RegExpExecArray) => Part, hint: (m: RegExpExecArray, record: DiagnosticRecord) => Part): Rule =>
  (record, message) => {
    const m = pattern.exec(message);
    return m ? {message: word(m), hint: hint(m, record)} : null;
  };
const baseName = (file: string) => file.split(/[\\/]/u).pop() || file;
const cameraMove = (move: string) => dressingValue(move, "camera", "move");
/** The performances the project offers (stock and its own) with their labels, from the Performances list: a problem names them as the editor does. */
let performanceWords: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map();
export function setPerformanceWords(performances: readonly {name: string; labels: Readonly<Record<string, string>>}[]): void {
  performanceWords = new Map(performances.map((item) => [item.name.toLowerCase(), item.labels]));
}
const performanceLabel = (name: string) => {
  const labels = performanceWords.get(name.toLowerCase());
  return labels?.[locale()] ?? labels?.en ?? dressingValue(name, "perform", "name");
};
/** A performance's label in the editor's language, as the problem list names it. */
export const performanceLabelFor = (name: string): string => performanceLabel(name);
/** A performance in quotes: its label in the editor's language (a stock one's from the engine's names), and its file's base name when it comes from one. */
const performanceName = (name: string, file?: string) => translate(table, locale(), file ? "perform.namedInFile" : "perform.named",
  {name: performanceLabel(name), ...(file ? {file: baseName(file)} : {})});

rule(["PXSTORY1444"], ownHint(/^(.+) is not a camera move$/u, (m) => ["camera.notMove", {move: m[1]!}], () => ["camera.pickMoveHint"]));
// A named move or a preset written with a framed shot's values: PXSTORY1455 since rc.6, PXSTORY1220 before.
const cameraModes = () => ({move: translate(storyMessages, locale(), "cam.mode.move"), shot: translate(storyMessages, locale(), "cam.mode.shot")});
rule(["PXSTORY1455", "PXSTORY1220"],
  ownHint(/^camera (\S+) cannot be combined with x, y, zoom, rotate, focus, blur or sway$/u, (m) => ["camera.moveWithShot", {move: cameraMove(m[1]!)}],
    () => ["camera.moveOrShotHint", cameraModes()]),
  ownHint(/^camera \S+ is a preset, which cannot be combined with x, y, zoom, rotate, focus, blur or sway$/u, () => ["camera.presetWithValues"], () => ["camera.keepOneHint"]),
  ownHint(/^camera preset cannot be combined with x, y, or zoom$/u, () => ["camera.presetWithShot", {
    x: dressingParam("x", "camera"), y: dressingParam("y", "camera"), zoom: dressingParam("zoom", "camera")}], () => ["camera.keepOneHint"]));
rule(["PXSTORY1445"], ownHint(/^camera amount must be a number from 0 to 4/u, () => ["camera.amount"], () => ["camera.amountHint"]));
rule(["PXSTORY1446"],
  ownHint(/^\[(camera|depth)\] takes who it is about or image=, not both$/u,
    (m) => ["camera.notBoth", {command: commandLabel(m[1]!), first: dressingParam("target", m[1]!), second: dressingParam("image", m[1]!)}], () => ["camera.keepOneHint"]),
  ownHint(/^camera takes focus= or image=, not both$/u,
    () => ["camera.notBoth", {command: commandLabel("camera"), first: dressingParam("focus", "camera"), second: dressingParam("image", "camera")}], () => ["camera.keepOneHint"]),
  ownHint(/^camera (\S+) takes one who and one how long$/u, (m) => ["camera.oneWhoOneTime", {move: cameraMove(m[1]!)}], () => ["camera.oneWhoOneTimeHint"]),
  ownHint(/^rack-focus needs who to focus on$/u, () => ["camera.needsWho", {move: cameraMove("rack-focus")}], () => ["camera.pickWhoHint"]),
  ownHint(/^camera (target|amount)= goes with a named move$/u, (m) => ["camera.needsMove", {param: dressingParam(m[1]!, "camera")}],
    (m) => [m[1] === "target" ? "camera.needsMoveTargetHint" : "camera.pickMoveHint"]));
rule(["PXSTORY1447"],
  ownHint(/^camera rotate must be degrees from -360 to 360$/u, () => ["camera.rotate"], () => ["camera.rotateHint"]),
  ownHint(/^camera blur and sway must be numbers from 0 to 1$/u, () => ["camera.blurSway"], () => ["camera.blurSwayHint"]));
rule(["PXSTORY1448"], ownHint(/^depth needs who it places$/u, () => ["depth.needsWho", {command: commandLabel("depth")}], () => ["depth.pickWhoHint"]));
rule(["PXSTORY1449"],
  ownHint(/^depth needs how far$/u, () => ["depth.needsValue", {command: commandLabel("depth")}], () => ["depth.valueHint"]),
  ownHint(/^(.+) is not a depth$/u, (m) => ["depth.notValue", {value: m[1]!}], () => ["depth.valueHint"]));

// A .pxperform file (the problem's file is the performance file itself).
rule(["PXSTORY1450"],
  ownHint(/^This performance file is not valid JSON$/u, () => ["perform.file.json"], () => ["perform.file.jsonHint"]),
  ownHint(/^A performance file holds one object$/u, () => ["perform.file.object"], () => ["perform.file.exampleHint"]),
  ownHint(/^A performance file starts with its format$/u, () => ["perform.file.format"], () => ["perform.file.formatHint"]),
  ownHint(/^A performance has no "(.+)"$/u, (m) => ["perform.file.unknownField", {field: m[1]!}], (m) => ["perform.file.removeFieldHint", {field: m[1]!}]),
  ownHint(/^A performance's name is lower-case letters, digits and hyphens$/u, () => ["perform.file.name"], () => ["perform.file.nameHint"]),
  ownHint(/^(\S+): labels names it in four languages$/u, (m) => ["perform.file.labels", {performance: performanceName(m[1]!)}], () => ["perform.file.languagesHint"]),
  ownHint(/^(\S+): description is in the same four languages$/u, (m) => ["perform.file.description", {performance: performanceName(m[1]!)}], () => ["perform.file.languagesHint"]),
  ownHint(/^(\S+): each parameter has a name .*, a kind and labels$/u, (m) => ["perform.file.parameter", {performance: performanceName(m[1]!)}], () => ["perform.file.parameterHint"]),
  ownHint(/^(\S+): length is how long it lasts, up to 60s$/u, (m) => ["perform.file.length", {performance: performanceName(m[1]!)}], () => ["perform.file.lengthHint"]),
  ownHint(/^(\S+): steps lists 1 to (\d+) commands with their start times$/u, (m) => ["perform.file.steps", {performance: performanceName(m[1]!), max: m[2]!}], () => ["perform.file.stepHint"]),
  ownHint(/^(\S+): each step has a start time within the length and one command$/u, (m) => ["perform.file.step", {performance: performanceName(m[1]!)}], () => ["perform.file.stepHint"]),
  ownHint(/^(\S+) is also defined in (.+)$/u, (m) => ["perform.file.twice", {performance: performanceName(m[1]!), file: baseName(m[2]!)}], () => ["perform.file.renameHint"]));
// [perform …] in a Story.
rule(["PXSTORY1451"],
  ownHint(/^perform needs which performance$/u, () => ["perform.needsName"], () => ["perform.pickHint"]),
  ownHint(/^(.+) is not a performance$/u, (m) => ["perform.unknown", {name: m[1]!}], () => ["perform.pickHint"]),
  // rc.5: the engine names the nearest by its English label and puts its name in the hint ([perform door-slam]).
  ownHint(/^(.+) is not a performance; the nearest is “.+”$/u, (m) => ["perform.unknown", {name: m[1]!}], (_m, record) => {
    const nearest = typeof record.hint === "string" ? hintValue(record.hint) : undefined;
    return nearest === undefined ? ["perform.pickHint"] : ["perform.nearestHint", {name: performanceName(nearest)}];
  }));
rule(["PXSTORY1452"], ownHint(/^perform wait must be true or false$/u, () => ["perform.wait"], () => ["perform.waitHint"]));
// Several problems are joined with "; ": the first one's words.
rule(["PXSTORY1453"],
  ownHint(/^(\S+) has no (\S+)(?:;|$)/u, (m) => ["perform.noParam", {performance: performanceName(m[1]!), param: m[2]!}], () => ["perform.valuesHint"]),
  ownHint(/^(\S+) takes \d+ value\(s\); /u, (m) => ["perform.tooMany", {performance: performanceName(m[1]!)}], () => ["perform.valuesHint"]),
  ownHint(/^(\S+) needs [^;]*? \((\w+)=\)(?:;|$)/u, (m) => ["perform.needs", {performance: performanceName(m[1]!), param: dressingParam(m[2]!, "perform")}],
    () => ["perform.valuesHint"]));
/** The commands a step may be ([camera], [shake] …) as the editor names them: read from the engine's hint, else the engine's list (story-performances.ts). */
const stepCommands = (hint: unknown) => {
  const listed = typeof hint === "string" ? /^A step is one of (.+)$/u.exec(hint.trim())?.[1] : undefined;
  const names = listed ? [...listed.matchAll(/\[([^\]]+)\]/gu)].map((match) => match[1]!)
    : ["camera", "depth", "shake", "flash", "act", "move", "tone", "mask", "letterbox", "particles", "se"];
  return names.map(commandLabel).join(locale() === "en" ? ", " : "、");
};
const inPerformance = String.raw`^in performance (\S+)(?: \((.+?)\))?, step at ([\d.]+)ms`;
rule(["PXSTORY1454"],
  ownHint(new RegExp(`${inPerformance} is not one stage command$`, "u"), (m) => ["perform.stepNotCommand", {performance: performanceName(m[1]!, m[2]), at: m[3]!}],
    (_m, record) => ["perform.stepCommandsHint", {list: stepCommands(record.hint)}]),
  ownHint(new RegExp(`${inPerformance}: a step never waits; the performance keeps the time$`, "u"),
    (m) => ["perform.stepWaits", {performance: performanceName(m[1]!, m[2]), at: m[3]!}], () => ["perform.stepWaitsHint"]));
// prismatix.json storyPerformances: the list of performance files.
rule(["PXBUILD1122"],
  ownHint(/^storyPerformances must be a list of project files$/u, () => ["perform.list.notList"], () => ["perform.list.hint"]),
  ownHint(/^storyPerformances lists at most (\d+) files$/u, (m) => ["perform.list.tooMany", {max: m[1]!}], () => ["perform.list.tooManyHint"]),
  ownHint(/^storyPerformances lists \.pxperform files inside the project/u, () => ["perform.list.outside"], () => ["perform.list.hint"]),
  ownHint(/^storyPerformances lists a file twice$/u, () => ["perform.list.twice"], () => ["perform.list.hint"]));
// The listed file's path is in details: the message names its base name.
rule(["PXBUILD1123"], (record, message) => {
  if (message !== "storyPerformances file is missing") return null;
  const file = typeof record.details === "string" && record.details.trim() !== "" ? baseName(record.details.trim()) : undefined;
  return {message: file ? ["perform.list.missing", {file}] : ["perform.list.missingAny"], hint: ["perform.list.missingHint"]};
});
// The Player refusing a save whose camera, depths or stage hold numbers it cannot use (StageCamera.cpp, StageState.cpp).
rule(["PXSTAGE7510"], ownHint(/^Saved .+ contains? invalid numbers$/u, () => ["stage.badSave"], () => ["stage.badSaveHint"]));

// Shipping -----------------------------------------------------------------------------

fixed(["PXCLI1151"], "This artifact was built with --placeholder-images: missing pictures are stand-ins", "ship.placeholderArtifact",
  [[/^Add the missing pictures, then build the artifact again without --placeholder-images$/u, () => ["ship.placeholderArtifactHint"]]], "ship.placeholderArtifactHint");
fixed(["PXCLI1150"], "This artifact was built with --provisional-ids: some Story lines have temporary save IDs", "ship.provisionalArtifact",
  [[/^Run prismatix ids --sync --write, then build the artifact again without --provisional-ids$/u, () => ["ship.provisionalArtifactHint"]]], "ship.provisionalArtifactHint");
// Engine e3233a78: pack also refuses a development build's artifact (it carries both markers).
fixed(["PXCLI1150"], "This artifact is a development build or was built with --provisional-ids: Story lines may have temporary save IDs", "ship.devArtifactIds",
  [[/^Run prismatix ids --sync --write, then prismatix build --artifact-only \(without --provisional-ids\)$/u, () => ["ship.devArtifactIdsHint"]]], "ship.devArtifactIdsHint");
fixed(["PXCLI1151"], "This artifact is a development build or was built with --placeholder-images: missing pictures may be stand-ins", "ship.devArtifactImages",
  [[/^Add any missing pictures, then prismatix build --artifact-only \(without --placeholder-images\)$/u, () => ["ship.devArtifactImagesHint"]]], "ship.devArtifactImagesHint");
// The game's own licences (release, since e3233a78): a font or a native extension without one. The fix button adds it (lib/ship/licence-files.ts).
rule(["PXCLI1233"],
  shape(/^Warning: (.+?) ships without its licence: its name table says it is under the SIL Open Font License 1\.1\./u,
    (m) => ["ship.fontNoLicenceOfl", {font: m[1]!}], [], () => ["ship.fontLicenceHint"]),
  shape(/^Warning: (.+?) ships without its licence: its name table says "(.*?)"\./u,
    (m) => ["ship.fontNoLicenceNamed", {font: m[1]!, licence: m[2]!}], [], () => ["ship.fontLicenceHint"]),
  shape(/^Warning: (.+?) ships without a licence, and its name table names none\./u,
    (m) => ["ship.fontNoLicence", {font: m[1]!}], [], () => ["ship.fontAskLicenceHint"]));
rule(["PXCLI1234"], shape(/^Warning: the native extension (\S+) ships libraries without a licence: put its LICENSE next to (.+?); /u,
  (m) => ["ship.extensionNoLicence", {id: m[1]!}], [], () => ["ship.extensionLicenceHint"]));
rule(["PXPKG1332"],
  shape(/^The runtime has no notice-map\.json \(share\/PrismatiX\), so the game's libraries cannot be matched with their licences$/u, () => ["ship.runtimeNoNoticeMap"], [[/./u, () => ["ship.runtimeRebuildHint"]]], () => ["ship.runtimeRebuildHint"]),
  shape(/^The game's Notices\/ has no notice-map\.json, so nothing says which licences its libraries need$/u, () => ["ship.runtimeNoNoticeMap"], [[/./u, () => ["ship.runtimeRebuildHint"]]], () => ["ship.runtimeRebuildHint"]));
rule(["PXPKG1333"], shape(/notice-map\.json|Notices\/|LGPL/u, () => ["ship.noticesMismatch"], [[/./u, () => ["ship.runtimeRebuildHint"]]], () => ["ship.runtimeRebuildHint"]));
rule(["PXCLI1229"], shape(/^Warning: no screen opens the Licenses screen \(licenses\.open\)/u, () => ["ship.noLicensesRoute"], [], () => ["ship.noLicensesRouteHint"]));
// A Player and Packager from another build (the runtime manifest's contentFormat): the hint lists every place looked in.
rule(["PXCLI1204"], (record, message) => {
  if (!/could not be discovered$/u.test(message)) return null;
  const said = `${typeof record.hint === "string" ? record.hint : ""}\n${typeof record.details === "string" ? record.details : ""}`;
  if (!runtimeFromOtherBuild(said)) return null;
  return {message: ["ship.runtimeOtherBuild"], hint: ["ship.runtimeOtherBuildHint"], hideDetails: false};
});

// The web version (engine 9401a86d: publish web; publish itch is gone, authors upload the web version themselves). Its size and itch.io's limits come in
// the result and as progress records, with or without the "Warning: " those add.
const mb = (text: string) => text.replace(/ MiB$/u, " MB");
const always = (key: Key): readonly HintShape[] => [[/./u, () => [key]]];
rule(["PXCLI1824"],
  shape(/^(?:Warning: )?Fonts are (\S+ MiB), (\d+%) of the game/u, (m) => ["publish.fonts", {size: mb(m[1]!), share: m[2]!}], always("publish.fontsHint"), () => ["publish.fontsHint"]),
  shape(/^(?:Warning: )?Movies are (\S+ MiB) of the web build/u, (m) => ["publish.movies", {size: mb(m[1]!)}], always("publish.moviesHint"), () => ["publish.moviesHint"]));
rule(["PXCLI1825"],
  shape(/^(?:Warning: )?index\.html is not at the root of the web build$/u, () => ["publish.itchIndex"], always("publish.itchIndexHint"), () => ["publish.itchIndexHint"]),
  shape(/^(?:Warning: )?The web build has (\d+) files; itch\.io takes at most (\d+)/u, (m) => ["publish.itchFiles", {count: m[1]!, max: m[2]!}], always("publish.itchElsewhereHint"), () => ["publish.itchElsewhereHint"]),
  shape(/^(?:Warning: )?The web build is (\S+ MiB); itch\.io takes at most (\S+ MiB)/u, (m) => ["publish.itchBytes", {size: mb(m[1]!), max: mb(m[2]!)}], always("publish.itchBytesHint"), () => ["publish.itchBytesHint"]),
  shape(/^(?:Warning: )?(.+) is (\S+ MiB); itch\.io takes no single file over (\S+ MiB)$/u, (m) => ["publish.itchFile", {file: m[1]!, size: mb(m[2]!), max: mb(m[3]!)}], always("publish.itchFileHint"), () => ["publish.itchFileHint"]));
rule(["PXCLI1826"], shape(/^(?:Warning: )?The Web Player's notices have no copy of the engine's licence/u, () => ["publish.noEngineLicence"], always("publish.officialPlayerHint"), () => ["publish.officialPlayerHint"]));
rule(["PXCLI1827"], shape(/^The web version lacks licences or notices it must carry: (.+)$/u, (m) => ["publish.noticesMissing", {files: listOf(m[1]!)}], always("publish.noticesMissingHint"), () => ["publish.noticesMissingHint"]));
// Engine c3e3be03 says why: taken, reserved (Windows' excluded ranges), or another reason (kept in Details).
rule(["PXCLI1828"],
  shape(/^The web version could not be served on port (\d+)$/u, (m) => ["publish.port", {port: m[1]!}], always("publish.portHint"), () => ["publish.portHint"]),
  shape(/^The web version could not be served: port (\d+) is in use by another program/u, (m) => ["publish.portInUse", {port: m[1]!}], always("publish.portHint"), () => ["publish.portHint"]),
  // Engine 0d5b9c64 tells a port another program holds from one Windows reserves, with the range.
  shape(/^The web version could not be served: port (\d+) is reserved by Windows \(excluded range (\d+)-(\d+)/u,
    (m) => ["publish.portReservedRange", {port: m[1]!, start: m[2]!, end: m[3]!}], always("publish.portReservedHint"), () => ["publish.portReservedHint"]),
  shape(/^The web version could not be served: port (\d+) may not be used here/u, (m) => ["publish.portReserved", {port: m[1]!}], always("publish.portReservedHint"), () => ["publish.portReservedHint"]),
  shape(/^The web version could not be served: (?:port |127\.0\.0\.1:)(\d+)/u, (m) => ["publish.port", {port: m[1]!}], always("publish.portOtherHint"), () => ["publish.portOtherHint"]),
  shape(/^--port (\S+) is not a port$/u, (m) => ["publish.port", {port: m[1]!}], always("publish.portHint"), () => ["publish.portHint"]));
// The progress of a publish web (1820-1823) is drawn by Ship → 上線 in its own words.

rule(["PXCLI0002"], (record, message) => {
  if (message !== "Project tool preparation failed") return null;
  const hint = typeof record.hint === "string" ? record.hint.trim().replace(/^Error: /u, "") : "";
  const missing = /^The project's pinned CLI is missing\. Restore dependencies with (.+) in the project directory\.$/u.exec(hint);
  if (missing) return {message: ["cli.pinnedMissing"], hint: ["cli.restoreHint", {command: missing[1]!}]};
  const mismatch = /^Project requires CLI (\S+); installed version is (\S+)\. Restore the lock with (.+)\.$/u.exec(hint);
  if (mismatch) return {message: ["cli.pinnedMismatch", {pinned: mismatch[1]!, installed: mismatch[2]!}], hint: ["cli.restoreHint", {command: mismatch[3]!}]};
  return null;
});

// Screens (TSX) ------------------------------------------------------------------------

rule(["PXSTUDIOUI1003"], shape(/^The screen did not finish within (\d+) s and was stopped \(a loop that never ends\?\)$/u,
  (m) => ["screen.timeout", {seconds: m[1]!}], [], () => ["screen.timeoutHint"]));
rule(["PXSTUDIOUI1002"], shape(/^No PrismatiX CLI was found for this project$/u, () => ["cli.notFound"], [], () => ["cli.notFoundHint"]));
fixed(["PXSTUDIOUI1001"], "The UI document is not valid JSON", "screen.notJson");
fixed(["PXCLIJSX1002"], "JSX UI module could not be evaluated", "screen.evaluate");
// The engine's permission-limited evaluator (prismatix ui compile): a screen reaches only the SDK and the project's own modules.
fixed(["PXCLIJSX1004"], "A screen may import only @prisx/prismatix-authoring-sdk and the project's own modules", "screen.importNotAllowed");
fixed(["PXCLIJSX1002"], "JSX UI modules must provide a default Scene or Component export", "screen.noDefault");
fixed(["PXBUILD1108"], "The HUD has no control named Dialogue, so Story text is never shown; name the dialogue Label or RichTextLabel Dialogue",
  "screen.noDialogue", [], "screen.noDialogueHint");
rule(["PXBUILD1100"], (record, message) => {
  const match = /^The Player publishes no UI data at (\S+?)(?:; did you mean (\S+)\?)?$/u.exec(message);
  if (!match || hintOf(record, []) === unmatched) return null;
  return {message: ["screen.noData", {path: match[1]!}], ...(match[2] ? {hint: ["hint.didYouMean", {suggestion: match[2]}] as Part} : {})};
});
// A runtime member an extension uses that may still change, and an effect the project's graphics tier leaves out.
rule(["PXCLIEXT2005"], (_record, message) => {
  const match = /^(\S+) is experimental: it may change in any release line$/u.exec(message);
  return match ? {message: ["extension.experimental", {member: match[1]!}]} : null;
});
rule(["PXBUILD1020"], (_record, message) => (/^Custom effects require graphicsTier gpu-effects$/u.test(message) ? {message: ["effect.needsGpuTier", {}]} : null));
// A control whose action nothing has (engine 140898e5): validate names it and the nearest known action.
rule(["PXBUILD1079"], (_record, message) => {
  const match = /^(?:"(.+)"|A control) runs the action (\S+), which neither the Player nor an extension nor the project has(?:; did you mean (\S+)\?)?$/u.exec(message);
  if (!match) return null;
  return {message: match[1] ? ["screen.unknownAction", {control: match[1], action: match[2]!}] : ["screen.unknownActionAny", {action: match[2]!}],
    ...(match[3] ? {hint: ["hint.didYouMean", {suggestion: match[3]}] as Part} : {})};
});
// A uiSlots entry switching off an extension's place content (engine 140898e5).
// The engine's hint lists manifest ids and slot ids: left out (the Places section shows what each extension fills).
rule(["PXBUILD1147"], (_record, message) => {
  const notListed = /switches off a slot of "([^"]+)", which is not one of the project's extensions$/u.exec(message);
  if (notListed) return {message: ["place.offNotListed", {extension: notListed[1]!}]};
  const nothing = /switches off "[^"]+", but (\S+) puts nothing in that slot$/u.exec(message);
  return nothing ? {message: ["place.offNothing", {extension: nothing[1]!}]} : null;
});
// Screens extensions bring (engine 502af7c0): a Player's route, or two extensions with one route (PXBUILD1143 since engine eea3ac3d).
rule(["PXSDKSEM1142"], shape(/^An extension screen cannot take the Player's route "([^"]+)"$/u, (m) => ["screen.extensionRoute", {route: m[1]!}],
  [[/^Give it a route of its own \(for example "([^"]+)"\)$/u, (m) => ["screen.extensionRouteHint", {suggestion: m[1]!}]]]));
rule(["PXBUILD1143"], shape(/^Two extensions bring the screen "([^"]+)"/u, (m) => ["screen.twoExtensions", {route: m[1]!}],
  [[/^Name your own "([^"]+)" in uiEntryPoints, or remove one of the extensions$/u, (m) => ["screen.twoExtensionsHint", {route: m[1]!}]]],
  (m) => ["screen.twoExtensionsHint", {route: m[1]!}]));
// A from/to pair listed twice in routeOverrides (PXBUILD1058's own meaning again since engine eea3ac3d).
fixed(["PXBUILD1058"], "Duplicate Player route transition pair", "flow.routeOverridesTwice", [], "flow.routeOverridesOnceHint");
// A list item's binding of the wrong type: the Player leaves it out with a warning (engine 5dcb5b4a) instead of stopping.
rule(["PXUISTUDIO2146"], shape(/^UI item formatter input type does not match: \S+$/u, () => ["screen.itemCondition"], [], () => ["screen.itemConditionHint"]));
rule(["PXUISTUDIO2147"], shape(/^UI item binding (?:output )?type does not match target: (?:bindings\.)?(\S+)$/u, (m) => ["screen.itemBindingType", {property: m[1]!}], [],
  () => ["screen.itemBindingTypeHint"]));
// Any other control's condition or value of another type, or an unknown formatter: left out with a warning (engine 35030435).
rule(["PXUI2118"], shape(/^Formatter input type does not match binding path \((\S+)\); (.+)\.(\w+) is left unbound$/u,
  (m) => ["screen.bindingCondition", {path: m[1]!, control: m[2]!, property: m[3]!}], [], () => ["screen.bindingConditionHint"]));
rule(["PXUI2119"], shape(/^Binding output type does not match target .*\((\S+)\); (.+)\.(\w+) is left unbound$/u,
  (m) => ["screen.bindingType", {path: m[1]!, control: m[2]!, property: m[3]!}], [], () => ["screen.itemBindingTypeHint"]));
rule(["PXUI2117"], shape(/^Unknown formatter: (\S+) \((\S+)\); (.+)\.(\w+) is left unbound$/u,
  (m) => ["screen.unknownFormatter", {formatter: m[1]!, path: m[2]!, control: m[3]!, property: m[4]!}]));
rule(["PXSDKJSX1103"], shape(/^(\S+) ignores the (\S+) prop$/u, (m) => ["screen.ignoresProp", {type: m[1]!, prop: m[2]!}]));
rule(["PXBUILD1106"], shape(/^The Player finds (\S+) by name, but nodes\[\d+\] already uses it; only the first would work$/u, (m) => ["screen.duplicateName", {name: m[1]!}]));

// TypeScript's own messages, one line each; a chained message keeps TypeScript's text.
const ts = (code: string, pattern: RegExp, word: (match: RegExpExecArray) => Part, absent?: Key) =>
  rule([code], shape(pattern, word, [], absent ? () => [absent] : undefined));
ts("TS2304", /^Cannot find name '([^']+)'\.$/u, (m) => ["ts.cannotFindName", {name: m[1]!}], "ts.cannotFindNameHint");
rule(["TS2552"], (_record, message) => {
  const match = /^Cannot find name '([^']+)'\. Did you mean '([^']+)'\?$/u.exec(message);
  return match ? {message: ["ts.cannotFindName", {name: match[1]!}], hint: ["hint.didYouMean", {suggestion: match[2]!}]} : null;
});
ts("TS2339", /^Property '([^']+)' does not exist on type '([^'\n]+)'\.$/u, (m) => ["ts.noProperty", {name: m[1]!, type: m[2]!}]);
rule(["TS2551"], (_record, message) => {
  const match = /^Property '([^']+)' does not exist on type '([^'\n]+)'\. Did you mean '([^']+)'\?$/u.exec(message);
  return match ? {message: ["ts.noProperty", {name: match[1]!, type: match[2]!}], hint: ["hint.didYouMean", {suggestion: match[3]!}]} : null;
});
ts("TS2307", /^Cannot find module '([^']+)' or its corresponding type declarations\.$/u, (m) => ["ts.cannotFindModule", {name: m[1]!}]);
ts("TS1005", /^'([^']+)' expected\.$/u, (m) => ["ts.expected", {token: m[1]!}]);
ts("TS17008", /^JSX element '([^']+)' has no corresponding closing tag\.$/u, (m) => ["ts.noClosingTag", {tag: m[1]!}]);
ts("TS17002", /^Expected corresponding JSX closing tag for '([^']+)'\.$/u, (m) => ["ts.expectedClosingTag", {tag: m[1]!}]);
ts("TS1109", /^Expression expected\.$/u, () => ["ts.expressionExpected"]);
ts("TS1128", /^Declaration or statement expected\.$/u, () => ["ts.statementExpected"]);
ts("TS1003", /^Identifier expected\.$/u, () => ["ts.identifierExpected"]);
ts("TS1002", /^Unterminated string literal\.$/u, () => ["ts.unterminatedString"]);
ts("TS2322", /^Type '([^'\n]+)' is not assignable to type '([^'\n]+)'\.$/u, (m) => ["ts.notAssignable", {actual: m[1]!, expected: m[2]!}]);
ts("TS2741", /^Property '([^']+)' is missing in type '[^\n]+' but required in type '[^\n]+'\.$/u, (m) => ["ts.missingProperty", {name: m[1]!}]);
ts("TS2353", /^Object literal may only specify known properties, and '([^']+)' does not exist in type '([^'\n]+)'\.$/u, (m) => ["ts.unknownProperty", {name: m[1]!, type: m[2]!}]);

/** The codes whose catalogue hint the Studio words (tests). */
export const cataloguedCodes: readonly string[] = Object.keys(catalogueWording);

/** The codes the Studio words itself (tests, and the report of what is covered). */
export const wordedCodes: readonly string[] = [...rules.keys()];

/** The names the wordings put in, in `locale` (tests: they stay the same words wherever they come from). */
export function wordingNames<T>(inLocale: Locale, read: (names: {
  command(name: string): string; param(name: string): string; staged(value: string): string;
  dressingParam(name: string, command: string): string; dressingValue(value: string, command: string, param?: string): string;
}) => T): T {
  const previous = current;
  current = inLocale;
  try {
    return read({command: commandLabel, param: paramLabel, staged, dressingParam, dressingValue});
  } finally {
    current = previous;
  }
}

/**
 * The Studio's wording of a problem in `locale`, or null to show the engine's
 * own text (an unknown code, or a record of a shape the table does not know).
 */
export function wordDiagnostic(record: DiagnosticRecord, inLocale: Locale): Worded | null {
  const candidates = record.code ? rules.get(record.code) : undefined;
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (!candidates || message === "") return null;
  const previous = current;
  current = inLocale;
  try {
    for (const candidate of candidates) {
      const wording = candidate(record, message);
      if (!wording) continue;
      const fill = ([key, values]: Part) => translate(table, inLocale, key, values);
      return {
        message: fill(wording.message),
        ...(wording.hint ? {hint: fill(wording.hint)} : {}),
        ...(wording.hideDetails ? {details: null} : {}),
        ...(wording.engineHint ? {engineHint: true as const} : {}),
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    current = previous;
  }
}
