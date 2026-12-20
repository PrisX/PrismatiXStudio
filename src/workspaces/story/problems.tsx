import {createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {toast} from "sonner";
import {Wrench} from "lucide-react";
import {cn} from "@/lib/utils";
import {t as translate, useT, type Translate} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {paramLabel, story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {commandSpec} from "@/lib/story/catalog";
import {changedParam} from "@/lib/story/edit";
import {parseStoryText} from "@/lib/story/parse";
import {transitionLabel} from "./staging-ui";
import {useProject, type Diagnostic} from "@/lib/project/store";
import {decodeValue} from "@/lib/story/args";
import {blockAtLine} from "@/lib/story/editor-ops";
import type {CommandBlock, StoryBlock} from "@/lib/story/model";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {applyReplacement, DiagnosticDetails, diagnosticHeadline, diagnosticHint, diagnosticTitle, idsFixTarget, isIdLineProblem, moveIdLines, syncIdsFor} from "@/components/studio/diagnostic-text";
import {performanceLabelFor} from "@/lib/project/diagnostic-wording";
import {hintLine, missingAssetCategory, missingMacroValue, stagingFix, suggestedReplacement} from "@/lib/project/diagnostic-fixes";
import {commitLines, declareVariable, doc, removeBlock, startEdit, useEditor} from "./controller";
import {fieldReference} from "@/lib/story/macro-rows";
import {FieldReference, useMacroFields} from "./macro-fields";

/** The Story editor's words outside a component (a fix's label). */
const storyT: Translate<StoryKey> = (key, values) => translate(story, key, values);

// Problems drawn where they are, like a code editor's squiggles: a problem
// whose span is one word or value (a variable, an asset, a label) underlines
// that word in the row; one that covers the whole line runs a wavy line under
// the row. Each carries its message on hover, and the obvious ones a quick
// fix (Ctrl+.): declare a missing variable, remove an empty command. The
// block being written keeps its problems to itself until the author leaves it
// (useQuietBlocks); the toolbar's list and the navigator still count them.

/** A problem of one row: `text` is the exact source it points at, null for the whole line. */
export interface ProblemMark {
  diagnostic: Diagnostic;
  text: string | null;
}

export function problemMarks(problems: readonly Diagnostic[], block: StoryBlock, line: number): ProblemMark[] {
  return problems.map((diagnostic) => {
    const span = diagnostic.span;
    if (!span || span.start.line !== span.end.line || span.end.column <= span.start.column) return {diagnostic, text: null};
    const source = block.lines[span.start.line - line];
    if (source === undefined) return {diagnostic, text: null};
    const text = source.slice(span.start.column - 1, span.end.column - 1).trim();
    return {diagnostic, text: text === "" || text === source.trim() ? null : text};
  });
}

// How long a block stays quiet after the author leaves it: long enough for the
// live check of the finished text to land (live-check.ts waits 350 ms, then
// compiles), and for a hop between two fields of one command not to flash.
const quietGrace = 900;

/**
 * The blocks whose problems are not drawn: the one being edited (its line,
 * a parameter field or suggestion list, a choice option, the speaker block a
 * line is being written into, its speaker picker), and for a moment the one
 * just left.
 */
export function useQuietBlocks(): readonly number[] {
  const active = useEditor((state) => state.editing?.index
    ?? state.draft?.within?.index
    ?? (state.picker?.purpose === "block" ? state.picker.index ?? state.focus : null));
  const [lingering, setLingering] = useState<number | null>(null);
  const previous = useRef<number | null>(null);
  useEffect(() => {
    const left = previous.current;
    previous.current = active;
    if (left === null || left === active) {
      setLingering(null);
      return;
    }
    setLingering(left);
    const timer = setTimeout(() => setLingering(null), quietGrace);
    return () => clearTimeout(timer);
  }, [active]);
  return [active, lingering].filter((index): index is number => index !== null);
}

export const ProblemContext = createContext<ProblemMark[]>([]);
export const ProblemProvider = ProblemContext.Provider;

function unquoted(text: string): string {
  return text.length >= 2 && text.startsWith("\"") && text.endsWith("\"") ? decodeValue(text) : text;
}

/** The row's problem that points exactly at one of `values` (as written, or unquoted). */
export function useProblemAt(...values: (string | undefined)[]): ProblemMark | undefined {
  const marks = useContext(ProblemContext);
  if (marks.length === 0) return undefined;
  return marks.find((mark) => mark.text !== null && values.some((value) => value !== undefined && value !== "" && (mark.text === value || unquoted(mark.text!) === value)));
}

export function useWholeLineProblems(): ProblemMark[] {
  return useContext(ProblemContext).filter((mark) => mark.text === null);
}

export function squiggleClass(severity: Diagnostic["severity"]): string {
  return cn(
    "underline decoration-wavy decoration-1 underline-offset-[3px] [text-decoration-skip-ink:none]",
    severity === "error" ? "decoration-danger" : "decoration-warning",
  );
}

function ProblemTip({diagnostics}: {diagnostics: Diagnostic[]}) {
  return (
    <>
      {diagnostics.map((diagnostic, at) => (
        <p key={at} className="text-sm">
          {diagnosticHeadline(diagnostic)} <span className="font-mono text-xs opacity-60">{diagnostic.code}</span>
          {diagnosticTitle(diagnostic) && <span className="block text-sm whitespace-pre-line opacity-70">{diagnosticTitle(diagnostic)}</span>}
        </p>
      ))}
    </>
  );
}

// A seamless wave, painted with the problem's colour through a mask. Drawn
// over the bottom edge of what it marks rather than as a text underline:
// chips are flex boxes and truncated text clips its underline.
const wave = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='6' height='3' viewBox='0 0 6 3'%3E%3Cpath d='M0 1.5 Q1.5 0 3 1.5 T6 1.5' fill='none' stroke='black' stroke-width='1'/%3E%3C/svg%3E")`;
const waveStyle: CSSProperties = {
  maskImage: wave, WebkitMaskImage: wave, maskRepeat: "repeat-x", WebkitMaskRepeat: "repeat-x",
  maskSize: "6px 3px", WebkitMaskSize: "6px 3px",
};

function Wave({severity, className}: {severity: Diagnostic["severity"]; className?: string}) {
  return (
    <span
      aria-hidden
      className={cn("pointer-events-none absolute h-[3px]", severity === "error" ? "bg-danger" : "bg-warning", className)}
      style={waveStyle}
    />
  );
}

/** Marks `children` with a wave when a problem points at `value` (or `also`), with its message on hover. */
export function Flagged({value, also, children, className}: {value: string | undefined; also?: string; children: ReactNode; className?: string}) {
  const mark = useProblemAt(value, also);
  // Inside a custom command's definition, `%誰` is its field: the field's chip stands for the value.
  const field = useMacroFields() ? fieldReference(value) : null;
  if (field) return <FieldReference name={field} />;
  if (!mark) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span data-problem={mark.diagnostic.code} className={cn("relative inline-flex min-w-0 max-w-full items-center", className)}>
          {children}
          <Wave severity={mark.diagnostic.severity} className="inset-x-0 bottom-0" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-sm space-y-1"><ProblemTip diagnostics={[mark.diagnostic]} /></TooltipContent>
    </Tooltip>
  );
}

/** A wavy line under a whole row, for problems that cover the line. */
export function RowSquiggle({left}: {left: number}) {
  const whole = useWholeLineProblems();
  if (whole.length === 0) return null;
  const error = whole.some((mark) => mark.diagnostic.severity === "error");
  return (
    <span data-problem-line="" className="pointer-events-none absolute right-3 bottom-0 h-[3px]" style={{left}}>
      <Wave severity={error ? "error" : "warning"} className="inset-0" />
    </span>
  );
}

// Quick fixes -------------------------------------------------------------------------------

export interface QuickFix {
  label: string;
  run(): void;
}

/** The variable a problem says is missing, if it is that kind of problem. */
export function missingVariable(diagnostic: Diagnostic): string | null {
  const message = diagnostic.message ?? "";
  return /^Unknown game variable: (\S+)$/u.exec(message)?.[1]
    ?? /Unknown game variable '([^']+)'/u.exec(message)?.[1]
    ?? (diagnostic.code === "PXSTORY1253" ? /^Text shows \{([A-Za-z0-9_]+)\}/u.exec(message)?.[1] : undefined)
    ?? null;
}

