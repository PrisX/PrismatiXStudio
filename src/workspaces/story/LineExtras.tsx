import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {Check, Columns3, Focus, Mic, PersonStanding, Smile, Split, X, type LucideIcon} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT, type Translate} from "@/lib/i18n";
import {motion} from "@/lib/i18n/messages/motion";
import {direction} from "@/lib/i18n/messages/direction";
import {story, expressionLabel, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {useStoryAssetNames} from "@/lib/project/assets";
import {actorActions} from "@/lib/story/catalog";
import {decodeValue} from "@/lib/story/args";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {optionIndex, readOption} from "@/lib/story/line-options";
import type {StoryArg} from "@/lib/story/model";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {ShortcutKeys} from "@/components/studio/primitives";
import {
  closeLineExtras, lineSpeaker, openLineExtras, openSpeakerPicker, refocusEditor, setLineOption, useEditor, type ExtraKind, type LineForm,
} from "./controller";
import {FloatingPanel} from "./floating";
import {AudioButton, Chip, ExpressionThumb, PositionGlyph, useCharacter, useSpeakerLook} from "./media";

// A line's extras where it is written: its expression, action, position and
// voice as chips at the end of the row (filled when set, a faint "+" on the
// selected or hovered row when not), each opening a small picker in place.
// They write the line's `@alias[...]` options, one undo step per pick; a line
// of a speaker block is split out as its own `@alias[...] text` line first.

export const extraKinds: {kind: ExtraKind; icon: LucideIcon; label: StoryKey; shortcut: string}[] = [
  {kind: "expression", icon: Smile, label: "inspector.expression", shortcut: "alt+e"},
  {kind: "act", icon: PersonStanding, label: "inspector.act", shortcut: "alt+a"},
  {kind: "position", icon: Columns3, label: "inspector.position", shortcut: "alt+p"},
  {kind: "voice", icon: Mic, label: "inspector.voice", shortcut: "alt+v"},
];

/** Keyboard focus is in an extras picker (its keys switch to another extra). */
export function extrasPanelFocused(): boolean {
  return document.activeElement?.closest("[data-extras-panel]") != null;
}

const slotWords = ["left", "center", "right"] as const;

function normalizeSlot(value: string | undefined): (typeof slotWords)[number] | undefined {
  const lower = value?.toLowerCase();
  if (lower === "left" || lower === "1") return "left";
  if (lower === "center" || lower === "centre" || lower === "2") return "center";
  if (lower === "right" || lower === "3") return "right";
  return undefined;
}

export function LineExtras({index, sub, speaker, options, form, active, lineHover}: {
  index: number;
  sub?: number;
  speaker: string;
  /** The line's options (null for a line that cannot carry them yet). */
  options: StoryArg[] | null;
  form: LineForm;
  /** The row is selected or being edited: the "+" affordances show without hovering. */
  active: boolean;
  /** Reveal on hover of the line (a speaker block's line) rather than the whole row. */
  lineHover?: boolean;
}) {
  const t = useT(story);
  const td = useT(direction);
  const look = useSpeakerLook(speaker);
  const anchors = useRef(new Map<ExtraKind, HTMLElement>());
  const open = useEditor((state) => (state.extras && state.extras.index === index && (state.extras.sub ?? 0) === (sub ?? 0) ? state.extras : null));
  const isCharacter = !!look.character && !speaker.startsWith("\"");
  // The chip the picker hangs from: known once the chips are on screen (a
  // line written a moment ago gets its chips in the same render as the picker).
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setAnchor(open ? anchors.current.get(open.kind) ?? null : null);
  }, [open?.kind, open?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = options ?? [];
  const shown = new Set<number>();

  const chips = extraKinds.map(({kind, icon: Icon, label, shortcut}) => {
    const at = optionIndex(list, kind);
    const value = at >= 0 ? decodeValue(list[at]!.raw) : undefined;
    if (at >= 0) shown.add(at);
    // Expression, position and action need a registered character; voice does not.
    if (value === undefined && !isCharacter && kind !== "voice") return null;
    const setRef = (element: HTMLElement | null) => {
      if (element) anchors.current.set(kind, element);
    };
    const toggle = (event: React.MouseEvent) => {
      event.stopPropagation();
      if (open?.kind === kind) closeLineExtras();
      else openLineExtras(kind, {index, sub});
    };
    const tip = (
      <TooltipContent side="bottom" className="flex items-center gap-2">
        {value === undefined ? t("extras.add", {what: t(label)}) : t(label)}
        <ShortcutKeys shortcut={shortcut} />
      </TooltipContent>
    );
    if (value === undefined) {
      return (
        <Tooltip key={kind}>
          <TooltipTrigger asChild>
            <button
              ref={setRef}
              type="button"
              aria-label={t("extras.add", {what: t(label)})}
              onMouseDown={(event) => event.preventDefault()}
              onClick={toggle}
              className={cn(
                "flex size-5 items-center justify-center rounded-[5px] border border-dashed border-white/15 text-faint-foreground transition-[opacity,color,border-color] hover:border-white/35 hover:text-foreground focus-visible:opacity-100",
                open?.kind === kind ? "border-blue/60 text-blue opacity-100" : active ? "opacity-100" : lineHover ? "opacity-0 group-hover/line:opacity-100" : "opacity-0 group-hover/row:opacity-100",
              )}
            >
              <Icon className="size-3" strokeWidth={1.75} />
            </button>
          </TooltipTrigger>
          {tip}
        </Tooltip>
      );
    }
    const body: ReactNode =
      kind === "expression" ? <><ExpressionThumb character={look.character} expression={value} size={16} className="rounded-[3px]" />{expressionLabel(t, value)}</>
      : kind === "act" ? <><PersonStanding className="size-3" strokeWidth={1.75} />{actLabel(t, value)}</>
      : kind === "position" ? <><PositionGlyph value={value} />{valueLabel(t, normalizeSlot(value) ?? value)}</>
      : <><Mic className="size-3" strokeWidth={1.75} /><span className="truncate font-mono">{value}</span></>;
    return (
      <span key={kind} className="flex min-w-0 items-center gap-0.5">
        {kind === "voice" && <AudioButton category="voice" name={value} className="size-4" />}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              ref={setRef}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={toggle}
              className={cn(
                "inline-flex h-5 max-w-[10rem] min-w-0 items-center gap-1 rounded-[5px] bg-white/[0.06] px-1.5 text-sm text-muted-foreground transition-colors hover:bg-white/[0.1] hover:text-foreground",
                kind === "expression" && "pl-0.5",
                kind === "act" && "text-cat-stage",
                open?.kind === kind && "bg-blue/15 text-blue ring-1 ring-blue/40",
              )}
            >
              {body}
            </button>
          </TooltipTrigger>
          {tip}
        </Tooltip>
      </span>
    );
  });

  // Options the chips do not cover (face=, anything unknown) stay visible as written.
  const rest = list.map((option, at) => {
    if (shown.has(at)) return null;
    const value = decodeValue(option.raw);
    if (option.name === "face") return <Chip key={`o${at}`}>{t("inspector.face")} {value}</Chip>;
    // @kei[direction=off]: the line keeps automatic direction's focus where it is.
    if (option.name === "direction" && value === "off") return <Chip key={`o${at}`}><Focus className="size-3" strokeWidth={1.75} />{td("line.direction.hold")}</Chip>;
    return <Chip key={`o${at}`} mono>{option.name ? `${option.name}=${option.raw}` : option.raw}</Chip>;
  });

  return (
    <span data-no-select className="flex shrink-0 items-center gap-1 pt-[3px]">
      {rest}
      {chips}
      {open && (
        <ExtrasPicker
          key={`${open.kind}:${open.nonce}`}
          anchor={anchor}
          index={index}
          sub={sub}
          kind={open.kind}
          speaker={speaker}
          options={options}
          form={form}
        />
      )}
    </span>
  );
}

/**
 * The options of the line being written, picked before its text (Tab from
 * the speaker opens its expression): chips, and the picker while open.
 */
export function DraftExtras({speaker, options}: {speaker: string; options: StoryArg[] | null | undefined}) {
  const t = useT(story);
  const look = useSpeakerLook(speaker);
  const open = useEditor((state) => (state.extras && state.extras.index === -1 ? state.extras : null));
  const [host, setHost] = useState<HTMLElement | null>(null);
  const list = options ?? [];
  if (list.length === 0 && !open) return null;
  return (
    <span ref={setHost} data-no-select className="flex shrink-0 items-center gap-1 pt-[3px]">
      {list.map((option, at) => {
        const value = decodeValue(option.raw);
        const kind = extraKinds.find((entry) => optionIndex(list, entry.kind) === at)?.kind;
        return (
          <button
            key={at}
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => kind && openLineExtras(kind)}
            className="inline-flex h-5 max-w-[10rem] min-w-0 items-center gap-1 rounded-[5px] bg-white/[0.06] pr-1.5 pl-0.5 text-sm text-muted-foreground hover:bg-white/[0.1] hover:text-foreground"
          >
            {kind === "expression" && <ExpressionThumb character={look.character} expression={value} size={16} className="rounded-[3px]" />}
            <span className="truncate">{kind === "act" ? actLabel(t, value) : kind === "position" ? valueLabel(t, normalizeSlot(value) ?? value) : kind === "expression" ? expressionLabel(t, value) : value}</span>
          </button>
        );
      })}
      {open && (
        <ExtrasPicker key={`${open.kind}:${open.nonce}`} anchor={host} index={-1} kind={open.kind} speaker={speaker} options={options ?? null} form="dialogue" />
      )}
    </span>
  );
}

