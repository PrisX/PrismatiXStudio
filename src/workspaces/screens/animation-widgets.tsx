import {useEffect, useState} from "react";
import {Pause, Volume2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useProject} from "@/lib/project/store";
import type {JsonValue} from "@/lib/screens/model";
import {easeOut, eases, showPose, soundSpec, transitionSpec, type Ease} from "@/lib/screens/motion";
import {NumberInput, Picker, type PickerOption} from "@/components/studio/fields";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {togglePreview, stopPreview} from "@/workspaces/story/media";
import type {Preset} from "./animation-presets";
import {useProjectFiles} from "./fields";

// Small animated pictures of what the Player does: ease curves with a dot
// riding them, and preset thumbnails, both drawn from lib/screens/motion.ts.

// One animation frame clock for every picture on screen.
const ticks = new Set<(now: number) => void>();
let frame = 0;
function loop(now: number) {
  for (const tick of ticks) tick(now);
  frame = ticks.size > 0 ? requestAnimationFrame(loop) : 0;
}

/** Seconds since the component mounted, advancing every frame (30fps is plenty here). */
export function useClock(running = true): number {
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!running) return;
    const started = performance.now();
    let last = 0;
    const tick = (now: number) => {
      if (now - last < 33) return;
      last = now;
      setTime((now - started) / 1000);
    };
    ticks.add(tick);
    if (!frame) frame = requestAnimationFrame(loop);
    return () => {
      ticks.delete(tick);
    };
  }, [running]);
  return time;
}

const curveSamples = 32;

function curvePath(curve: (t: number) => number, width: number, height: number, top: number, bottom: number): string {
  const y = (value: number) => height - ((value - bottom) / (top - bottom)) * height;
  return Array.from({length: curveSamples + 1}, (_, index) => {
    const t = index / curveSamples;
    return `${index === 0 ? "M" : "L"}${(t * width).toFixed(2)},${y(curve(t)).toFixed(2)}`;
  }).join(" ");
}

/** A curve of the Runtime's ease (or any `curve`) with a dot riding it. */
export function EaseCurve({ease = "quad", curve, active, size = 40}: {ease?: Ease; curve?: (t: number) => number; active?: boolean; size?: number}) {
  const at = curve ?? ((t: number) => easeOut(ease, t));
  const time = useClock();
  const width = size;
  const height = Math.round(size * 0.62);
  // Room for back's overshoot above 1.
  const top = 1.15;
  const bottom = -0.08;
  const cycle = 1.4;
  const t = Math.min(1, (time % cycle) / 1);
  const y = height - ((at(t) - bottom) / (top - bottom)) * height;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible" aria-hidden>
      <line x1={0} x2={width} y1={height - ((1 - bottom) / (top - bottom)) * height} y2={height - ((1 - bottom) / (top - bottom)) * height} stroke="currentColor" strokeOpacity={0.12} strokeDasharray="2 2" />
      <path d={curvePath(at, width, height, top, bottom)} fill="none" stroke="currentColor" strokeOpacity={active ? 0.9 : 0.5} strokeWidth={1.5} />
      <circle cx={t * width} cy={y} r={2.6} fill={active ? "var(--blue)" : "currentColor"} />
    </svg>
  );
}

