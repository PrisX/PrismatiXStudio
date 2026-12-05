import {Fragment, useEffect, useMemo, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {toast} from "sonner";
import {ArrowLeft, Check, ChevronRight, GraduationCap, LayoutList, Lightbulb, Loader2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {tutorial} from "@/lib/i18n/messages/tutorial";
import {runCommand, useCommands} from "@/lib/commands";
import {useHelp} from "@/lib/help";
import {useNav} from "@/lib/nav";
import {usePromptTurn} from "@/lib/onboarding";
import {storyAssetNames} from "@/lib/project/assets";
import {useFileDiagnostics} from "@/lib/project/diagnostics";
import {useProject} from "@/lib/project/store";
import {parseStoryText} from "@/lib/story/parse";
import type {TutorialWorld} from "@/lib/story/tutorial/checks";
import {tutorialEvent} from "@/lib/story/tutorial/events";
import {fill, lessons, placeholders, type Lesson, type Text, type TutorialStep} from "@/lib/story/tutorial/lessons";
import {removePractice, type Practice} from "@/lib/story/tutorial/practice";
import {beginLesson, lessonOf, markTutorialOffered, tutorialOffered, useTutorial} from "@/lib/story/tutorial/store";
import {IconButton, PanelHeader, ShortcutKeys} from "@/components/studio/primitives";
import {Spotlight, useTargetRect} from "@/components/shell/Tour";
import {doc, insertSnippet, newDraftAt, refocusEditor, useEditor, writeText} from "./controller";

// The Story tutorial, docked where the scene list is: one step at a time,
// each checked against what the author writes in the practice scene and the
// keys they press (src/lib/story/tutorial). The part of the window a step
// talks about is ringed (the tour's spotlight, without the dimming, so the
// editor stays in the author's hands).

// The editor's own state the checks read as events.
useEditor.subscribe((state, previous) => {
  if (state.jumpOpen && !previous.jumpOpen) tutorialEvent({type: "jumpDialog"});
  if (state.mode !== previous.mode) tutorialEvent({type: "mode", mode: state.mode});
});

const hintAfter = 25_000;
const passPause = 1_300;

function same(a: string | null | undefined, b: string | null | undefined) {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/** Opens a line to write at the end of the practice scene, above a closing [end]. */
function openLineAtEnd(practice: Practice): boolean {
  if (!doc || !same(doc.path, practice.path) || useEditor.getState().mode !== "blocks") return false;
  const blocks = doc.model.blocks;
  let last = blocks.length - 1;
  while (last >= 0 && blocks[last]!.kind === "blank") last -= 1;
  const end = blocks[last];
  newDraftAt(end?.kind === "command" && end.name === "end" ? last : blocks.length);
  return true;
}

/** Writes lines into the practice scene: where the author is writing, else at its end. */
function writeLines(practice: Practice, lines: string[], at: "cursor" | "end") {
  if (doc && same(doc.path, practice.path)) {
    if (at === "end") {
      writeText(`${doc.text.replace(/\n*$/u, "\n")}${lines.join("\n")}\n`);
      return;
    }
    if (!useEditor.getState().draft) openLineAtEnd(practice);
    insertSnippet(lines);
    return;
  }
  const store = useProject.getState();
  const text = store.documents[practice.path]?.text;
  if (text !== undefined) store.setText(practice.path, `${text.replace(/\n*$/u, "\n")}${lines.join("\n")}\n`);
}

/** What the checks see, as of now: the practice scene as the editor loaded it (nothing until it has). */
function useWorld(practice: Practice | null): TutorialWorld | null {
  const path = practice?.path ?? null;
  const text = useProject((state) => (path ? state.documents[path]?.text : undefined));
  const characters = useProject((state) => state.characters);
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const diagnostics = useFileDiagnostics(path);
  const mode = useEditor((state) => state.mode);
  const events = useTutorial((state) => state.events);

  const cast = useMemo(() => characters.map((character) => ({
    alias: character.alias,
    displayName: character.displayName,
    aliases: [character.alias, ...(character.doc?.aliases ?? [])],
    expressions: (character.doc?.expressions ?? []).flatMap((expression) => [expression.name, ...expression.aliases]),
  })), [characters]);
  // A bg root may hold other images too (the starter's holds the sprites): real backgrounds first.
  const backgrounds = useMemo(() => {
    if (!root) return [];
    const catalogued = new Set((manifest?.assets ?? []).filter((asset) => asset.kind === "background").map((asset) => asset.source.toLowerCase()));
    const rank = (rel: string) => (catalogued.has(rel.toLowerCase()) ? 0 : /(^|\/)(backgrounds?|bg)\//iu.test(rel) ? 1 : 2);
    return storyAssetNames(root, manifest, files, "bg").sort((a, b) => rank(a.rel) - rank(b.rel)).map((asset) => asset.name);
  }, [root, manifest, files]);
  const model = useMemo(() => (text === undefined ? null : parseStoryText(text)), [text]);
  const problems = useMemo(() => diagnostics
    .filter((item) => same(item.file, path) && (item.severity === "error" || item.severity === "warning"))
    .map((item) => ({severity: item.severity as "error" | "warning", code: item.code, line: item.line})), [diagnostics, path]);

  return useMemo(() => (practice && text !== undefined && model
    ? {text, model, characters: cast, backgrounds, problems, mode, sceneId: practice.sceneId, events}
    : null), [practice, text, model, cast, backgrounds, problems, mode, events]);
}

/** Lesson text: `code` in backticks is set as syntax. */
function Prose({text, className}: {text: string; className?: string}) {
  const parts = text.split("`");
  return (
    <p className={className}>
      {parts.map((part, index) => (index % 2 === 1
        ? <code key={index} className="rounded-[4px] bg-white/[0.07] px-1 py-px font-mono text-xs text-foreground">{part}</code>
        : <Fragment key={index}>{part}</Fragment>))}
    </p>
  );
}

export function TutorialPanel() {
  const t = useT(tutorial);
  const locale = useLocale((state) => state.locale);
  const say = (text: Text) => (locale === "en" ? text.en : text.zh);
  const view = useTutorial((state) => state.view);
  const lessonId = useTutorial((state) => state.lesson);
  const index = useTutorial((state) => state.step);
  const practice = useTutorial((state) => state.practice);
  const files = useProject((state) => state.files);
  const practiceExists = practice !== null && files.some((file) => same(file.path, practice.path));

  // A practice scene removed outside the tutorial is forgotten.
  useEffect(() => {
    if (practice && files.length > 0 && !practiceExists) useTutorial.getState().setPractice(null);
  }, [practice, practiceExists, files.length]);

  const lesson = lessonOf(lessonId);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title={t("title")} icon={GraduationCap}>
        {view === "lesson" && <IconButton icon={LayoutList} label={t("lessons")} onClick={() => useTutorial.getState().home()} />}
        <IconButton icon={X} label={t("close")} onClick={() => useTutorial.getState().hide()} />
      </PanelHeader>
      {view === "lesson" && lesson && practiceExists ? (
        <LessonView lesson={lesson} index={index} practice={practice!} say={say} />
      ) : view === "finished" ? (
        <Finished />
      ) : (
        <Home say={say} />
      )}
    </div>
  );
}

function LessonView({lesson, index, practice, say}: {lesson: Lesson; index: number; practice: Practice; say(text: Text): string}) {
  const t = useT(tutorial);
  const step = lesson.steps[index]!;
  const number = lessons.indexOf(lesson) + 1;
  const stepNonce = useTutorial((state) => state.stepNonce);
  const world = useWorld(practice);
  const editorPath = useEditor((state) => state.path);
  const onPractice = same(editorPath, practice.path);
  const bound = onPractice && doc !== null && same(doc.path, practice.path);
  const [baseline, setBaseline] = useState<TutorialWorld | null>(null);
  const [passed, setPassed] = useState(false);
  const [hint, setHint] = useState(false);
  const [answered, setAnswered] = useState(false);
  const started = useRef(-1);
  const values = useMemo(() => (world ? placeholders(world) : {}), [world]);
  const noCast = world !== null && world.characters.length === 0;
  const last = index === lesson.steps.length - 1;

  // A click in the panel hands the keyboard back to the editor, where the next step is done.
  const giveBack = () => {
    if (bound) requestAnimationFrame(refocusEditor);
  };
  const next = () => {
    if (last) toast(t("lesson.done", {number}));
    useTutorial.getState().advance();
  };
  const go = (action: () => void) => () => {
    action();
    giveBack();
  };

  // A new step: start clean; its baseline is taken once its setup is written.
  useEffect(() => {
    setPassed(false);
    setHint(false);
    setAnswered(false);
    setBaseline(null);
    const timer = setTimeout(() => setHint(true), hintAfter);
    return () => clearTimeout(timer);
  }, [stepNonce]);

  // Once the practice scene is in the editor: the step's own lines, a line to write in.
  useEffect(() => {
    if (!bound || !world || started.current === stepNonce) return;
    started.current = stepNonce;
    const {draft, editing} = useEditor.getState();
    if (step.setup) {
      if (!step.setup.every((line) => world.text.split(/\r?\n/u).some((text) => text.trim() === line))) {
        writeLines(practice, step.setup, "end");
        setBaseline(null);
      }
    } else if (step.answer && "lines" in step.answer && !draft && !editing) {
      // A step that is written: a line ready to type in (unless the author is already in one).
      openLineAtEnd(practice);
    }
  }, [bound, stepNonce, step, world, practice]);

  useEffect(() => {
    if (!baseline && world && (started.current === stepNonce || !bound)) setBaseline(world);
  }, [baseline, world, stepNonce, bound]);

  useEffect(() => {
    if (passed || !step.check || !world || !baseline) return;
    if (step.check(world, baseline)) setPassed(true);
  }, [passed, step, world, baseline]);

  useEffect(() => {
    if (!passed) return;
    const timer = setTimeout(next, passPause);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passed]);

  const showAnswer = () => {
    const answer = step.answer;
    if (!answer) return;
    if ("command" in answer) {
      const command = useCommands.getState().commands.get(answer.command);
      if (command && (!command.enabled || command.enabled())) requestAnimationFrame(() => runCommand(command));
      return;
    }
    writeLines(practice, answer.lines.map((line) => fill(line, values)), "cursor");
    setAnswered(true);
  };

  const body = noCast && step.bodyNoCast ? step.bodyNoCast : step.body;
  const problems = world?.problems.length ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 pt-3.5 pb-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">{t("home.lesson", {number})} · {say(lesson.title)}</span>
          <span className="ml-auto font-mono text-xs text-faint-foreground tabular-nums">{t("step.progress", {current: index + 1, total: lesson.steps.length})}</span>
        </div>
        <div className="mt-2 flex items-center gap-1" aria-hidden>
          {lesson.steps.map((item, at) => (
            <span key={item.id} className={cn("h-1 flex-1 rounded-full transition-colors duration-300", at < index || (at === index && passed) ? "bg-white/45" : at === index ? "bg-white/20" : "bg-white/[0.07]")} />
          ))}
        </div>

        {!onPractice && (
          <div className="mt-3 flex items-center gap-2 rounded-md border border-edge-strong bg-surface px-2.5 py-2 text-sm text-muted-foreground">
            <span className="min-w-0 flex-1">{t("practice.elsewhere")}</span>
            <button
              type="button"
              onClick={() => useNav.getState().show({workspace: "story", path: practice.path})}
              className="shrink-0 rounded-[5px] bg-white/[0.08] px-2 py-1 text-foreground transition-colors hover:bg-white/[0.12]"
            >
              {t("practice.back")}
            </button>
          </div>
        )}

        <h3 className="mt-4 text-base font-semibold tracking-[-0.01em] text-foreground">{say(step.title)}</h3>
        <Prose text={fill(say(body), values)} className="mt-1.5 text-sm leading-relaxed text-muted-foreground" />

        {step.example && (
          <div className="mt-3.5">
            <p className="mb-1 text-xs text-faint-foreground">{t("step.example")}</p>
            <pre className="well overflow-x-auto rounded-md px-2.5 py-2 font-mono text-xs leading-[1.7] text-foreground">{step.example.map((line) => fill(line, values)).join("\n")}</pre>
          </div>
        )}
        {step.keys && (
          <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="mr-0.5 text-xs text-faint-foreground">{t("step.keys")}</span>
            {step.keys.map((key) => <ShortcutKeys key={key} shortcut={key} />)}
          </div>
        )}

        {step.check && (
          <div className={cn("mt-4 flex items-center gap-2 text-xs", passed ? "text-success" : "text-faint-foreground")} role="status">
            {passed ? (
              <span className="flex size-4 items-center justify-center rounded-full bg-success/15"><Check className="size-3" strokeWidth={2.5} /></span>
            ) : (
              <span className="relative flex size-4 items-center justify-center">
                <span className="absolute size-2 animate-ping rounded-full bg-white/20" />
                <span className="size-1.5 rounded-full bg-white/45" />
              </span>
            )}
            {passed ? t("step.passed") : t("step.waiting")}
            {!passed && step.target?.includes("story-problems") && (
              <span className="ml-auto font-mono text-xs">{problems > 0 ? t("step.problems", {count: problems}) : t("step.noProblems")}</span>
            )}
          </div>
        )}

        {(hint || answered) && !passed && (step.hint || answered) && (
          <div className="mt-3 flex gap-2 rounded-md bg-white/[0.04] px-2.5 py-2 text-sm leading-relaxed text-muted-foreground">
            <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
            <div className="space-y-1">
              {step.hint && <Prose text={fill(say(step.hint), values)} />}
              {answered && <p className="text-foreground/80">{t("step.answered")}</p>}
            </div>
          </div>
        )}

        <ol className="mt-6 space-y-px border-t border-edge pt-3">
          {lesson.steps.map((item, at) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={go(() => useTutorial.getState().goTo(at))}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm transition-colors",
                  at === index ? "bg-white/[0.05] text-foreground" : "text-muted-foreground hover:bg-white/[0.03] hover:text-foreground",
                )}
              >
                <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full font-mono text-xs", at < index ? "bg-white/[0.08] text-foreground" : "border border-edge-strong text-faint-foreground")}>
                  {at < index ? <Check className="size-2.5" strokeWidth={2.5} /> : at + 1}
                </span>
                <span className="truncate">{say(item.title)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <footer className="hairline-t flex shrink-0 items-center gap-1.5 px-3 py-2.5">
        {index > 0 && (
          <IconButton icon={ArrowLeft} label={t("step.back")} onClick={go(() => useTutorial.getState().goTo(index - 1))} />
        )}
        {step.check && !passed && (
          <button type="button" onClick={go(next)} className="h-7 rounded-md px-2 text-xs text-faint-foreground transition-colors hover:text-foreground">
            {t("step.skip")}
          </button>
        )}
        <span className="flex-1" />
        {step.check && !passed && !hint && step.hint && (
          <button type="button" onClick={go(() => setHint(true))} className="h-7 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
            {t("step.hint")}
          </button>
        )}
        {step.check && !passed && step.answer && (hint || "command" in step.answer) && (
          <button
            type="button"
            onClick={"command" in step.answer ? showAnswer : go(showAnswer)}
            className="h-7 rounded-md border border-edge-strong px-2.5 text-sm text-foreground transition-colors hover:border-edge-hover"
          >
            {"command" in step.answer ? t("step.doIt") : t("step.answer")}
          </button>
        )}
        {(!step.check || passed) && (
          <button
            type="button"
            onClick={go(next)}
            className="flex h-7 items-center gap-1 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-[#cfcfcf]"
          >
            {t("step.continue")}
            <ChevronRight className="size-3.5" />
          </button>
        )}
      </footer>
      <StepSpotlight step={step} hidden={passed} />
    </div>
  );
}

/** Rings what the step is about; stands aside while a dialog covers the window. */
function StepSpotlight({step, hidden}: {step: TutorialStep; hidden: boolean}) {
  const palette = useNav((state) => state.paletteOpen);
  const jump = useEditor((state) => state.jumpOpen);
  const cheatsheet = useHelp((state) => state.cheatsheetOpen);
  const rect = useTargetRect(hidden || palette || jump || cheatsheet ? null : step.target ?? null);
  if (!rect) return null;
  return createPortal(<Spotlight rect={rect} pad={4} dim={false} />, document.body);
}

function Home({say}: {say(text: Text): string}) {
  const t = useT(tutorial);
  const done = useTutorial((state) => state.done);
  const lessonId = useTutorial((state) => state.lesson);
  const index = useTutorial((state) => state.step);
  const [busy, setBusy] = useState<string | null>(null);
  const current = lessonOf(lessonId);

  const begin = async (id: string, step = 0) => {
    setBusy(id);
    await beginLesson(id, step);
    setBusy(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 pt-3.5 pb-4">
      <p className="text-sm leading-relaxed text-muted-foreground">{t("home.intro")}</p>
      {current && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void begin(current.id, index)}
          className="mt-3.5 flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-left text-primary-foreground transition-colors hover:bg-[#cfcfcf] disabled:opacity-60"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{t("home.resume", {number: lessons.indexOf(current) + 1})}</span>
            <span className="block truncate text-sm opacity-70">{t("home.resumeStep", {step: index + 1, title: say(current.steps[index]?.title ?? current.title)})}</span>
          </span>
          {busy === current.id ? <Loader2 className="size-3.5 animate-spin" /> : <ChevronRight className="size-3.5" />}
        </button>
      )}
      <ol className="mt-3.5 space-y-1">
        {lessons.map((lesson, at) => {
          const finished = done.includes(lesson.id);
          return (
            <li key={lesson.id}>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void begin(lesson.id)}
                className="group flex w-full items-start gap-2.5 rounded-md border border-edge px-2.5 py-2 text-left transition-colors hover:border-edge-hover hover:bg-white/[0.03] disabled:opacity-60"
              >
                <span className={cn("mt-px flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-xs", finished ? "bg-success/15 text-success" : "border border-edge-strong text-muted-foreground")}>
                  {finished ? <Check className="size-3" strokeWidth={2.5} /> : at + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{say(lesson.title)}</span>
                    <span className="ml-auto shrink-0 font-mono text-xs text-faint-foreground">{finished ? t("home.done") : t("home.steps", {count: lesson.steps.length})}</span>
                  </span>
                  <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{say(lesson.summary)}</span>
                </span>
                {busy === lesson.id && <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-faint-foreground" />}
              </button>
            </li>
          );
        })}
      </ol>
      <PracticeCard />
    </div>
  );
}

function Finished() {
  const t = useT(tutorial);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 pt-5 pb-4">
      <span className="flex size-8 items-center justify-center rounded-full bg-success/15 text-success"><Check className="size-4" strokeWidth={2.5} /></span>
      <h3 className="mt-3 text-base font-semibold tracking-[-0.01em] text-foreground">{t("finished.title")}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t("finished.body")}</p>
      <PracticeCard />
      <button type="button" onClick={() => useTutorial.getState().home()} className="mt-4 self-start text-sm text-muted-foreground transition-colors hover:text-foreground">
        {t("finished.again")}
      </button>
    </div>
  );
}

/** The practice scene: which file it is, and keeping or deleting it. */
function PracticeCard() {
  const t = useT(tutorial);
  const practice = useTutorial((state) => state.practice);
  const rel = useProject((state) => state.rel);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!practice) return;
    setBusy(true);
    try {
      // Show another scene first, so the editor lets go of the file.
      if (same(useEditor.getState().path, practice.path)) {
        const {scenes, storyIndex} = useProject.getState();
        const others = scenes.filter((scene) => scene.id !== practice.sceneId);
        const entry = others.find((scene) => scene.id === storyIndex?.entryScene) ?? others[0];
        if (entry) useNav.getState().show({workspace: "story", path: entry.path});
      }
      await removePractice(practice);
      useTutorial.getState().setPractice(null);
      toast(t("practice.deleted"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <section className="mt-5 border-t border-edge pt-3">
      <p className="text-xs font-medium text-faint-foreground">{t("practice.label")}</p>
      {practice ? (
        <>
          <p className="mt-1 truncate font-mono text-xs text-muted-foreground" title={rel(practice.path)}>{rel(practice.path)}</p>
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                useTutorial.getState().setPractice(null);
                toast(t("practice.kept"));
              }}
              className="h-7 rounded-md border border-edge-strong px-2.5 text-sm text-foreground transition-colors hover:border-edge-hover disabled:opacity-50"
            >
              {t("practice.keep")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => (confirming ? void remove() : setConfirming(true))}
              onBlur={() => setConfirming(false)}
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors disabled:opacity-50",
                confirming ? "bg-danger/90 text-white hover:bg-danger" : "text-muted-foreground hover:bg-danger/15 hover:text-danger",
              )}
            >
              {busy && <Loader2 className="size-3 animate-spin" />}
              {confirming ? t("practice.confirm") : t("practice.delete")}
            </button>
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm leading-snug text-muted-foreground">{t("practice.none")}</p>
      )}
    </section>
  );
}