/** A default for a new `[var]` that suits how the line uses the name. */
function defaultFor(name: string, block: StoryBlock, diagnostic: Diagnostic): string {
  if (diagnostic.code === "PXSTORY1253" || block.kind !== "command" && block.kind !== "option") return "\"\"";
  if (block.kind === "command" && block.name === "input") return "\"\"";
  if (block.kind === "command" && block.name === "add") return "0";
  if (block.kind === "command" && block.name === "set") {
    const arg = block.args.find((item) => item.name === name) ?? block.args.find((item) => item.name === "value");
    const value = arg ? decodeValue(arg.raw) : "";
    if (/^-?\d+$/u.test(value)) return "0";
    if (/^-?\d*\.\d+$/u.test(value)) return "0.0";
    if (value === "true" || value === "false") return "false";
    return "\"\"";
  }
  // Conditions: compared with text, with a number, or used as a flag.
  const line = block.lines.join(" ");
  const word = name.replace(/[.*+?^${}()|[\]\\-]/gu, "\\$&");
  if (new RegExp(`${word}\\s*(?:==|!=)\\s*["']`, "u").test(line) || new RegExp(`["']\\s*(?:==|!=)\\s*${word}`, "u").test(line)) return "\"\"";
  const number = new RegExp(`${word}\\s*(?:[<>]=?|==|!=)\\s*(-?[\\d.]+)`, "u").exec(line)?.[1]
    ?? new RegExp(`(-?[\\d.]+)\\s*(?:[<>]=?|==|!=)\\s*${word}`, "u").exec(line)?.[1];
  if (number !== undefined) return number.includes(".") ? "0.0" : "0";
  return "false";
}

