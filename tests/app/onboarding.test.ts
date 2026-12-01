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