/** A character action's words, from the engine's catalog (engine f25faca6 names all 19). */
function actLabel(t: Translate<StoryKey>, value: string): string {
  return valueLabel(t, value, "@", "act");
}

interface Item {
  value: string;
  keywords: string;
  path?: string;
}

/** The picker for one extra: a filter, a list or grid, and the keys to drive it. */
function ExtrasPicker({anchor, index, sub, kind, speaker, options, form}: {
  anchor: HTMLElement | null;
  index: number;
  sub?: number;
  kind: ExtraKind;
  speaker: string;
  options: StoryArg[] | null;
  form: LineForm;
}) {
  const t = useT(story);
  const tm = useT(motion);
  const look = useSpeakerLook(speaker);
  const character = useCharacter(speaker);
  const voices = useStoryAssetNames("voice");
  const current = readOption(options, kind);
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const isCharacter = !!character && !speaker.startsWith("\"");
  const unavailable = kind !== "voice" && !isCharacter;
  const meta = extraKinds.find((entry) => entry.kind === kind)!;

  const items = useMemo<Item[]>(() => {
    if (kind === "expression") {
      return (character?.doc?.expressions ?? []).map((expression) => ({
        // The expression's own name, as the rows and the Cast show it (an alias such as "default" only in the search).
        value: expression.name,
        keywords: [expression.name, expressionLabel(t, expression.name), ...expression.aliases].join(" "),
      }));
    }
    if (kind === "act") return actorActions.map((name) => ({value: name, keywords: `${name} ${actLabel(t, name)}`}));
    if (kind === "position") return slotWords.map((slot) => ({value: slot, keywords: `${slot} ${valueLabel(t, slot)}`}));
    return voices.map((asset) => ({value: asset.name, keywords: `${asset.name} ${asset.rel}`, path: asset.path}));
  }, [kind, character, voices, t, tm]);

  const filtered = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed || kind === "position") return items.slice(0, 240);
    return items
      .map((item) => ({item, score: fuzzyScore(trimmed, item.keywords)}))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 240)
      .map((entry) => entry.item);
  }, [items, query, kind]);

  // A typed name that matches nothing is offered as written (an alias the
  // character file does not list yet, a voice outside the search roots).
  const custom = (kind === "expression" || kind === "voice") && query.trim() && !items.some((item) => item.value === query.trim()) ? query.trim() : null;
  const count = filtered.length + (custom ? 1 : 0);
  const columns = kind === "expression" ? 4 : kind === "position" ? 3 : kind === "act" ? 2 : 1;
  const matches = (value: string) => {
    if (current === undefined) return false;
    if (kind === "position") return normalizeSlot(current) === value;
    if (kind === "expression") {
      const expression = character?.doc?.expressions.find((item) => (item.aliases[0] ?? item.name) === value);
      return value === current || !!expression && (expression.name === current || expression.aliases.includes(current));
    }
    return value === current;
  };
  const [active, setActive] = useState(() => Math.max(0, filtered.findIndex((item) => matches(item.value))));
  // Tab takes the highlight only once it was chosen (an arrow key or typing); untouched, Tab goes on unchanged.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    panel.current?.querySelector("[data-active=true]")?.scrollIntoView({block: "nearest"});
  }, [active]);

  // A press outside the picker (and outside its chip) closes it where it is.
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || panel.current?.contains(target) || anchor?.contains(target)) return;
      closeLineExtras(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [anchor]);

  const pick = (value: string | undefined) => {
    if (value !== undefined && matches(value)) {
      closeLineExtras();
      return;
    }
    setLineOption(index, sub, kind, value);
    closeLineExtras();
  };
  const pickAt = (at: number) => {
    if (at < filtered.length) pick(filtered[at]!.value);
    else if (custom) pick(custom);
  };

  const onKey = (event: React.KeyboardEvent) => {
    if (isImeKey(event)) return;
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const grid = columns > 1 && (kind === "position" || !query);
    const step = event.key === "ArrowDown" ? columns : event.key === "ArrowUp" ? -columns
      : grid && event.key === "ArrowRight" ? 1 : grid && event.key === "ArrowLeft" ? -1 : 0;
    if (step !== 0) {
      handled();
      setTouched(true);
      if (count > 0) setActive((at) => Math.max(0, Math.min(count - 1, at + step)));
      return;
    }
    // The line's fields in Tab order: speaker, expression, text. Shift+Tab goes back to who speaks.
    if (event.key === "Tab" && event.shiftKey) {
      handled();
      closeLineExtras(false);
      if (index < 0) openSpeakerPicker("draft");
      else if (lineSpeaker(index, sub)?.form === "dialogue") openSpeakerPicker("block", index);
      else refocusEditor();
      return;
    }
    if (event.key === "Tab" && !touched) {
      handled();
      closeLineExtras();
      return;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      handled();
      if (count > 0) pickAt(Math.min(active, count - 1));
      return;
    }
    if (event.key === "Escape") {
      handled();
      closeLineExtras();
      return;
    }
    if ((event.key === "Delete" || (event.key === "Backspace" && !query)) && current !== undefined) {
      handled();
      pick(undefined);
      return;
    }
    if (kind === "position") {
      const slot = ({"1": "left", l: "left", "2": "center", c: "center", "3": "right", r: "right"} as Record<string, string>)[event.key.toLowerCase()];
      if (slot) {
        handled();
        pick(slot);
      }
    }
  };

  const hint = kind === "expression" ? t("extras.expressionHint") : kind === "position" ? t("extras.positionHint") : kind === "act" ? t("extras.actHint") : t("extras.voiceHint");
  const option = (item: Item, at: number, children: ReactNode, className: string) => (
    <button
      key={item.value}
      type="button"
      role="option"
      aria-selected={at === active}
      data-active={at === active}
      onMouseEnter={() => setActive(at)}
      onClick={() => pick(item.value)}
      className={cn(className, matches(item.value) ? "border-blue bg-blue/10 text-blue" : at === active ? "border-edge-hover bg-white/[0.08] text-foreground" : "border-transparent text-muted-foreground")}
    >
      {children}
    </button>
  );

  return (
    <FloatingPanel anchor={anchor} width={kind === "expression" ? 316 : 280} align="end">
      <div ref={panel} data-extras-panel="" className="space-y-1.5 p-1.5" onKeyDown={onKey}>
        <div className="flex items-center gap-2 px-1 pt-0.5">
          <meta.icon className="size-3.5 text-muted-foreground" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {t(meta.label)} <span className="font-normal" style={{color: look.color}}>· {look.label}</span>
          </span>
          {current !== undefined && form === "dialogue" && (
            <button
              type="button"
              onClick={() => pick(undefined)}
              className="flex h-5 items-center gap-1 rounded-[5px] px-1.5 text-sm text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
            >
              <X className="size-3" strokeWidth={2} />{t("extras.clear")}
            </button>
          )}
          <ShortcutKeys shortcut={meta.shortcut} />
        </div>
        {form !== "dialogue" && !unavailable && (
          <p className="flex gap-1.5 rounded-md bg-white/[0.04] px-2 py-1.5 text-sm leading-snug text-muted-foreground">
            <Split className="mt-px size-3 shrink-0" strokeWidth={1.75} />
            {t("extras.splitNote", {speaker: look.label, written: speaker})}
          </p>
        )}
        {unavailable ? (
          <p className="px-1 pb-1 text-sm leading-relaxed text-muted-foreground" tabIndex={0} data-autofocus="">
            {t("extras.needsCharacter", {speaker: look.label})}
          </p>
        ) : (
          <>
            {kind === "position" ? (
              <div role="listbox" tabIndex={0} data-autofocus="" className="grid grid-cols-3 gap-1 outline-none">
                {filtered.map((item, at) => option(item, at, (
                  <>
                    <PositionGlyph value={item.value} className="scale-125" />
                    <span className="text-sm">{valueLabel(t, item.value)}</span>
                    <span className="font-mono text-xs text-faint-foreground">{at + 1}</span>
                  </>
                ), "flex h-14 flex-col items-center justify-center gap-1.5 rounded-md border"))}
              </div>
            ) : (
              <>
                <input
                  data-autofocus=""
                  value={query}
                  role="combobox"
                  aria-expanded
                  onChange={(event) => {
                    // Set here rather than from an effect, so a Tab right after typing takes the match.
                    setQuery(event.target.value);
                    setActive(0);
                    setTouched(true);
                  }}
                  placeholder={kind === "voice" ? t("inspector.searchAssets") : t("extras.filter")}
                  className="h-7 w-full rounded-md bg-white/[0.05] px-2 text-sm outline-none placeholder:text-faint-foreground"
                />
                <div role="listbox" className={cn("max-h-64 overflow-y-auto overscroll-contain p-px", columns > 1 && "grid gap-1", columns === 4 && "grid-cols-4", columns === 2 && "grid-cols-2")}>
                  {items.length === 0 && !custom && (
                    <p className={cn("py-4 text-center text-xs text-faint-foreground", columns > 1 && "col-span-full")}>
                      {kind === "expression" ? t("inspector.noExpressions") : t("inspector.noAssets")}
                    </p>
                  )}
                  {filtered.map((item, at) => {
                    if (kind === "expression") {
                      return option(item, at, (
                        <>
                          <ExpressionThumb character={character} expression={item.value} size={64} className="aspect-square h-auto w-full rounded-none ring-0" />
                          <span className="line-clamp-2 border-t border-edge px-1 py-0.5 text-center text-sm leading-tight break-words" title={expressionLabel(t, item.value)}>{expressionLabel(t, item.value)}</span>
                        </>
                      ), "overflow-hidden rounded-md border text-left");
                    }
                    if (kind === "act") {
                      return option(item, at, (
                        <>
                          <span className="min-w-0 flex-1 truncate">{actLabel(t, item.value)}</span>
                          <span className="truncate font-mono text-xs text-faint-foreground">{item.value}</span>
                        </>
                      ), "flex h-7 items-center gap-1.5 rounded-md border px-2 text-left text-sm");
                    }
                    return (
                      <div
                        key={item.value}
                        role="option"
                        aria-selected={at === active}
                        data-active={at === active}
                        onMouseEnter={() => setActive(at)}
                        className={cn("flex h-8 items-center gap-2 rounded-md px-1.5", at === active ? "bg-white/[0.08]" : matches(item.value) && "bg-blue/10")}
                      >
                        <AudioButton path={item.path} />
                        <button type="button" onClick={() => pick(item.value)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                          <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{item.value}</span>
                          {matches(item.value) && <Check className="size-3 text-blue" />}
                        </button>
                      </div>
                    );
                  })}
                  {custom && (
                    <button
                      type="button"
                      data-active={active === filtered.length}
                      onMouseEnter={() => setActive(filtered.length)}
                      onClick={() => pick(custom)}
                      className={cn("flex h-7 w-full items-center rounded-md px-2 text-left text-sm text-muted-foreground", columns > 1 && "col-span-full", active === filtered.length ? "bg-white/[0.08] text-foreground" : "hover:bg-white/[0.06]")}
                    >
                      {t("inspector.custom", {value: custom})}
                    </button>
                  )}
                </div>
              </>
            )}
            <p className="px-1 text-xs leading-snug text-faint-foreground">{hint}</p>
          </>
        )}
        <p className="hairline-t px-1 pt-1.5 text-xs text-faint-foreground">{t("extras.keys")}</p>
      </div>
    </FloatingPanel>
  );
}
