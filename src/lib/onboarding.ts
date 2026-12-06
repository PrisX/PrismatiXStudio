import {useEffect} from "react";
import {create} from "zustand";
import {useHelp} from "@/lib/help";
import {useTutorial} from "@/lib/story/tutorial/store";
import {useModalOpen, watchModals} from "@/lib/modal-watch";
import {useProject} from "@/lib/project/store";
import {useTrustUi} from "@/lib/project/trust";

// What asks for the author's attention when the Studio starts or a project
// opens takes turns in one queue, so two never show at once: the questions
// the author must answer (trust this project?, which engine?, recover
// unsaved work?, where is the engine?) first, then What's new, then the
// first-run prompts (the shortcuts notice, the tour offer, the Story
// tutorial offer, the writing keys hint). Each says while it wants to show;
// only the first of those in `promptOrder` shows. A prompt that is on screen
// keeps its turn until it is answered or dismissed (or its surface unmounts),
// except that a question preempts a toast or a coach mark (they hide and come
// back later), and no prompt shows while the tour or a tutorial lesson runs,
// another dialog is open, or a project is still opening or being trusted.

export type Prompt =
  /** Dialog: run this project's code? (components/shell/TrustPrompt.tsx). */
  | "trust"
  /** Dialog: use the project's own engine or the Studio's? (TrustPrompt.tsx). */
  | "engineChoice"
  /** Dialog: restore unsaved work found from last time (RecoveryDialog.tsx). */
  | "recovery"
  /** Dialog: no engine found for the project (EngineSetup.tsx EngineMissingDialog). */
  | "engineMissing"
  /** Dialog: the engine is not the one this Studio was built for (EngineSetup.tsx EngineMismatchDialog). */
  | "engineMismatch"
  /** Dialog: the project names another engine version than the Studio carries (EngineSetup.tsx ProjectEngineDialog). */
  | "projectEngine"
  /** Dialog: what this version brings, once after an update (components/shell/WhatsNew.tsx). */
  | "whatsNew"
  /** Toast: take the guided tour ("第一次使用 PrismatiX Studio？"). */
  | "tour"
  /** Card under the Story scene list: start the Story tutorial. */
  | "storyTutorial"
  /** Line above the Story editor: the two keys that write a scene. */
  | "writeHint";

/** The dialogs that must be answered: they show before any other prompt and are never hidden by one. */
export const questions: readonly Prompt[] = ["trust", "engineChoice", "recovery", "engineMissing", "engineMismatch", "projectEngine"];

export const promptOrder: readonly Prompt[] = [...questions, "whatsNew", "tour", "storyTutorial", "writeHint"];

/** Prompts that step aside for a question even while on screen (they show again later). */
const yielding: ReadonlySet<Prompt> = new Set(["tour", "storyTutorial", "writeHint"]);

export interface PromptQueue {
  /** Prompts that want to show, in the order they asked. */
  waiting: readonly Prompt[];
  /** The prompt on screen now, if any. */
  shown: Prompt | null;
}

export const usePrompts = create<PromptQueue>(() => ({waiting: [], shown: null}));

/**
 * The prompt whose turn it is: the one on screen (unless a question waits
 * and it is a toast or a coach mark), else the first waiting in order.
 */
export function promptTurn(waiting: readonly Prompt[], shown: Prompt | null = null): Prompt | null {
  const first = promptOrder.find((prompt) => waiting.includes(prompt)) ?? null;
  if (shown && waiting.includes(shown)) {
    if (yielding.has(shown) && first !== null && questions.includes(first)) return first;
    return shown;
  }
  return first;
}

export function wantPrompt(prompt: Prompt) {
  usePrompts.setState((state) => (state.waiting.includes(prompt) ? state : {waiting: [...state.waiting, prompt]}));
}

/** The prompt was answered, dismissed or can no longer show: the next one may. */
export function finishPrompt(prompt: Prompt) {
  usePrompts.setState((state) => (state.waiting.includes(prompt) || state.shown === prompt
    ? {waiting: state.waiting.filter((item) => item !== prompt), shown: state.shown === prompt ? null : state.shown}
    : state));
}

/** The prompt is on screen now: it keeps its turn (its own dialog does not hide it). */
export function promptShown(prompt: Prompt) {
  if (usePrompts.getState().shown !== prompt) usePrompts.setState({shown: prompt});
}

/** The prompt left the screen without being answered (it stepped aside for a question): it may show again later. */
export function promptHidden(prompt: Prompt) {
  if (usePrompts.getState().shown === prompt) usePrompts.setState({shown: null});
}

/** Whether a prompt may show: it wants to, it is its turn, and nothing else has the author's attention. */
export function mayShowPrompt(state: {wants: boolean; mine: boolean; touring: boolean; lesson: boolean; modal: boolean; settling: boolean; showing?: boolean}): boolean {
  if (!state.wants || !state.mine || state.touring || state.lesson) return false;
  return state.showing === true || (!state.modal && !state.settling);
}

/** Whether a question (a dialog the author must answer) may open: it wants to and it is its turn. */
export function mayShowQuestion(queue: PromptQueue, question: Prompt, wants: boolean): boolean {
  return wants && promptTurn(queue.waiting, queue.shown) === question;
}

/**
 * Whether `prompt` may show now. `wants`: it has not been seen or answered
 * yet; while true (and the caller is mounted) it holds its place in line.
 * `immediate`: it is on screen as soon as it may show (a card, a line); else
 * the caller calls promptShown when it is (a toast shown after a delay).
 */
export function usePromptTurn(prompt: Prompt, wants: boolean, immediate = false): boolean {
  useEffect(() => {
    if (!wants) return;
    wantPrompt(prompt);
    return () => finishPrompt(prompt);
  }, [prompt, wants]);
  const mine = usePrompts((state) => promptTurn(state.waiting, state.shown) === prompt);
  const showing = usePrompts((state) => state.shown === prompt);
  const touring = useHelp((state) => state.step !== null);
  const lesson = useTutorial((state) => state.open);
  // A question the author must answer first: a dialog on screen, the trust
  // question about to show (or being answered), or a project still opening.
  useEffect(() => watchModals(), []);
  const modal = useModalOpen((state) => state.open);
  const opening = useProject((state) => state.loading || state.codeTrust === "ask");
  const trusting = useTrustUi((state) => state.engineQuestion !== null || state.trusting);
  const may = mayShowPrompt({wants, mine, touring, lesson, modal, settling: opening || trusting, showing});
  useEffect(() => {
    if (immediate && may) promptShown(prompt);
  }, [immediate, may, prompt]);
  return may;
}

/**
 * Whether the question (a dialog) may open now: its turn in the same queue,
 * so it never opens over another question or over What's new, and a toast or
 * coach mark on screen steps aside for it. Marks itself shown while open.
 */
export function useQuestionTurn(question: Prompt, wants: boolean): boolean {
  useEffect(() => {
    if (!wants) return;
    wantPrompt(question);
    return () => finishPrompt(question);
  }, [question, wants]);
  const may = usePrompts((state) => mayShowQuestion(state, question, wants));
  useEffect(() => {
    if (may) promptShown(question);
  }, [may, question]);
  return may;
}
