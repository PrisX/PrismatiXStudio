import {memo, useContext, useSyncExternalStore, type ReactNode} from "react";
import {ArrowRightToLine, CornerDownLeft, FastForward, Gauge, GitBranch, Hash, Hourglass, MousePointerClick, Sigma, Zap} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story, type StoryKey} from "@/lib/i18n/messages/story";
import type {Translate} from "@/lib/i18n";
import {cn} from "@/lib/utils";
import {diagnosticHeadline} from "@/components/studio/diagnostic-text";
import {engineTextEffects, styledRuns, subscribeTextEffects, textEffects, textEffectsVersion, tokenizeMarkup, type TextEffect} from "@/lib/story/markup";
import {ProblemContext, squiggleClass} from "./problems";

// Dialogue text two ways: read (tags rendered as styles and small tokens) and
// edit (the raw text with its tags tinted, drawn under a transparent textarea).

function splitHighlight(text: string, start: number, highlight: RegExp | null | undefined, className?: string, style?: React.CSSProperties): ReactNode[] {
  if (!highlight || !text) return [<span key={start} data-s={start} className={className} style={style}>{text}</span>];
  const parts: ReactNode[] = [];
  const pattern = new RegExp(highlight.source, highlight.flags.includes("g") ? highlight.flags : `${highlight.flags}g`);
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    if (match.index > last) parts.push(<span key={`${start}-${last}`} data-s={start + last} className={className} style={style}>{text.slice(last, match.index)}</span>);
    parts.push(
      <mark key={`${start}-m${match.index}`} data-s={start + match.index} className={cn("rounded-[2px] bg-warning/30 text-inherit", className)} style={style}>
        {match[0]}
      </mark>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(<span key={`${start}-${last}`} data-s={start + last} className={className} style={style}>{text.slice(last)}</span>);
  return parts;
}

/** The text effects a line can use (the engine's and the project's extensions'), kept current as extensions change. */
export function useTextEffects(): readonly TextEffect[] {
  useSyncExternalStore(subscribeTextEffects, textEffectsVersion);
  return textEffects();
}

/** A text effect's name in the interface language: the engine's in words, an extension's by its displayName. */
export function effectLabel(t: Translate<StoryKey>, name: string): string {
  if (engineTextEffects.some((effect) => effect.name === name)) return t(`style.effect.${name}` as StoryKey);
  return textEffects().find((effect) => effect.name === name)?.label ?? name;
}

function Token({end, children, title, className}: {end: number; children: ReactNode; title?: string; className?: string}) {
  return (
    <span
      data-e={end}
      title={title}
      className={cn("mx-0.5 inline-flex h-4 translate-y-[-1px] items-center gap-0.5 rounded-[4px] bg-white/[0.07] px-1 align-middle font-mono text-xs leading-none text-faint-foreground", className)}
    >
      {children}
    </span>
  );
}

export const MarkupText = memo(function MarkupText({text, highlight, varTitle, unknownTitle}: {
  text: string;
  highlight?: RegExp | null;
  varTitle?: (name: string) => string;
  unknownTitle?: string;
}) {
  const t = useT(story);
  // An extension's text tag reads as a mark once the extensions are known.
  useTextEffects();
  const runs = styledRuns(text);
  const marks = useContext(ProblemContext);
  return (
    <>
      {runs.map((run, index) => {
        switch (run.kind) {
          case "text":
          case "ruby": {
            const style: React.CSSProperties = {};
            if (run.color) style.color = run.color.startsWith("#") || /^[a-z]+$/iu.test(run.color) ? run.color : `#${run.color}`;
            if (run.scale && run.scale !== 1) style.fontSize = `${Math.min(1.6, Math.max(0.72, run.scale))}em`;
            if (run.font) style.textDecoration = "underline dotted oklch(1 0 0 / 0.3)";
            const lines = [run.underline || run.link ? "underline" : "", run.strike ? "line-through" : ""].filter(Boolean).join(" ");
            if (lines) style.textDecoration = lines;
            if (run.link) style.color ??= "var(--color-blue)";
            // A text effect ([wave]): a wavy line under it in the effects' colour, named on hover.
            const className = cn(run.bold && "font-semibold", run.italic && "italic", run.timed && "underline decoration-white/15 decoration-wavy underline-offset-4",
              run.effect && "underline decoration-cat-effect/70 decoration-wavy underline-offset-4");
            if (run.effect) {
              return <span key={index} title={effectLabel(t, run.effect)}>{splitHighlight(run.text, run.start, highlight, className, style)}</span>;
            }
            if (run.kind === "ruby") {
              return (
                <ruby key={index} className={className} style={style}>
                  {splitHighlight(run.text, run.start, highlight)}
                  <rt className="text-[0.75em] text-muted-foreground">{run.reading}</rt>
                </ruby>
              );
            }
            return <span key={index}>{splitHighlight(run.text, run.start, highlight, className, style)}</span>;
          }
          case "var": {
            // A name no variable has is underlined, with the problem as its title.
            const problem = marks.find((mark) => mark.text === `{${run.text}}`)?.diagnostic;
            return (
              <span
                key={index}
                data-e={run.end}
                data-problem={problem?.code}
                title={problem ? diagnosticHeadline(problem) : /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(run.text) ? varTitle?.(run.text) : t("markup.mark.calc", {expression: run.text})}
                className={cn("rounded-[3px] bg-cat-system/12 px-0.5 font-mono text-[0.92em] text-cat-system", problem && squiggleClass(problem.severity))}
              >
                {run.text}
              </span>
            );
          }
          case "pause":
            return <Token key={index} end={run.end}><Hourglass className="size-2.5" strokeWidth={2} />{run.value}</Token>;
          case "speed":
            return <Token key={index} end={run.end}><Gauge className="size-2.5" strokeWidth={2} />{run.value}</Token>;
          case "nowait":
            return <Token key={index} end={run.end}><Zap className="size-2.5" strokeWidth={2} /></Token>;
          case "click":
            return <Token key={index} end={run.end} title={t("markup.mark.click")} className="text-cat-flow/90"><MousePointerClick className="size-2.5" strokeWidth={2} /></Token>;
          case "flow":
            return <Token key={index} end={run.end} title={t("markup.mark.flow")} className="text-cat-flow/90"><FastForward className="size-2.5" strokeWidth={2} /></Token>;
          case "extend":
            return <Token key={index} end={run.end} title={t("markup.mark.extend")} className="text-cat-flow/90"><ArrowRightToLine className="size-2.5" strokeWidth={2} /></Token>;
          case "if":
            return <Token key={index} end={run.end} title={t("markup.mark.if", {condition: run.value ?? ""})} className="max-w-48 text-cat-system"><GitBranch className="size-2.5 shrink-0" strokeWidth={2} /><span className="truncate">{run.value}</span></Token>;
          case "else":
            return <Token key={index} end={run.end} title={t("markup.mark.else")} className="text-cat-system">{t("markup.mark.else")}</Token>;
          case "endif":
            return <Token key={index} end={run.end} title={t("markup.mark.endif")} className="text-cat-system">/</Token>;
          case "break":
            return (
              <span key={index} data-e={run.end}>
                <CornerDownLeft className="mx-0.5 inline size-3 text-faint-foreground" strokeWidth={1.75} />
                <br />
              </span>
            );
          case "unknown":
            return (
              <span key={index} data-e={run.end} title={unknownTitle} className="rounded-[3px] font-mono text-[0.92em] text-danger/80 underline decoration-danger/50 decoration-dashed underline-offset-4">
                {run.text}
              </span>
            );
        }
      })}
    </>
  );
});

/** The raw text with tags tinted, for drawing under a transparent textarea. */
export function MarkupOverlay({text}: {text: string}) {
  const marks = useContext(ProblemContext);
  useTextEffects();
  return (
    <>
      {tokenizeMarkup(text).map((token, index) => {
        if (token.type === "text") return <span key={index}>{token.raw}</span>;
        if (token.type === "var") {
          // A value shows as its mark while the line is written too ({好感度} as 好感度, {count(清單)} as 清單 with a
          // count sign): the braces keep their width under the textarea (the caret stays aligned) and are not drawn.
          const problem = marks.find((mark) => mark.text === token.raw)?.diagnostic;
          const count = /^count\((.+)\)$/u.exec(token.name);
          const plain = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(token.name);
          return (
            <span key={index} data-mark="value" className={cn("relative text-transparent", problem && squiggleClass(problem.severity))}>
              {token.raw}
              <span className="absolute inset-y-[0.2em] inset-x-[0.05em] flex items-center justify-center gap-[0.15em] overflow-hidden rounded-[4px] bg-cat-system/[0.14] text-[0.85em] whitespace-nowrap text-cat-system ring-1 ring-cat-system/35">
                {count ? <><Hash className="size-[0.8em] shrink-0" strokeWidth={2.25} />{count[1]}</> : plain ? token.name : <><Sigma className="size-[0.8em] shrink-0" strokeWidth={2.25} /><span className="truncate">{token.name}</span></>}
              </span>
            </span>
          );
        }
        if (token.type === "unknown") return <span key={index} className="text-danger/80">{token.raw}</span>;
        if (token.type === "escape") return <span key={index} className="text-foreground/60">{token.raw}</span>;
        // A click wait, a no-wait and an extend show as their mark while the line is written too: the tag's
        // characters keep their width (the caret of the textarea above stays aligned) and are not drawn.
        if (!token.close && (token.name === "w" || token.name === "nw" || token.name === "extend")) {
          const Icon = token.name === "nw" ? FastForward : token.name === "extend" ? ArrowRightToLine : token.value ? Hourglass : MousePointerClick;
          return (
            <span key={index} data-mark={token.name} className="relative text-transparent">
              {token.raw}
              <span className="absolute inset-y-[0.2em] inset-x-[0.05em] flex items-center justify-center rounded-[4px] bg-cat-flow/[0.14] text-cat-flow ring-1 ring-cat-flow/35">
                <Icon className="size-[0.7em]" strokeWidth={2.25} />
              </span>
            </span>
          );
        }
        const timing = token.name === "w" || token.name === "speed" || token.name === "nowait" || token.name === "nw" || token.name === "extend";
        const condition = token.name === "if" || token.name === "else";
        return <span key={index} className={timing ? "text-cat-flow/80" : condition ? "text-cat-system/90" : token.name === "fx" ? "text-cat-effect/85" : "text-blue/85"}>{token.raw}</span>;
      })}
      {"​"}
    </>
  );
}

/**
 * A line that is still a "@speaker" or "/command" query, drawn as one chip
 * (blue for speakers, amber for commands). The chip is only paint (fill,
 * hairline ring, rounding): padding, margins or borders would move the
 * glyphs away from the transparent textarea above and the caret would drift.
 */
export function TriggerOverlay({text, kind}: {text: string; kind: "speaker" | "command"}) {
  return (
    <>
      <span
        className={cn(
          "rounded-[3px] [box-decoration-break:clone]",
          // ring-* is a box-shadow, so it paints around the glyphs without taking space.
          "ring-1",
          kind === "speaker" ? "bg-blue/[0.14] text-blue ring-blue/35" : "bg-warning/[0.12] text-warning ring-warning/30",
        )}
      >
        {text}
      </span>
      {"​"}
    </>
  );
}

/** Where in the raw text a click on rendered markup landed. */
export function rawOffsetFromPoint(x: number, y: number): number | undefined {
  const doc = document as Document & {caretPositionFromPoint?: (x: number, y: number) => {offsetNode: Node; offset: number} | null};
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(x, y);
    if (position) {
      node = position.offsetNode;
      offset = position.offset;
    }
  } else if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(x, y);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  if (!node) return undefined;
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
  const holder = element?.closest("[data-s],[data-e]");
  if (!holder) return undefined;
  const start = holder.getAttribute("data-s");
  if (start !== null && node.nodeType === Node.TEXT_NODE) return Number(start) + offset;
  const end = holder.getAttribute("data-e");
  return end !== null ? Number(end) : start !== null ? Number(start) : undefined;
}
