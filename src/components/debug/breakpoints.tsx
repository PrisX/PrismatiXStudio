import {useState} from "react";
import {useT} from "@/lib/i18n";
import {debug as messages} from "@/lib/i18n/messages/debug";
import {cn} from "@/lib/utils";
import {useProject} from "@/lib/project/store";
import {breakpointKey, encodedExpression, removeBreakpoint, setBreakpointCondition, toggleBreakpoint, useStoryDebug} from "@/lib/debug/store";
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

/** The dot in the block view's gutter for the row that starts at `line`. */
export function BreakpointDot({path, line}: {path: string; line: number}) {
  const t = useT(messages);
  const file = storyRel(path);
  const point = useStoryDebug((state) => state.breakpoints.find((item) => item.file === file && item.line === line));
  const result = useStoryDebug((state) => state.verified[breakpointKey(file, line)]);
  const stoppedHere = useStoryDebug((state) => state.stopped?.event.frames[0]?.file === file && state.stopped.event.frames[0]?.line === line);
  const [editing, setEditing] = useState(false);
  const unverified = point && result && !result.verified;
  const moved = point && result?.verified && result.line !== undefined && result.line !== line;
  const title = !point ? `${t("bp.set")} · ${t("bp.menuHint")}`
    : unverified ? `${t("bp.unverified")}${result.message ? `: ${result.message}` : ""}`
    : moved ? t("bp.moved", {line: result.line!})
    : point.condition ? `${t("bp.condition")}: ${point.condition}` : `${t("bp.remove")} · ${t("bp.menuHint")}`;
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
              className={cn(
                "block size-2.5 rounded-full transition-opacity duration-100",
                point
                  ? unverified ? "border-[1.5px] border-danger/80 bg-transparent" : "bg-danger"
                  : "bg-danger/50 opacity-0 group-hover/row:opacity-40 group-hover/bp:opacity-90",
                point?.condition && !unverified && "ring-2 ring-danger/30",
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
