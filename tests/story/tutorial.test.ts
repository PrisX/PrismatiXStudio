// The Story tutorial's step checks (src/lib/story/tutorial/checks.ts) and the
// lessons that use them: each accepts the ways an author may reasonably write
// the line (spacing, other characters or assets, long forms) and turns down
// wrong syntax. Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {checks, fixedUndeclared, worldOf, type Check, type TutorialEvent, type TutorialWorld} from "../../src/lib/story/tutorial/checks.ts";
import {fill, lessons, placeholders} from "../../src/lib/story/tutorial/lessons.ts";

const cast = [
  {alias: "shirone", displayName: "白音", aliases: ["shirone"], expressions: ["normal", "default"]},
  {alias: "koharu", displayName: "小春", aliases: ["koharu"], expressions: ["normal", "default", "smile"]},
];
const project = {characters: cast, backgrounds: ["street", "Backgrounds/park"]};
const header = "; 練習場景\n\n";

const world = (text: string, extra: Partial<TutorialWorld> = {}) => worldOf(text, {...project, ...extra});

/** Passes when `added` is written after `start`. */
function passes(check: Check, added: string, start = header, extra: Partial<TutorialWorld> = {}): boolean {
  return check(world(`${start}${added}\n`, extra), world(start, extra));
}

function accepts(check: Check, lines: string[], start?: string) {
  for (const line of lines) assert.ok(passes(check, line, start), `accepts ${JSON.stringify(line)}`);
}

function rejects(check: Check, lines: string[], start?: string) {
  for (const line of lines) assert.ok(!passes(check, line, start), `rejects ${JSON.stringify(line)}`);
}

test("narration: any plain line, not a command, label or speaker", () => {
  accepts(checks.narration, ["午後的大街，蟬聲不斷。", "  The street was quiet.  ", "[b]重要[/b]的事"]);
  rejects(checks.narration, ["", "   ", "[bg street]", "*label", "; 註解", "@白音 你好"]);
});

test("a line counts once: what was there when the step began does not pass it", () => {
  const start = `${header}午後的大街。\n`;
  assert.ok(!checks.narration(world(start), world(start)));
  assert.ok(checks.narration(world(`${start}午後的大街。\n`), world(start)), "the same line written again is new");
  assert.ok(checks.narration(world(`${header}黃昏的大街。\n`), world(start)), "rewriting it into another line counts");
});

test("dialogue: a cast member by alias or display name, one line or a block", () => {
  accepts(checks.dialogue, ["@白音 你來了。", "@shirone 你來了。", "@小春「對不起！」", "@koharu[smile left] 嗯！", "@白音\n你來了。", "@  白音   你來了。"]);
  rejects(checks.dialogue, ["@白音", "@白音 ", "@路人 你好", "白音 你好", "@ 你好", "@白音[smile 你好"]);
});

test("dialogue: with no cast yet, any speaker name works", () => {
  const empty = {characters: []};
  assert.ok(passes(checks.dialogue, "@路人 你好", header, empty));
  assert.ok(!passes(checks.dialogue, "@路人", header, empty));
});

test("label: a name without spaces, not the editor's placeholder", () => {
  accepts(checks.label, ["*morning", "* morning", "*start_2", "*早晨"]);
  rejects(checks.label, ["*", "*new_label", "*my label", "morning", "[label morning]"]);
});

test("[end]: closed and without arguments", () => {
  accepts(checks.end, ["[end]", "  [end]  "]);
  rejects(checks.end, ["[end", "end", "[end now]", "[ending]", "; [end]"]);
});

test("[bg]: one of the project's backgrounds, short or long form", () => {
  accepts(checks.background, ["[bg street]", "[bg   street   duration=1s]", "[bg asset=street]", "[bg park]", "[bg Assets/Backgrounds/street.jpg]", "[bg Street]"]);
  rejects(checks.background, ["[bg]", "[bg ]", "[bg mountain]", "[bgstreet]", "bg street", "[bg street"]);
});

test("[show]: a cast member at a position, with an expression it has", () => {
  accepts(checks.show, [
    "[show shirone normal left]", "[show 白音 left normal]", "[show koharu right]", "[show koharu smile center]",
    "[show  shirone  normal  right ]",
  ]);
  // By place only: the engine reads no character=, expression= or position= on [show].
  rejects(checks.show, ["[show character=koharu position=left]", "[show koharu position=left]", "[show shirone normal]", "[show shirone normal middle]", "[show shirone normal centre]", "[show nobody left]", "[show shirone angry left]", "[show]", "show shirone left"]);
});