export function quickFixes(diagnostic: Diagnostic, block: StoryBlock, index: number): QuickFix[] {
  // A line without a save ID yet (or IDs out of step): what saving the Story brings in line.
  const scene = idsFixTarget(diagnostic);
  if (scene) {
    return [{
      label: translate(common, "diag.syncIds"),
      run: () => void syncIdsFor(scene).then(
        () => toast(translate(common, "diag.synced")),
        (error: unknown) => showError(translate(common, "diag.syncFailed", {message: errorText(error)}), error),
      ),
    }];
  }
  // An [id] line: the engine's identity write moves every one into the save ID file (one click, the place kept).
  if (isIdLineProblem(diagnostic)) {
    return [{
      label: translate(common, "diag.moveIds"),
      run: () => void moveIdLines().catch((error: unknown) => showError(translate(common, "diag.moveIdsFailed"), error)),
    }];
  }
  // A position or transition spelled as another engine writes it: the engine's corrected line (the rest as
  // written), named in the author's words.
  const staging = block.kind === "command" && block.lines.length === 1 ? stagingFix(diagnostic) : null;
  const stagingLine = staging ? hintLine(diagnostic, block.lines[0]!) : null;
  if (staging && stagingLine !== null) {
    const shown = staging.argument === "position" ? valueLabel(storyT, staging.to) : transitionLabel(storyT, staging.to);
    return [{label: translate(common, "diag.replaceWith", {name: shown}), run: () => void commitLines(index, stagingLine.split("\n"))}];
  }
  // A custom command's call without a value it needs: that field's picker on the row.
  const missing = missingMacroValue(diagnostic);
  if (missing && block.kind === "command") {
    return [{label: translate(story, "problem.pickValue", {name: missing}), run: () => startEdit(index, {kind: "param", param: missing})}];
  }
  // A mask wipe without its picture: the rule picker on the row.
  if (diagnostic.code === "PXSTORY1287" && block.kind === "command") {
    return [{label: translate(story, "problem.pickRule"), run: () => startEdit(index, {kind: "param", param: "rule"})}];
  }
  // "Did you mean …": change the name on this line in one click.
  const replacement = suggestedReplacement(diagnostic);
  if (replacement) {
    return [{
      label: translate(common, "diag.replaceWith", {name: replacement.to}),
      run: () => void applyReplacement(diagnostic, replacement).then((done) => {
        if (!done) toast(translate(common, "diag.replaceFailed"));
      }),
    }];
  }
  // The hint spells out the corrected line: write it in one click (undoable).
  const fixed = block.lines.length === 1 ? hintLine(diagnostic, block.lines[0]!) : null;
  // A line that changes one argument is named by that change, in the author's words ("改成「黃昏」", "把數量改成「濃密」").
  const change = fixed !== null && block.kind === "command" && !fixed.includes("\n") ? oneChange(block, fixed) : null;
  if (fixed !== null && change) return [{label: change, run: () => void commitLines(index, fixed.split("\n"))}];
  if (fixed !== null) {
    return [{
      label: translate(common, "diag.applyHint", {line: fixed.split("\n").map((item) => item.trim()).join(" ↵ ")}),
      run: () => void commitLines(index, fixed.split("\n")),
    }];
  }
  // A missing image or sound: open the command's picker.
  if (missingAssetCategory(diagnostic) && block.kind === "command") {
    return [{label: translate(common, "diag.pickImage"), run: () => startEdit(index)}];
  }
  const name = missingVariable(diagnostic);
  if (name && /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(name)) {
    return [{
      label: translate(story, "problem.declare", {name}),
      run: () => {
        if (declareVariable(name, defaultFor(name, block, diagnostic), index)) toast(translate(story, "problem.declared", {name}));
      },
    }];
  }
  // A closer with nothing to close ([endchoice], [endwhile], [endmacro], [endcredits]): the engine says to delete the line.
  if (block.kind === "command" && block.lines.length === 1 && (typeof diagnostic.hint === "string" && /^Delete this line\b/u.test(diagnostic.hint) ||
    diagnostic.code === "PXSTORY1290" && /^\[end(?:while|for)\] closes no loop$/u.test(diagnostic.message ?? ""))) {
    return [{label: translate(story, "problem.removeLine"), run: () => void removeBlock(index)}];
  }
  // An empty [var] / [set] (or any command left without its parameters) cannot be repaired by guessing.
  if (block.kind === "command" && block.args.length === 0 && (diagnostic.code === "PXSTORY1250" || diagnostic.code === "PXSTORY1121")) {
    return [{label: translate(story, "problem.removeLine"), run: () => void removeBlock(index)}];
  }
  return [];
}

