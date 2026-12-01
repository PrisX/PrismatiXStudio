import {create} from "zustand";
import {getPref, markOnboarding, onboardingDone, setPrefEntry} from "@/lib/prefs";
import {toast} from "sonner";
import {onCommandRun} from "@/lib/commands";
import {useHelp} from "@/lib/help";
import {t} from "@/lib/i18n";
import {tutorial} from "@/lib/i18n/messages/tutorial";
import {useNav} from "@/lib/nav";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import type {TutorialEvent} from "./checks.ts";
import {onTutorialEvent} from "./events.ts";
import {lessons} from "./lessons.ts";
import {ensurePractice, type Practice} from "./practice.ts";

// The Story tutorial's state: whether its panel is open, the lesson and step
// the author is on, what they finished, and the practice scene. Progress is
// kept per project (it lives with that project's practice scene), so closing
// the panel or the Studio picks up at the same step next time, and a panel
// left open comes back open.

export type TutorialView = "home" | "lesson" | "finished";

interface Progress {
  open: boolean;
  lesson: string | null;
  step: number;
  done: string[];
  practice: Practice | null;
}

interface TutorialState extends Progress {
  view: TutorialView;
  /** Editor events since the step began (see checks.ts). */
  events: TutorialEvent[];
  /** Changes whenever a step (re)starts, so the panel takes a new baseline. */
  stepNonce: number;
  /** Opens the panel: at the step the author left, or at the lesson list. */
  show(): void;
  hide(): void;
  home(): void;
  startLesson(id: string, step?: number): void;
  goTo(step: number): void;
  /** The current step is done (or skipped): the next one, or the end of the lesson. */
  advance(): void;
  setPractice(practice: Practice | null): void;
}

// Progress per project and the one-time offer live in the settings file with
// the other per-user preferences (lib/prefs.ts).

function readProgress(root: string | null): Progress {
  const empty: Progress = {open: false, lesson: null, step: 0, done: [], practice: null};
  if (!root) return empty;
  const value = getPref("tutorialProgress")?.[root] as Partial<Progress> | null | undefined;
  if (!value || typeof value !== "object") return empty;
  const lesson = lessons.some((item) => item.id === value.lesson) ? value.lesson! : null;
  return {
    open: value.open === true,
    lesson,
    step: Math.max(0, Math.min(Number(value.step) || 0, (lessons.find((item) => item.id === lesson)?.steps.length ?? 1) - 1)),
    done: Array.isArray(value.done) ? value.done.filter((id) => lessons.some((item) => item.id === id)) : [],
    practice: value.practice && typeof value.practice.path === "string" ? value.practice : null,
  };
}

/** Projects whose progress is kept at most; the oldest are dropped. */
const maxProgress = 30;

function writeProgress(root: string | null, progress: Progress) {
  if (!root) return;
  void setPrefEntry("tutorialProgress", root, progress, maxProgress);
}

/** The tutorial is offered once, until the author starts it or says no. */
export function tutorialOffered(): boolean {
  return onboardingDone("storyTutorial");
}

export function markTutorialOffered() {
  markOnboarding("storyTutorial");
}

export function lessonOf(id: string | null) {
  return lessons.find((item) => item.id === id) ?? null;
}

let nonce = 0;

/** The scene the author was in before a lesson opened the practice scene. */
let returnTo: string | null = null;

/** The scene the Story editor shows now (the last one it opened in this project). */
function currentStoryPath(): string | null {
  const root = useProject.getState().root;
  if (!root) return null;
  try {
    return localStorage.getItem(`prismatix.story.last:${root}`);
  } catch {
    return null;
  }
}

/** The practice scene, made if needed, opened in the editor, and the lesson started. */
export async function beginLesson(id: string, step = 0) {
  try {
    const before = currentStoryPath();
    const practice = await ensurePractice(useTutorial.getState().practice, t(tutorial, "practice.title"), t(tutorial, "practice.header"));
    // Closing the tutorial goes back to the scene the author was writing.
    if (before && before.toLowerCase() !== practice.path.toLowerCase()) returnTo = before;
    useTutorial.getState().setPractice(practice);
    useNav.getState().show({workspace: "story", path: practice.path});
    useTutorial.getState().startLesson(id, step);
  } catch (error) {
    toast.error(t(tutorial, "practice.failed", {message: error instanceof Error ? error.message : String(error)}));
  }
}

export const useTutorial = create<TutorialState>((set, get) => ({
  view: "home",
  events: [],
  stepNonce: 0,
  ...readProgress(null),
  show() {
    markTutorialOffered();
    useNav.getState().go("story");
    set((state) => ({open: true, view: state.lesson ? "lesson" : "home", events: [], stepNonce: (nonce += 1)}));
  },
  hide() {
    set({open: false});
    const practice = get().practice;
    const current = currentStoryPath();
    if (returnTo && practice && current?.toLowerCase() === practice.path.toLowerCase()) {
      useNav.getState().show({workspace: "story", path: returnTo});
    }
    returnTo = null;
  },
  home() {
    set({view: "home"});
  },
  startLesson(id, step = 0) {
    markTutorialOffered();
    set({open: true, view: "lesson", lesson: id, step, events: [], stepNonce: (nonce += 1)});
  },
  goTo(step) {
    const lesson = lessonOf(get().lesson);
    if (!lesson || step < 0 || step >= lesson.steps.length) return;
    set({step, events: [], stepNonce: (nonce += 1)});
  },
  advance() {
    const {lesson: id, step, done} = get();
    const lesson = lessonOf(id);
    if (!lesson) return;
    if (step + 1 < lesson.steps.length) {
      get().goTo(step + 1);
      return;
    }
    const finished = done.includes(lesson.id) ? done : [...done, lesson.id];
    const next = lessons[lessons.indexOf(lesson) + 1];
    if (next && !finished.includes(next.id)) set({done: finished, lesson: next.id, step: 0, view: "lesson", events: [], stepNonce: (nonce += 1)});
    else set({done: finished, lesson: null, step: 0, view: lessons.every((item) => finished.includes(item.id)) ? "finished" : "home"});
  },
  setPractice(practice) {
    set({practice});
  },
}));

// Progress follows the open project.
useProject.subscribe((state, previous) => {
  if (state.root === previous.root) return;
  const progress = readProgress(state.root);
  useTutorial.setState({...progress, view: progress.lesson ? "lesson" : "home", events: [], stepNonce: (nonce += 1)});
});

useTutorial.subscribe((state, previous) => {
  if (state.open === previous.open && state.lesson === previous.lesson && state.step === previous.step && state.done === previous.done &&
    state.practice === previous.practice) return;
  writeProgress(useProject.getState().root, {open: state.open, lesson: state.lesson, step: state.step, done: state.done, practice: state.practice});
});

// What the author does, for the step being checked.
function record(event: TutorialEvent) {
  const state = useTutorial.getState();
  if (!state.open || state.view !== "lesson") return;
  useTutorial.setState({events: [...state.events.slice(-40), event]});
}

onTutorialEvent(record);
onCommandRun((command) => record({type: "command", id: command.id}));
useNav.subscribe((state, previous) => {
  if (state.paletteOpen && !previous.paletteOpen) record({type: "palette"});
});
useHelp.subscribe((state, previous) => {
  if (state.cheatsheetOpen && !previous.cheatsheetOpen) record({type: "cheatsheet"});
});
usePlay.subscribe((state, previous) => {
  if (state.status === "starting" && previous.status !== "starting") record({type: "play", at: state.at});
});