/** The four curves the Player supports, to pick one. */
export function EasePicker({value, onChange}: {value: Ease; onChange(value: Ease): void}) {
  const t = useT(screens);
  return (
    <div role="radiogroup" aria-label={t("motion.ease")} className="grid grid-cols-4 gap-1">
      {eases.map((ease) => (
        <Tooltip key={ease}>
          <TooltipTrigger asChild>
            <button
              type="button"
              role="radio"
              aria-checked={value === ease}
              onClick={() => onChange(ease)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-md border px-1 pt-1.5 pb-1 text-muted-foreground transition-colors",
                value === ease ? "border-blue/50 bg-blue/10 text-foreground" : "border-edge hover:border-edge-strong hover:text-foreground",
              )}
            >
              <EaseCurve ease={ease} active={value === ease} />
              <span className="text-2xs">{t(`transition.ease.${ease}`)}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-56">{t(`motion.ease.${ease}.hint`)}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** A tiny screen with a card playing a preset, over and over. */
export function PresetThumbnail({preset, playing}: {preset: Preset; playing: boolean}) {
  const time = useClock(playing);
  const spec = transitionSpec(preset.show as JsonValue, "show");
  if (!spec) return null;
  // Offsets shrink to the thumbnail; timing stays real.
  const scaled = {...spec, offset: [spec.offset[0] * 0.2, spec.offset[1] * 0.2] as [number, number]};
  const wait = 0.25;
  const cards = preset.cascade ? [0, 1, 2] : [0];
  const cycle = wait + spec.seconds + (preset.cascade ?? 0) * (cards.length - 1) + 0.9;
  const local = playing ? (time % cycle) - wait : cycle;
  return (
    <div className="relative h-9 w-full overflow-hidden rounded-[5px] bg-white/[0.03] ring-1 ring-white/[0.06] ring-inset">
      {cards.map((index) => {
        const pose = showPose(scaled, local - index * (preset.cascade ?? 0));
        const height = preset.cascade ? 6 : 16;
        const top = preset.cascade ? 7 + index * 8 : 10;
        const inset = pose.wipe === "left" ? `inset(0 ${(1 - pose.reveal) * 100}% 0 0)` : pose.wipe === "right" ? `inset(0 0 0 ${(1 - pose.reveal) * 100}%)`
          : pose.wipe === "up" ? `inset(0 0 ${(1 - pose.reveal) * 100}% 0)` : pose.wipe === "down" ? `inset(${(1 - pose.reveal) * 100}% 0 0 0)` : undefined;
        return (
          <span
            key={index}
            className="absolute left-1/2 rounded-[3px] bg-foreground/80"
            style={{
              top, height, width: preset.cascade ? 30 : 26, marginLeft: preset.cascade ? -15 : -13,
              opacity: pose.hidden ? 0 : pose.alpha,
              transform: `translate(${pose.dx}px, ${pose.dy}px) scale(${pose.grow})`,
              clipPath: inset,
            }}
          />
        );
      })}
    </div>
  );
}

// Sounds ------------------------------------------------------------------------------

export interface SoundValue {
  path?: string;
  variants?: string[];
  volume?: number;
  delay?: number;
}

export function soundValue(value: JsonValue | undefined): SoundValue | undefined {
  const spec = soundSpec(value);
  if (!spec) return undefined;
  return {path: spec.path, variants: spec.variants, volume: spec.volume, delay: spec.delay};
}

/** The prop for a sound: a bare path when nothing else is set. */
export function soundProp(value: SoundValue | undefined): JsonValue | undefined {
  if (!value || (!value.path && !value.variants?.length)) return undefined;
  const volume = value.volume !== undefined && value.volume !== 1 ? value.volume : undefined;
  const delay = value.delay ? value.delay : undefined;
  if (!value.variants?.length && volume === undefined && delay === undefined) return value.path;
  const result: Record<string, JsonValue> = {};
  if (value.path) result.path = value.path;
  if (value.variants?.length) result.variants = value.variants;
  if (volume !== undefined) result.volume = volume;
  if (delay !== undefined) result.delay = delay;
  return result;
}

/** A sound file of the project, with a button to hear it, its volume and (for showing) its delay. */
export function SoundField({value, onCommit, withDelay, delayLabel}: {
  value: SoundValue | undefined;
  onCommit(value: SoundValue | undefined): void;
  withDelay?: boolean;
  delayLabel?: string;
}) {
  const t = useT(screens);
  const root = useProject((state) => state.root) ?? "";
  const files = useProjectFiles("audio");
  const options: PickerOption[] = files.map((path) => ({value: path, label: path.split("/").pop() ?? path, detail: path.split("/").slice(0, -1).join("/"), keywords: path}));
  const [playing, setPlaying] = useState(false);
  const audition = value?.variants?.[0] ?? value?.path;
  useEffect(() => () => {
    if (playing) stopPreview();
  }, [playing]);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <Picker
          className="min-w-0 flex-1"
          value={value?.path}
          options={options}
          allowCustom
          emptyLabel={t("motion.sound.none")}
          placeholder={t("motion.sound.choose")}
          onCommit={(path) => onCommit(path ? {...value, path} : value?.variants?.length ? {...value, path: undefined} : undefined)}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              disabled={!audition}
              aria-label={t("motion.sound.listen")}
              onClick={() => {
                if (!audition) return;
                togglePreview(`${root}/${audition}`);
                setPlaying((current) => !current);
                window.setTimeout(() => setPlaying(false), 4000);
              }}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground disabled:opacity-35"
            >
              {playing ? <Pause className="size-3.5" strokeWidth={1.75} /> : <Volume2 className="size-3.5" strokeWidth={1.75} />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("motion.sound.listen")}</TooltipContent>
        </Tooltip>
      </div>
      {value && (
        <div className={cn("grid gap-1.5", withDelay ? "grid-cols-2" : "grid-cols-1")}>
          <NumberInput value={value.volume === undefined ? undefined : Math.round(value.volume * 100)} placeholder="100" unit="%" min={0} max={100} step={5}
            onCommit={(next) => onCommit({...value, volume: next === undefined ? undefined : next / 100})} />
          {withDelay && (
            <NumberInput value={value.delay || undefined} placeholder="0" unit={delayLabel ?? t("animation.delay")} min={0} max={10} step={0.05}
              onCommit={(next) => onCommit({...value, delay: next || undefined})} />
          )}
        </div>
      )}
      {value?.variants && value.variants.length > 0 && (
        <p className="text-2xs text-faint-foreground">{t("motion.sound.variants", {count: value.variants.length})}</p>
      )}
    </div>
  );
}
