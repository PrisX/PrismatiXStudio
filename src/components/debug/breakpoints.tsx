import {useState} from "react";
import {useT, type MessageTable, type Translate} from "@/lib/i18n";
import {debug as messages} from "@/lib/i18n/messages/debug";
import type {StoryDebugBreakpointResult} from "@/lib/story/sdk/story-debug-protocol.js";
import {cn} from "@/lib/utils";
import {useProject} from "@/lib/project/store";
import {breakpointKey, encodedExpression, removeBreakpoint, setBreakpointCondition, toggleBreakpoint, useStoryDebug, type Breakpoint} from "@/lib/debug/store";

export type DebugKey = typeof messages extends MessageTable<infer K> ? K : never;
import {Popover, PopoverAnchor, PopoverContent} from "@/components/ui/popover";
import {TextInput} from "@/components/studio/fields";
import {Button} from "@/components/ui/button";

// Breakpoints where the author writes: a dot in the Story editor's gutter
// (block view here; the source view draws the same marks in CodeMirror,
// workspaces/story/source-breakpoints.ts). Invisible until the row is hovered;
// a click sets or removes it; a right-click opens its condition. The line the
// story is paused at is marked too.

/** The project-relative path of an open Story file (as breakpoints name it). */
export function storyRel(path: string): string {
  return useProject.getState().rel(path);
}

/** Whether the story is paused on one of these lines of this file (the innermost frame). */
export function useStoppedOn(path: string | undefined, first: number, count: number): boolean {
  return useStoryDebug((state) => {
    const frame = state.stopped?.event.frames[0];
    if (!frame || !path) return false;
    return frame.file === storyRel(path) && frame.line >= first && frame.line < first + Math.max(1, count);
  });
}

/** Why the engine could not place a breakpoint, in the author's words (the engine's own text otherwise). */
export function bindReason(message: string | undefined): DebugKey | null {
  if (!message) return null;
  if (/^This file has no line the running story uses/u.test(message)) return "bp.reason.file";
  if (/^The story has no source map/u.test(message)) return "bp.reason.noMap";
  if (/^No line after \d+ in this file runs/u.test(message)) return "bp.reason.after";
  if (/^Condition: /u.test(message)) return "bp.reason.condition";
  return null;
}

export type BreakpointKind = "set" | "condition" | "pending" | "unverified";

/**
 * How a breakpoint shows: set (bound, or no game to ask yet), with a
 * condition, waiting for the story to load (pending: the engine binds it
 * then), or not placeable, with why on hover; and the hover text.
 */
export function breakpointLook(point: Breakpoint, line: number, result: StoryDebugBreakpointResult | undefined, t: Translate<DebugKey>): {kind: BreakpointKind; title: string} {
  if (result?.pending) return {kind: "pending", title: t("bp.pending")};
  if (result && !result.verified) {
    const reason = bindReason(result.message);
    return {kind: "unverified", title: `${t("bp.unverified")}${reason ? `: ${t(reason)}` : result.message ? `: ${result.message}` : ""}`};
  }
  if (result?.verified && result.line !== undefined && result.line !== line) return {kind: point.condition ? "condition" : "set", title: t("bp.moved", {line: result.line})};
  if (point.condition) return {kind: "condition", title: `${t("bp.condition")}: ${point.condition}`};
  return {kind: "set", title: `${t("bp.remove")} · ${t("bp.menuHint")}`};
}

/** The dot in the block view's gutter for the row that starts at `line`. */
export function BreakpointDot({path, line}: {path: string; line: number}) {
  const t = useT(messages);
  const file = storyRel(path);
  const point = useStoryDebug((state) => state.breakpoints.find((item) => item.file === file && item.line === line));
  const result = useStoryDebug((state) => state.verified[breakpointKey(file, line)]);
  const stoppedHere = useStoryDebug((state) => state.stopped?.event.frames[0]?.file === file && state.stopped.event.frames[0]?.line === line);
  const [editing, setEditing] = useState(false);
  const look = point ? breakpointLook(point, line, result, t) : null;
  const title = look ? look.title : `${t("bp.set")} · ${t("bp.menuHint")}`;
  return (
    <Popover open={editing} onOpenChange={setEditing}>
      <PopoverAnchor asChild>
        <button
          type="button"
          data-no-select
          data-breakpoint={point ? "set" : "none"}
          aria-label={point ? t("bp.remove") : t("bp.set")}
          title={title}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            toggleBreakpoint(file, line);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setEditing(true);
          }}
          className="group/bp flex size-3.5 shrink-0 items-center justify-center"
        >
          {stoppedHere ? (
            <span className="block size-0 border-y-[5px] border-l-[7px] border-y-transparent border-l-warning" />
          ) : (
            <span
              data-breakpoint-kind={look?.kind}
              className={cn(
                "block size-2.5 rounded-full transition-opacity duration-100",
                !look ? "bg-danger/50 opacity-0 group-hover/row:opacity-40 group-hover/bp:opacity-90"
                  // Waiting for the story: kept, not yet placed.
                  : look.kind === "pending" ? "border-[1.5px] border-dashed border-danger/80 bg-danger/20"
                  : look.kind === "unverified" ? "border-[1.5px] border-danger/80 bg-transparent"
                  : "bg-danger",
                look?.kind === "condition" && "ring-2 ring-danger/30",
              )}
            />
          )}
        </button>
      </PopoverAnchor>
      <PopoverContent side="right" align="start" className="w-72 p-3" onOpenAutoFocus={(event) => event.preventDefault()}>
        <ConditionEditor file={file} line={line} onDone={() => setEditing(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** A breakpoint's condition: typed, checked as the engine will read it, saved on Enter. */
export function ConditionEditor({file, line, onDone}: {file: string; line: number; onDone(): void}) {
  const t = useT(messages);
  const point = useStoryDebug((state) => state.breakpoints.find((item) => item.file === file && item.line === line));
  const [text, setText] = useState(point?.condition ?? "");
  const bad = text.trim() !== "" && encodedExpression(text) === null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">{t("bp.condition")}</p>
      <TextInput value={text} onCommit={setText} placeholder="gold > 10" />
      <p className={cn("text-sm", bad ? "text-warning" : "text-muted-foreground")}>{bad ? t("bp.conditionBad") : t("bp.conditionHint")}</p>
      <div className="flex justify-end gap-2">
        {point && (
          <Button size="sm" variant="ghost" onClick={() => {
            removeBreakpoint(file, line);
            onDone();
          }}>{t("bp.remove")}</Button>
        )}
        <Button size="sm" disabled={bad} onClick={() => {
          setBreakpointCondition(file, line, text);
          onDone();
        }}>{point ? t("bp.save") : t("bp.set")}</Button>
      </div>
    </div>
  );
}
