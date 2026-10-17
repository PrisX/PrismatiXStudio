import {Merge, Info} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type Translate} from "@/lib/i18n";
import {commandLabel, story, type StoryKey} from "@/lib/i18n/messages/story";
import {formatArgs} from "@/lib/story/args";
import type {MergeCheck} from "@/lib/story/line-options";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {doc, mergeIntoLine} from "./controller";
import {useSpeakerLook} from "./media";

// "Merge into the line": a `[show]` / `[act]` right above a character's
// dialogue written as that line's options instead, offered only when the
// compiled operations stay the same, and explained when they would not.

function sourceNames(t: Translate<StoryKey>, sources: readonly number[]): string {
  const blocks = doc?.model.blocks ?? [];
  return sources.map((at) => {
    const block = blocks[at];
    return block?.kind === "command" ? `「${commandLabel(t, block.name)}」` : "";
  }).join("");
}

/** What a merge would do, or why it would change the game, in one sentence. */
export function mergeText(t: Translate<StoryKey>, check: MergeCheck, from: "line" | "command", speaker: string): string {
  if (!check.ok) return t(`merge.reason.${check.reason}` as StoryKey);
  const options = `[${formatArgs(check.plan.options)}]`;
  if (from === "line") return t("merge.okLine", {commands: sourceNames(t, check.plan.sources), options});
  return t("merge.okCommand", {speaker, options});
}

/** Who speaks the dialogue a merge folds into, as the editor shows the name. */
function useMergeSpeaker(check: MergeCheck): string {
  const line = check.ok ? doc?.model.blocks[check.plan.index] : undefined;
  return useSpeakerLook(line?.kind === "dialogue" ? line.speaker : null).label;
}

/** The row's chip: a one-click merge (on hover or selection), or why not (on selection). */
export function MergeChip({check, from, selected}: {check: MergeCheck; from: "line" | "command"; selected: boolean}) {
  const t = useT(story);
  const speaker = useMergeSpeaker(check);
  if (!check.ok && !selected) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {check.ok ? (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              mergeIntoLine(check.plan.index);
            }}
            className={cn(
              "flex h-5 shrink-0 items-center gap-1 rounded-[5px] border border-cat-stage/30 bg-cat-stage/10 px-1.5 text-2xs text-cat-stage transition-[opacity,background-color] hover:bg-cat-stage/20",
              selected ? "opacity-100" : "opacity-0 group-hover/row:opacity-100",
            )}
          >
            <Merge className={cn("size-3", from === "line" && "rotate-180")} strokeWidth={1.75} />
            {from === "line" ? t("merge.short") : t("merge.doFromCommand")}
          </button>
        ) : (
          <span data-no-select className="flex h-5 shrink-0 items-center gap-1 rounded-[5px] bg-white/[0.04] px-1.5 text-2xs text-faint-foreground">
            <Info className="size-3" strokeWidth={1.75} />{t("merge.blocked")}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs text-xs leading-snug">{mergeText(t, check, from, speaker)}</TooltipContent>
    </Tooltip>
  );
}

/** The Inspector's version: the sentence and the button. */
export function MergeCallout({check, from}: {check: MergeCheck; from: "line" | "command"}) {
  const t = useT(story);
  const speaker = useMergeSpeaker(check);
  return (
    <div className={cn("space-y-2 rounded-md border px-2.5 py-2", check.ok ? "border-cat-stage/25 bg-cat-stage/[0.06]" : "border-edge bg-white/[0.02]")}>
      <p className="flex gap-1.5 text-xs leading-relaxed text-muted-foreground">
        {check.ok ? <Merge className="mt-0.5 size-3.5 shrink-0 rotate-180 text-cat-stage" strokeWidth={1.75} /> : <Info className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />}
        <span>
          {!check.ok && <span className="block font-medium text-foreground">{t("merge.blocked")}</span>}
          {mergeText(t, check, from, speaker)}
        </span>
      </p>
      {check.ok && (
        <button
          type="button"
          onClick={() => mergeIntoLine(check.plan.index)}
          className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
        >
          <Merge className="size-3.5 rotate-180" strokeWidth={1.75} />
          {from === "line" ? t("merge.do") : t("merge.doFromCommand")}
        </button>
      )}
    </div>
  );
}