/** Offered once at the foot of the scene list, until the author starts it or says no. */
/** `chip`: one small row (a narrow window), so the outline above keeps its room. */
export function TutorialOffer({chip = false}: {chip?: boolean} = {}) {
  const t = useT(tutorial);
  const open = useTutorial((state) => state.open);
  const [hidden, setHidden] = useState(tutorialOffered);
  const [busy, setBusy] = useState(false);
  // Waits for earlier first-run prompts (lib/onboarding.ts). Starting the
  // tutorial (here, from Help or the palette) also answers it.
  const turn = usePromptTurn("storyTutorial", !hidden && !open && !tutorialOffered(), true);
  if (!turn) return null;
  if (chip) {
    return (
      <div className="m-2.5 mt-0 flex h-8 shrink-0 items-center gap-1 rounded-md border border-edge-strong bg-surface pr-1 pl-1">
        <button
          type="button"
          disabled={busy}
          title={t("offer.body")}
          onClick={() => {
            setBusy(true);
            void beginLesson(lessons[0]!.id).finally(() => setBusy(false));
          }}
          className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 text-left text-sm text-foreground transition-colors hover:bg-white/[0.06] disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : <GraduationCap className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
          <span className="truncate">{t("offer.title")}</span>
          <span className="ml-auto shrink-0 text-muted-foreground">{t("offer.start")}</span>
        </button>
        <button
          type="button"
          aria-label={t("offer.dismiss")}
          title={t("offer.dismiss")}
          onClick={() => {
            markTutorialOffered();
            setHidden(true);
          }}
          className="flex size-6 shrink-0 items-center justify-center rounded text-faint-foreground transition-colors hover:text-foreground"
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
    );
  }
  return (
    <div className="m-2.5 mt-0 shrink-0 rounded-md border border-edge-strong bg-surface p-3">
      <div className="flex items-start gap-2.5">
        <GraduationCap className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">{t("offer.title")}</p>
          <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{t("offer.body")}</p>
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={() => {
            markTutorialOffered();
            setHidden(true);
          }}
          className="h-7 rounded-md px-2 text-xs text-faint-foreground transition-colors hover:text-foreground"
        >
          {t("offer.dismiss")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void beginLesson(lessons[0]!.id).finally(() => setBusy(false));
          }}
          className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-[#cfcfcf] disabled:opacity-60"
        >
          {busy && <Loader2 className="size-3 animate-spin" />}
          {t("offer.start")}
        </button>
      </div>
    </div>
  );
}

