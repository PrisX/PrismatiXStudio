import {useEffect, useRef, useState, type KeyboardEvent, type ReactNode} from "react";
import {ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Columns3, ImagePlus} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type Translate} from "@/lib/i18n";
import {paramLabel, story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import {useStoryAssetNames} from "@/lib/project/assets";
import {fileUrl} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {
  builtinRuleNames, positionFraction, stagePositionNames, transitionArguments, transitionFamilies, transitionHolds,
  transitionParts, transitionStyle, type StagePosition, type TransitionDirection, type TransitionFamily,
} from "@/lib/story/staging";
import {ColorInput, DurationInput, Field, NumberInput, SwitchInput} from "@/components/studio/fields";
import {InfoTip} from "@/components/studio/info-tip";
import {Avatar, AssetThumb} from "./media";
import {importRuleImage} from "./rule-import";

// Staging pickers (engine b873de50): where a character stands, as a strip of
// the stage with its nine positions, and how a change appears, as named
// styles each with a small moving picture. The pictures are the editor's own
// sketches (canvas), labelled as a preview: the Player draws the real thing.

// Positions -------------------------------------------------------------------------------------

/** A position's words: 最左 / Far left. */
export function positionLabel(t: Translate<StoryKey>, position: string): string {
  return valueLabel(t, position.toLowerCase());
}

/** A small strip of the stage with the position marked: nine ticks, the one in use tall. */
export function PositionGlyph9({value, className}: {value: string | undefined; className?: string}) {
  const lower = value?.toLowerCase();
  return (
    <span className={cn("inline-flex h-3 items-end gap-[1.5px]", className)} aria-hidden>
      {stagePositionNames.map((position, index) => {
        const offstage = position.startsWith("offstage");
        const on = lower === position;
        return (
          <span
            key={position}
            className={cn("w-[2px] rounded-[1px]", on ? "h-3 bg-current" : offstage ? "h-1 bg-white/10" : "h-1.5 bg-white/25", index === 7 && "order-first")}
          />
        );
      })}
    </span>
  );
}

/** Left to right as they stand: offstage-left first, offstage-right last. */
const stripOrder: readonly StagePosition[] = ["offstage-left", ...stagePositionNames.filter((position) => !position.startsWith("offstage")), "offstage-right"];

/**
 * Where a character stands: the stage as a strip with a slot per position
 * (the character's picture in its slot), and 自動排列 (no position: the
 * engine shares the stage among everyone shown without one).
 */
export function PositionStrip({value, onChange, character, expression, allowAuto = true, shown, extra}: {
  value: string | undefined;
  onChange(value: string | undefined): void;
  character?: string;
  expression?: string;
  allowAuto?: boolean;
  /** What the value reads as, when it is not a position of the strip (a custom command's `%位置` field, as its chip). */
  shown?: ReactNode;
  /** More choices beside 自動排列 (a custom command's position fields). */
  extra?: ReactNode;
}) {
  const t = useT(story);
  const current = value?.toLowerCase();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, at: number) => {
    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(stripOrder.length - 1, at + delta));
    onChange(stripOrder[next]);
    refs.current[next]?.focus();
  };
  return (
    <div className="space-y-1.5">
      <div role="radiogroup" aria-label={paramLabel(t, "position")} className="relative flex h-16 items-stretch overflow-hidden rounded-md border border-edge-strong bg-[linear-gradient(180deg,#2b2e37_0%,#1c1e25_100%)]">
        {/* The floor the characters stand on. */}
        <span className="pointer-events-none absolute inset-x-[7%] bottom-2 h-px bg-white/15" />
        {stripOrder.map((position, at) => {
          const offstage = position.startsWith("offstage");
          const selected = current === position;
          const fraction = positionFraction(position);
          return (
            <button
              key={position}
              ref={(element) => {
                refs.current[at] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={positionLabel(t, position)}
              title={positionLabel(t, position)}
              tabIndex={selected || (current === undefined && position === "center") ? 0 : -1}
              onKeyDown={(event) => move(event, at)}
              onClick={() => onChange(position)}
              className={cn(
                "group/slot absolute top-0 bottom-0 flex -translate-x-1/2 flex-col items-center justify-end pb-1 outline-none",
                offstage ? "w-[7%] bg-black/25" : "w-[11%]",
                "focus-visible:ring-2 focus-visible:ring-blue/60 rounded-[4px]",
              )}
              style={{left: offstage ? (position === "offstage-left" ? "3.5%" : "96.5%") : `${7 + (fraction ?? 0.5) * 86}%`}}
            >
              {selected ? (
                // The character standing there; with none (a command's default position), the slot lit.
                character ? (
                  <span className="flex flex-col items-center">
                    <Avatar name={character} expression={expression} size={30} className="ring-2 ring-blue" />
                  </span>
                ) : <span className="mb-1 h-7 w-2 rounded-full bg-blue shadow-[0_0_0_3px_color-mix(in_oklab,var(--blue)_30%,transparent)]" />
              ) : (
                <span className={cn("mb-1 h-5 w-1.5 rounded-full transition-colors", offstage ? "bg-white/10" : "bg-white/20 group-hover/slot:bg-white/45")} />
              )}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2">
        {allowAuto ? (
          // The explanation beside the button, not inside it (a button holds no other button).
          <span className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={current === undefined}
              onClick={() => onChange(undefined)}
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-md border px-2 text-sm transition-colors",
                current === undefined ? "border-blue bg-blue/10 text-foreground" : "border-edge-strong text-muted-foreground hover:text-foreground",
              )}
            >
              <Columns3 className="size-3.5" strokeWidth={1.75} />
              {t("stage.auto")}
            </button>
            <InfoTip label={t("stage.auto")}>{t("stage.autoHint")}</InfoTip>
            {extra}
          </span>
        ) : extra ? <span className="flex items-center gap-1">{extra}</span> : <span />}
        <span className="min-w-0 truncate text-sm text-muted-foreground">{shown ?? (current ? positionLabel(t, current) : "")}</span>
      </div>
    </div>
  );
}

// Transition pictures -----------------------------------------------------------------------------

const thumbWidth = 96;
const thumbHeight = 54;
/** One cycle: the old picture, the change, the new picture. */
const cycle = {before: 500, change: 1300, after: 700};

function makePicture(kind: "old" | "new"): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = thumbWidth;
  canvas.height = thumbHeight;
  const context = canvas.getContext("2d")!;
  const sky = context.createLinearGradient(0, 0, 0, thumbHeight);
  if (kind === "old") {
    sky.addColorStop(0, "#3d5a8a");
    sky.addColorStop(1, "#1d2840");
    context.fillStyle = sky;
    context.fillRect(0, 0, thumbWidth, thumbHeight);
    context.fillStyle = "#2a3a5c";
    context.beginPath();
    context.moveTo(0, 46);
    context.lineTo(30, 24);
    context.lineTo(52, 40);
    context.lineTo(74, 20);
    context.lineTo(96, 42);
    context.lineTo(96, 54);
    context.lineTo(0, 54);
    context.fill();
  } else {
    sky.addColorStop(0, "#f2b46b");
    sky.addColorStop(1, "#b5543c");
    context.fillStyle = sky;
    context.fillRect(0, 0, thumbWidth, thumbHeight);
    context.fillStyle = "#ffe7a8";
    context.beginPath();
    context.arc(64, 22, 10, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#6e2f2a";
    context.fillRect(0, 40, thumbWidth, 14);
  }
  return canvas;
}

let pictures: {old: HTMLCanvasElement; new: HTMLCanvasElement} | null = null;
const rules = new Map<string, Float32Array | "loading">();

/** A rule image's gray values at thumbnail size (0 dark … 1 light). */
function ruleValues(source: string | undefined): Float32Array | undefined {
  if (!source) return undefined;
  const known = rules.get(source);
  if (known instanceof Float32Array) return known;
  if (known === "loading") return undefined;
  rules.set(source, "loading");
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = thumbWidth;
    canvas.height = thumbHeight;
    const context = canvas.getContext("2d", {willReadFrequently: true})!;
    context.drawImage(image, 0, 0, thumbWidth, thumbHeight);
    const data = context.getImageData(0, 0, thumbWidth, thumbHeight).data;
    const values = new Float32Array(thumbWidth * thumbHeight);
    for (let at = 0; at < values.length; at += 1) values[at] = data[at * 4]! / 255;
    rules.set(source, values);
  };
  image.onerror = () => rules.delete(source);
  image.src = source;
  return undefined;
}

/** The two built-in rules the edge wipes use, made here (a gradient across or down). */
function edgeRule(direction: TransitionDirection): Float32Array {
  const values = new Float32Array(thumbWidth * thumbHeight);
  for (let y = 0; y < thumbHeight; y += 1) {
    for (let x = 0; x < thumbWidth; x += 1) {
      const across = direction === "left" || direction === "right" ? x / (thumbWidth - 1) : y / (thumbHeight - 1);
      // wipe-left and wipe-up are the rule reversed (SDK storyTransitionIr).
      values[y * thumbWidth + x] = direction === "left" || direction === "up" ? 1 - across : across;
    }
  }
  return values;
}

export interface TransitionLook {
  style: string;
  color?: string;
  hold?: number;
  /** A URL of the rule image. */
  rule?: string;
  softness?: number;
  reverse?: boolean;
}

/** Draws the transition at `progress` (0–1) the way the Player's styles look, approximately. */
function drawTransition(context: CanvasRenderingContext2D, look: TransitionLook, progress: number, scratch: ImageData) {
  pictures ??= {old: makePicture("old"), new: makePicture("new")};
  const {old, new: fresh} = pictures;
  const {family, direction} = transitionParts(look.style);
  context.globalAlpha = 1;
  context.clearRect(0, 0, thumbWidth, thumbHeight);
  const eased = progress;
  switch (family) {
    case "none":
      context.drawImage(progress < 0.5 ? old : fresh, 0, 0);
      return;
    case "dissolve":
    case "auto":
      context.drawImage(old, 0, 0);
      context.globalAlpha = eased;
      context.drawImage(fresh, 0, 0);
      return;
    case "fade": {
      // To the colour, a hold on it, and out to the new picture.
      const hold = Math.max(0, Math.min(0.9, look.hold ?? 0));
      const half = (1 - hold) / 2;
      const color = look.color ? `#${look.color.replace(/^#/u, "")}` : "#000000";
      if (progress < half) {
        context.drawImage(old, 0, 0);
        context.globalAlpha = progress / half;
      } else if (progress < half + hold) {
        context.globalAlpha = 1;
      } else {
        context.drawImage(fresh, 0, 0);
        context.globalAlpha = 1 - (progress - half - hold) / half;
      }
      context.fillStyle = color;
      context.fillRect(0, 0, thumbWidth, thumbHeight);
      return;
    }
    case "slide":
    case "push": {
      const dx = direction === "left" ? -1 : direction === "right" ? 1 : 0;
      const dy = direction === "up" ? -1 : direction === "down" ? 1 : 0;
      const ease = 1 - (1 - eased) ** 3;
      if (family === "push") context.drawImage(old, dx * ease * thumbWidth, dy * ease * thumbHeight);
      else context.drawImage(old, 0, 0);
      context.drawImage(fresh, -dx * (1 - ease) * thumbWidth, -dy * (1 - ease) * thumbHeight);
      return;
    }
    case "pixellate": {
      // The old picture breaks into blocks, the new one forms from them.
      const first = progress < 0.5;
      const amount = first ? progress * 2 : (1 - progress) * 2;
      const block = Math.max(1, Math.round(1 + amount * 15));
      const small = document.createElement("canvas");
      small.width = Math.max(1, Math.ceil(thumbWidth / block));
      small.height = Math.max(1, Math.ceil(thumbHeight / block));
      small.getContext("2d")!.drawImage(first ? old : fresh, 0, 0, small.width, small.height);
      context.imageSmoothingEnabled = false;
      context.drawImage(small, 0, 0, small.width * block, small.height * block);
      context.imageSmoothingEnabled = true;
      return;
    }
    case "wipe":
    case "wipe-edge": {
      const values = family === "wipe-edge" ? edgeRule(direction ?? "right") : ruleValues(look.rule);
      if (!values) {
        context.drawImage(old, 0, 0);
        context.globalAlpha = eased;
        context.drawImage(fresh, 0, 0);
        return;
      }
      // The rule shader: the old picture's alpha is (rule + softness - threshold) / softness, dark parts first.
      const softness = Math.max(0.01, look.softness ?? 0.25);
      const threshold = progress * (1 + softness);
      const oldData = old.getContext("2d")!.getImageData(0, 0, thumbWidth, thumbHeight).data;
      const newData = fresh.getContext("2d")!.getImageData(0, 0, thumbWidth, thumbHeight).data;
      const out = scratch.data;
      for (let at = 0; at < values.length; at += 1) {
        const rule = look.reverse ? 1 - values[at]! : values[at]!;
        const alpha = Math.max(0, Math.min(1, (rule + softness - threshold) / softness));
        for (let channel = 0; channel < 3; channel += 1) {
          out[at * 4 + channel] = oldData[at * 4 + channel]! * alpha + newData[at * 4 + channel]! * (1 - alpha);
        }
        out[at * 4 + 3] = 255;
      }
      context.putImageData(scratch, 0, 0);
      return;
    }
  }
}

// One animation loop for every thumbnail on screen.
const painters = new Set<(now: number) => void>();
let frame = 0;
function loop(now: number) {
  for (const paint of painters) paint(now);
  frame = painters.size > 0 ? requestAnimationFrame(loop) : 0;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** A small moving picture of a transition: the editor's sketch, labelled as a preview where it is shown big. */
export function TransitionThumb({look, className, still}: {look: TransitionLook; className?: string; still?: boolean}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d", {willReadFrequently: true});
    if (!canvas || !context) return;
    const scratch = context.createImageData(thumbWidth, thumbHeight);
    const total = cycle.before + cycle.change + cycle.after;
    const offset = Math.random() * 200;
    if (still || reducedMotion()) {
      // Reduced motion: the middle of the change, standing still.
      drawTransition(context, lookRef.current, 0.5, scratch);
      const timer = window.setInterval(() => drawTransition(context, lookRef.current, 0.5, scratch), 400);
      return () => window.clearInterval(timer);
    }
    const paint = (now: number) => {
      const at = (now + offset) % total;
      const progress = at < cycle.before ? 0 : at < cycle.before + cycle.change ? (at - cycle.before) / cycle.change : 1;
      drawTransition(context, lookRef.current, progress, scratch);
    };
    painters.add(paint);
    if (frame === 0) frame = requestAnimationFrame(loop);
    return () => {
      painters.delete(paint);
    };
  }, [still]);
  return <canvas ref={ref} width={thumbWidth} height={thumbHeight} className={cn("block aspect-video rounded-[4px] ring-1 ring-white/10", className)} aria-hidden />;
}

/** A rule image's URL: the Player's own (copied into the Studio) or the project's file. */
export function useRuleUrl(): (name: string | undefined) => string | undefined {
  const assets = useStoryAssetNames("rule");
  return (name) => {
    if (!name) return undefined;
    if ((builtinRuleNames as readonly string[]).includes(name)) return `/rules/${name}.png`;
    const found = assets.find((asset) => asset.name === name || asset.rel === name);
    return found ? fileUrl(found.path) : undefined;
  };
}


// Transition field --------------------------------------------------------------------------------

/**
 * A style's words: 向左推移 / Push left, from the engine's catalog (engine
 * f25faca6 names all 17 styles). `none` and `auto`, which are not styles of
 * their own, keep the Studio's words.
 */
export function transitionLabel(t: Translate<StoryKey>, style: string | undefined): string {
  const shown = style ?? "dissolve";
  if (shown === "none" || shown === "auto") return t(`tr.family.${shown}`);
  return valueLabel(t, shown, "transition", "style");
}

/** A family in the picker: a style's own words where the family is one style; slide, push and wipe-edge (four directions each) the Studio's. */
function familyLabel(t: Translate<StoryKey>, family: TransitionFamily): string {
  return family === "slide" || family === "push" || family === "wipe-edge" || family === "none" || family === "auto"
    ? t(`tr.family.${family}`) : transitionLabel(t, family);
}

const directions: {value: TransitionDirection; icon: typeof ArrowLeft}[] = [
  {value: "left", icon: ArrowLeft}, {value: "right", icon: ArrowRight}, {value: "up", icon: ArrowUp}, {value: "down", icon: ArrowDown},
];

export interface TransitionValues {
  style?: string;
  duration?: string;
  color?: string;
  hold?: string;
  rule?: string;
  softness?: string;
  reverse?: string;
}

/**
 * How a change appears: a tile per style (each with its moving picture),
 * the direction for slides, pushes and edge wipes, the time, and what the
 * style takes (colour and hold for a fade; the rule image, softness and
 * reverse for a wipe). `onChange` gets every argument to write at once (one
 * undo step), with the ones the new style does not take removed.
 */
export function TransitionField({values, onChange, allowAuto, defaultStyle, defaultDuration, sceneDefault, stylesOnly}: {
  values: TransitionValues;
  onChange(changes: Partial<Record<keyof TransitionValues, string | undefined>>): void;
  allowAuto?: boolean;
  /** What the engine does when the style is left out. */
  defaultStyle: string;
  defaultDuration?: string;
  /** The scene's [transition.default] a [bg] without a style uses. */
  sceneDefault?: string;
  /** Only the style (a custom command's transition parameter). */
  stylesOnly?: boolean;
}) {
  const t = useT(story);
  const ruleUrl = useRuleUrl();
  const shown = values.style ?? sceneDefault ?? defaultStyle;
  const {family, direction} = transitionParts(shown);
  const [lastDirection, setLastDirection] = useState<TransitionDirection>(direction ?? "left");
  const takes = transitionArguments(shown);
  const families: TransitionFamily[] = [...transitionFamilies, ...(allowAuto ? ["auto" as const] : [])];
  const pick = (next: string | undefined) => {
    const kept = transitionArguments(next ?? sceneDefault ?? defaultStyle);
    const changes: Partial<Record<keyof TransitionValues, string | undefined>> = {style: next};
    for (const name of ["color", "hold", "rule", "softness", "reverse"] as const) if (!kept.includes(name) && values[name] !== undefined) changes[name] = undefined;
    // A rule wipe needs a rule image: the softest built-in one to start.
    if (!stylesOnly && transitionParts(next).family === "wipe" && values.rule === undefined) changes.rule = "iris";
    onChange(changes);
  };
  const look = (style: string): TransitionLook => ({
    style,
    color: values.color,
    rule: ruleUrl(values.rule ?? "iris"),
    softness: values.softness !== undefined ? Number(values.softness) : undefined,
    reverse: values.reverse === "true",
  });
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={paramLabel(t, "transition")}>
        {families.map((item) => {
          const style = transitionStyle(item, item === family && direction ? direction : lastDirection);
          const selected = item === family;
          return (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => pick(item === "dissolve" && defaultStyle === "dissolve" && !sceneDefault ? undefined : style)}
              className={cn("overflow-hidden rounded-md border p-1 text-left transition-colors",
                selected ? "border-blue bg-blue/10" : "border-edge-strong hover:border-edge-hover")}
            >
              <TransitionThumb look={look(style)} className="w-full" />
              <span className="mt-1 block truncate text-sm text-foreground/90">{familyLabel(t, item)}</span>
            </button>
          );
        })}
      </div>
      <p className="flex items-center gap-1 text-sm text-muted-foreground">
        {t("tr.preview")}
        <InfoTip>{t("tr.previewHint")}</InfoTip>
        {transitionHolds(shown) && <span className="ml-auto rounded-[5px] bg-white/[0.06] px-1.5 text-sm text-muted-foreground">{t("tr.holds")}</span>}
      </p>
      {direction && (
        <Field label={t("tr.direction")}>
          <span className="flex gap-1" role="radiogroup" aria-label={t("tr.direction")}>
            {directions.map(({value, icon: Icon}) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={direction === value}
                aria-label={t(`tr.dir.${value}` as StoryKey)}
                title={t(`tr.dir.${value}` as StoryKey)}
                onClick={() => {
                  setLastDirection(value);
                  pick(transitionStyle(family, value));
                }}
                className={cn("flex size-7 items-center justify-center rounded-md border",
                  direction === value ? "border-blue bg-blue/10 text-foreground" : "border-edge-strong text-muted-foreground hover:text-foreground")}
              >
                <Icon className="size-3.5" strokeWidth={2} />
              </button>
            ))}
          </span>
        </Field>
      )}
      {!stylesOnly && family !== "none" && (
        <Field label={paramLabel(t, "duration")} stacked onReset={values.duration !== undefined ? () => onChange({duration: undefined}) : undefined}>
          <DurationInput value={values.duration} onCommit={(value) => onChange({duration: value})} presets={[300, 500, 1000, 2000]} placeholder={defaultDuration ?? "500ms"} />
        </Field>
      )}
      {!stylesOnly && takes.includes("color") && (
        <Field label={paramLabel(t, "color")} onReset={values.color !== undefined ? () => onChange({color: undefined}) : undefined}>
          <ColorInput value={values.color} onCommit={(value) => onChange({color: value?.replace(/^#/u, "")})} placeholder="000000" swatches={["#000000", "#FFFFFF"]} />
        </Field>
      )}
      {!stylesOnly && takes.includes("hold") && (
        <Field label={paramLabel(t, "hold")} onReset={values.hold !== undefined ? () => onChange({hold: undefined}) : undefined}>
          <DurationInput value={values.hold} onCommit={(value) => onChange({hold: value})} presets={[0, 200, 500]} />
        </Field>
      )}
      {!stylesOnly && takes.includes("rule") && (
        <Field label={paramLabel(t, "rule")} stacked>
          <RulePicker value={values.rule} onChange={(value) => onChange({rule: value})} />
        </Field>
      )}
      {!stylesOnly && takes.includes("softness") && (
        <Field label={paramLabel(t, "softness")} onReset={values.softness !== undefined ? () => onChange({softness: undefined}) : undefined}>
          <NumberInput value={values.softness !== undefined ? Number(values.softness) : undefined} min={0} max={1} step={0.05} placeholder="0.25"
            onCommit={(value) => onChange({softness: value === undefined ? undefined : String(Math.max(0, Math.min(1, Math.round(value * 100) / 100)))})} />
        </Field>
      )}
      {!stylesOnly && takes.includes("reverse") && (
        <Field label={paramLabel(t, "reverse")}>
          <SwitchInput value={values.reverse === "true"} onCommit={(value) => onChange({reverse: value ? "true" : undefined})} />
        </Field>
      )}
    </div>
  );
}

/** The rule images: the seven the Player carries, the project's own, and one more from a picture. */
export function RulePicker({value, onChange}: {value: string | undefined; onChange(value: string | undefined): void}) {
  const t = useT(story);
  // The project's own rules: the pictures under storyAssets.rule (any other picture is not a rule).
  const ruleRoots = useProject((state) => state.manifest?.storyAssets?.rule);
  const roots = (ruleRoots ?? []).map((root) => `${root.replace(/\/+$/u, "")}/`);
  const own = useStoryAssetNames("rule").filter((asset) => roots.some((root) => asset.rel.startsWith(root)));
  const [busy, setBusy] = useState(false);
  const tile = (name: string, picture: ReactNode, label: string) => (
    <button
      key={name}
      type="button"
      role="radio"
      aria-checked={value === name}
      title={label}
      onClick={() => onChange(name)}
      className={cn("overflow-hidden rounded-md border p-0.5 text-left", value === name ? "border-blue bg-blue/10" : "border-edge-strong hover:border-edge-hover")}
    >
      {picture}
      <span className="block truncate px-0.5 text-sm text-muted-foreground">{label}</span>
    </button>
  );
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label={paramLabel(t, "rule")}>
        {builtinRuleNames.map((name) => tile(name, <img src={`/rules/${name}.png`} alt="" draggable={false} className="block aspect-video w-full rounded-[3px] object-cover" />, t(`rule.${name}` as StoryKey)))}
        {own.filter((asset) => !(builtinRuleNames as readonly string[]).includes(asset.name)).map((asset) =>
          tile(asset.name, <AssetThumb category="rule" name={asset.name} className="aspect-video h-auto w-full" />, asset.name))}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const name = await importRuleImage();
            if (name) onChange(name);
          } finally {
            setBusy(false);
          }
        }}
        className="flex h-7 items-center gap-1.5 rounded-md border border-dashed border-edge-strong px-2 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
      >
        <ImagePlus className="size-3.5" strokeWidth={1.75} />
        {t("tr.addRule")}
      </button>
    </div>
  );
}