test("[move]: a cast member and where it goes", () => {
  accepts(checks.move, ["[move shirone right]", "[move 小春 center duration=600ms]", "[move koharu far-left]", "[move koharu x=120]", "[move koharu scale=1.2 duration=1s]"]);
  rejects(checks.move, ["[move shirone]", "[move shirone position=right]", "[move shirone top]", "[move shirone centre]", "[move nobody left]", "[move shirone x=far]", "[move shirone right"]);
});

test("[hide]: a cast member or all", () => {
  accepts(checks.hide, ["[hide shirone]", "[hide 小春]", "[hide all]"]);
  // By place only (engine 21853683): the engine reads no character= on [hide].
  rejects(checks.hide, ["[hide]", "[hide nobody]", "hide all", "[hide all", "[hide character=koharu]"]);
});

const choice = ["[choice]", "- 去公園 -> park", "- 回家 -> home", "[endchoice]"].join("\n");

test("[choice]: two or more `- text -> label` options, closed", () => {
  accepts(checks.choice, [choice, "[choice]\n-  去公園  ->  park\n; 第二個\n- 回家->home\n[endchoice]", "[choice]\n- 留下 -> stay\n- 離開 -> leave if trust > 1\n- 回去 -> scene=next\n[endchoice]"]);
  rejects(checks.choice, [
    "[choice]\n- 去公園 -> park\n[endchoice]",
    "[choice]\n- 去公園 -> park\n- 回家 -> home",
    "[choice]\n- 去公園\n- 回家 -> home\n[endchoice]",
    "[choice]\n- 去公園 -> park\n- 回家 ->\n[endchoice]",
    "[choice]\n- 去公園 -> park\n回家 -> home\n[endchoice]",
  ]);
});

test("choice targets: every label the options name, one of them new", () => {
  const start = `${header}${choice}\n`;
  accepts(checks.choiceLabels, ["*park\n公園裡很安靜。\n*home\n還是回家吧。", "*home\n*park"], start);
  rejects(checks.choiceLabels, ["*park\n公園裡很安靜。", "*Park\n*Home", "*parks\n*homes"], start);
});

test("[jump]: to a label of this scene", () => {
  const start = `${header}*morning\n早安。\n`;
  accepts(checks.jump, ["[jump morning]", "[jump  morning ]", "[jump target=morning]"], start);
  rejects(checks.jump, ["[jump]", "[jump evening]", "[jump scene=next]", "jump morning", "[jump morning"], start);
});

test("[var]: name=value", () => {
  accepts(checks.declare, ["[var trust=0]", "[var met=false scope=profile]", "[var nickname=\"湊\"]", "[var  ratio=0.5 type=number ]"]);
  rejects(checks.declare, ["[var]", "[var trust]", "[var trust =0]", "[var trust=]", "[var 1st=0]", "var trust=0", "[var trust=0"]);
});

test("[set]: a declared variable", () => {
  const start = `${header}[var trust=0]\n`;
  accepts(checks.assign, ["[set trust=1]", "[set trust=trust+1]", "[set  trust=2 ]"], start);
  rejects(checks.assign, ["[set mood=1]", "[set trust]", "[set trust =1]", "[set trust=]", "set trust=1"], start);
});

test("[if]…[else]…[endif]: on a declared variable, with lines in both branches", () => {
  const start = `${header}[var trust=0]\n`;
  accepts(checks.branch, [
    "[if trust >= 1]\n@白音 謝謝你。\n[else]\n@白音 是嗎。\n[endif]",
    "[if trust>0 && trust<5]\n好。\n[else]\n不好。\n[endif]",
    "[if trust >= 1]\n[if trust >= 2]\n很好。\n[endif]\n[else]\n不好。\n[endif]",
  ], start);
  rejects(checks.branch, [
    "[if trust >= 1]\n好。\n[endif]",
    "[if trust >= 1]\n[else]\n不好。\n[endif]",
    "[if trust >= 1]\n好。\n[else]\n[endif]",
    "[if trust >= 1]\n好。\n[else]\n不好。",
    "[if mood >= 1]\n好。\n[else]\n不好。\n[endif]",
    "[if]\n好。\n[else]\n不好。\n[endif]",
  ], start);
});

