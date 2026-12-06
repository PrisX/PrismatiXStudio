// First-run prompts wait for the author's attention (src/lib/onboarding.ts):
// never while the trust question, the recovery dialog or another modal is
// open, or while the project is still opening; a prompt already showing
// (What's new is itself a dialog) keeps its turn.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {mayShowPrompt} from "../../src/lib/onboarding.ts";

const quiet = {wants: true, mine: true, touring: false, lesson: false, modal: false, settling: false};

test("a prompt shows when it is its turn and nothing else asks for attention", () => {
  assert.equal(mayShowPrompt(quiet), true);
  assert.equal(mayShowPrompt({...quiet, mine: false}), false);
  assert.equal(mayShowPrompt({...quiet, touring: true}), false);
});

test("it waits for an open dialog (the trust question) and for a project still opening", () => {
  assert.equal(mayShowPrompt({...quiet, modal: true}), false);
  assert.equal(mayShowPrompt({...quiet, settling: true}), false);
});

test("a prompt already showing keeps its turn when its own dialog opens", () => {
  assert.equal(mayShowPrompt({...quiet, modal: true, showing: true}), true);
});

// One queue for everything that asks for attention on launch (the "第一次使用" tour offer once showed
// over the "use the project's own engine?" question): every dialog the app can open on launch and every
// first-run prompt want to show at once, and at each moment at most one of them is on screen.
test("all launch dialogs and prompts wanting at once: at most one is visible at a time, questions first", async () => {
  const {finishPrompt, mayShowQuestion, promptOrder, promptShown, promptTurn, questions, usePrompts, wantPrompt} = await import("../../src/lib/onboarding.ts");
  usePrompts.setState({waiting: [], shown: null});
  // Shuffled, as they would ask from different components.
  for (const prompt of ["tour", "writeHint", "engineChoice", "whatsNew", "storyTutorial", "recovery", "trust", "engineMissing", "engineMismatch", "projectEngine"] as const) wantPrompt(prompt);
  const order: string[] = [];
  for (let step = 0; step < 20 && usePrompts.getState().waiting.length > 0; step += 1) {
    const state = usePrompts.getState();
    const visible = promptOrder.filter((prompt) => questions.includes(prompt)
      ? mayShowQuestion(state, prompt, true)
      : mayShowPrompt({wants: true, mine: promptTurn(state.waiting, state.shown) === prompt, touring: false, lesson: false, modal: false, settling: false, showing: state.shown === prompt}));
    assert.equal(visible.length, 1, `exactly one on screen at step ${step}: ${visible.join(", ")}`);
    order.push(visible[0]!);
    promptShown(visible[0]!);
    finishPrompt(visible[0]!);
  }
  assert.deepEqual(order, [...promptOrder], "questions first, then What's new, then the first-run prompts");
});

test("a question that arrives while the tour offer is on screen takes the turn; the offer steps aside and comes back", async () => {
  const {finishPrompt, mayShowQuestion, promptHidden, promptShown, promptTurn, usePrompts, wantPrompt} = await import("../../src/lib/onboarding.ts");
  usePrompts.setState({waiting: [], shown: null});
  wantPrompt("tour");
  promptShown("tour");
  wantPrompt("engineChoice");
  const state = usePrompts.getState();
  assert.equal(promptTurn(state.waiting, state.shown), "engineChoice");
  assert.equal(mayShowQuestion(state, "engineChoice", true), true);
  promptHidden("tour");
  promptShown("engineChoice");
  finishPrompt("engineChoice");
  assert.equal(promptTurn(usePrompts.getState().waiting, usePrompts.getState().shown), "tour", "the offer comes back after the answer");
  // What's new (a dialog) on screen: a question waits for it instead of opening over it.
  usePrompts.setState({waiting: [], shown: null});
  wantPrompt("whatsNew");
  promptShown("whatsNew");
  wantPrompt("trust");
  assert.equal(mayShowQuestion(usePrompts.getState(), "trust", true), false);
  finishPrompt("whatsNew");
  assert.equal(mayShowQuestion(usePrompts.getState(), "trust", true), true);
});

test("every dialog the app can open on launch and every first-run prompt goes through the queue", async () => {
  const {readFileSync} = await import("node:fs");
  const {promptOrder} = await import("../../src/lib/onboarding.ts");
  const source = (file: string) => readFileSync(new URL(`../../src/${file}`, import.meta.url), "utf8");
  const surfaces: [string, RegExp][] = [
    ["components/shell/TrustPrompt.tsx", /useQuestionTurn\("trust"/u],
    ["components/shell/TrustPrompt.tsx", /useQuestionTurn\("engineChoice"/u],
    ["components/shell/RecoveryDialog.tsx", /useQuestionTurn\("recovery"/u],
    ["components/shell/EngineSetup.tsx", /useQuestionTurn\("engineMissing"/u],
    ["components/shell/EngineSetup.tsx", /useQuestionTurn\("engineMismatch"/u],
    ["components/shell/EngineSetup.tsx", /useQuestionTurn\("projectEngine"/u],
    ["components/shell/WhatsNew.tsx", /usePromptTurn\("whatsNew"/u],
    ["App.tsx", /usePromptTurn\("tour"/u],
    ["workspaces/story/TutorialPanel.tsx", /usePromptTurn\("storyTutorial"/u],
    ["workspaces/story/WriteHint.tsx", /usePromptTurn\("writeHint"/u],
  ];
  for (const [file, pattern] of surfaces) assert.match(source(file), pattern, `${file} asks the queue`);
  assert.deepEqual([...promptOrder].sort(), [...new Set(surfaces.map(([, pattern]) => /"([^"]+)"/u.exec(pattern.source)![1]!))].sort());
  // The dialogs open only on their turn.
  assert.match(source("components/shell/TrustPrompt.tsx"), /<AlertDialog open=\{asking\}/u);
  assert.match(source("components/shell/TrustPrompt.tsx"), /<AlertDialog open=\{engineOpen\}/u);
  assert.match(source("components/shell/RecoveryDialog.tsx"), /<Dialog open=\{open\}/u);
  assert.match(source("components/shell/EngineSetup.tsx"), /const open = useQuestionTurn\("engineMissing", wants\) && wants;/u);
});