/** A corrected command line that changes one argument, named in the author's words; null otherwise. */
function oneChange(block: CommandBlock, line: string): string | null {
  const after = parseStoryText(`${line.trim()}\n`).blocks.find((item) => item.kind === "command");
  if (after?.kind !== "command") return null;
  const change = changedParam(block, after);
  if (!change || change.value === undefined) return null;
  const spec = commandSpec(block.name)?.params.find((param) => param.name === change.param);
  const value = block.name === "perform" && change.param === "name" ? performanceLabelFor(change.value)
    : spec?.kind.type === "enum" || spec?.kind.type === "boolean" ? valueLabel(storyT, change.value, block.name, change.param) : change.value;
  // The command's main word (its look, its kind, on or off): "改成「…」".
  if (spec?.positional === 0) return translate(common, "diag.replaceWith", {name: value});
  return translate(common, "diag.setParam", {param: paramLabel(storyT, change.param, block.name), value});
}

/** The focused row's first quick fix (Ctrl+.). */
export function runQuickFix() {
  if (!doc) return;
  const {focus} = useEditor.getState();
  const block = doc.model.blocks[focus];
  if (!block) return;
  const lower = doc.path.toLowerCase();
  for (const diagnostic of useProject.getState().diagnostics) {
    if (diagnostic.file?.toLowerCase() !== lower || !diagnostic.line) continue;
    if (blockAtLine(doc.starts, diagnostic.line - 1) !== focus) continue;
    const fix = quickFixes(diagnostic, block, focus)[0];
    if (fix) {
      fix.run();
      return;
    }
  }
  toast(translate(story, "problem.noFix"));
}

/** The selected row's problems, spelled out under it, with their quick fixes. */
export function ProblemNotes({problems, block, index}: {problems: Diagnostic[]; block: StoryBlock; index: number}) {
  const t = useT(story);
  return (
    <div className="flex flex-col gap-0.5 pb-1.5 pl-[6.75rem]" data-no-select="">
      {problems.slice(0, 3).map((problem, at) => {
        const fixes = quickFixes(problem, block, index);
        return (
          <div key={at} className={cn("flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm", problem.severity === "error" ? "text-danger" : "text-warning")}>
            <span className="min-w-0" title={[diagnosticTitle(problem), problem.code].filter(Boolean).join("\n")}>{diagnosticHeadline(problem) || t("toolbar.problems")}</span>
            {/* What to do, as one quiet line; the engine's details one click away. */}
            {diagnosticHint(problem) && <span className="min-w-0 text-muted-foreground">{diagnosticHint(problem)}</span>}
            {fixes.map((fix) => (
              <button
                key={fix.label}
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  fix.run();
                }}
                className="inline-flex h-6 items-center gap-1 rounded-[5px] bg-white/[0.06] px-1.5 text-sm text-foreground/90 transition-colors hover:bg-white/[0.11]"
              >
                <Wrench className="size-3" strokeWidth={1.75} />{fix.label}
              </button>
            ))}
            <DiagnosticDetails record={problem} className="basis-full" />
          </div>
        );
      })}
    </div>
  );
}