test("the planted problem is fixed by declaring the variable, or by removing the line", () => {
  const fixed = fixedUndeclared("mood");
  const start = `${header}[end]\n[set mood=1]\n`;
  assert.ok(!fixed(world(start), world(start)));
  assert.ok(fixed(world(`${header}[var mood=0]\n[end]\n[set mood=1]\n`), world(start)));
  assert.ok(fixed(world(`${header}[end]\n`), world(start)));
  assert.ok(!fixed(world(`${header}[var moods=0]\n[end]\n[set mood=1]\n`), world(start)));
  assert.ok(!fixed(world(`${header}[end]\n`), world(header)), "nothing to fix when the line was never there");
});

test("shortcut steps pass on what the author did", () => {
  const did = (...events: TutorialEvent[]) => world(header, {events});
  assert.ok(checks.saved(did({type: "command", id: "project.save"}), world(header)));
  assert.ok(!checks.saved(did({type: "command", id: "project.validate"}), world(header)));
  assert.ok(checks.palette(did({type: "palette"}), world(header)));
  assert.ok(checks.comment(did({type: "command", id: "story.comment"}), world(header)));
  assert.ok(checks.insertMenu(did({type: "command", id: "story.insert"}), world(header)));
  assert.ok(!checks.insertMenu(did({type: "suggestion", what: "insert"}), world(header)), "typing / is not the shortcut");
  const labelled = `${header}*morning\n`;
  assert.ok(checks.browse(world(`${labelled}[jump morning]\n`, {events: [{type: "browse"}]}), world(labelled)));
  assert.ok(!checks.browse(world(`${labelled}[jump]\n`, {events: [{type: "browse"}]}), world(labelled)), "the jump still needs its label");
  assert.ok(!checks.browse(world(`${labelled}[jump morning]\n`), world(labelled)), "typed without the list");
  assert.ok(checks.jumpDialog(did({type: "jumpDialog"}), world(header)));
  assert.ok(checks.cheatsheet(did({type: "cheatsheet"}), world(header)));
  assert.ok(checks.playHere(did({type: "play", at: "practice:4"}), world(header)));
  assert.ok(!checks.playHere(did({type: "play", at: null}), world(header)), "F5 plays from the title");
  assert.ok(!checks.playHere(did({type: "play", at: "main:4"}), world(header)), "another scene");
  assert.ok(checks.sourceMode(world(header, {mode: "source"}), world(header)));
  assert.ok(checks.blocksMode(world(header), world(header, {mode: "source"})));
});

test("every lesson's answer passes its own step, in order, from an empty practice scene", () => {
  let text = header;
  for (const lesson of lessons) {
    for (const step of lesson.steps) {
      if (step.setup) text = `${text}${step.setup.join("\n")}\n`;
      const before = world(text);
      const answer = step.answer;
      if (!step.check || !answer || "command" in answer) continue;
      const values = placeholders(before);
      text = `${text}${answer.lines.map((line) => fill(line, values)).join("\n")}\n`;
      assert.ok(step.check(world(text), before), `${lesson.id}/${step.id} passes with its answer`);
    }
  }
});

test("lessons: unique ids, both languages, and a way through every step", () => {
  const ids = new Set<string>();
  for (const lesson of lessons) {
    assert.ok(!ids.has(lesson.id), lesson.id);
    ids.add(lesson.id);
    assert.ok(lesson.title.zh && lesson.title.en && lesson.summary.zh && lesson.summary.en, lesson.id);
    const steps = new Set<string>();
    for (const step of lesson.steps) {
      assert.ok(!steps.has(step.id), `${lesson.id}/${step.id}`);
      steps.add(step.id);
      for (const text of [step.title, step.body, step.hint, step.bodyNoCast]) if (text) assert.ok(text.zh.trim() && text.en.trim(), `${lesson.id}/${step.id}`);
      // A step that waits for the author either checks something or is read and continued.
      if (step.answer && "lines" in step.answer) assert.ok(step.check, `${lesson.id}/${step.id} has an answer to check`);
    }
  }
  assert.deepEqual([...ids], ["first", "stage", "choices", "variables", "tools"]);
});

test("placeholders follow the project, with the starter's names as a fallback", () => {
  assert.deepEqual(placeholders(world(header)), {speaker: "白音", alias: "shirone", expression: "normal", bg: "street", label: "morning", var: "trust"});
  const other = worldOf(`${header}*dawn\n[var hope=1]\n`, {characters: [{alias: "aoi", displayName: "葵", aliases: ["aoi"], expressions: ["smile"]}], backgrounds: ["sea"]});
  assert.deepEqual(placeholders(other), {speaker: "葵", alias: "aoi", expression: "smile", bg: "sea", label: "dawn", var: "hope"});
  assert.equal(fill("[show {alias} {expression} left] {unknown}", placeholders(other)), "[show aoi smile left] {unknown}");
});
