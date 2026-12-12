import {useRef, useState, type KeyboardEvent, type ReactNode} from "react";
import {Ban, CloudRain, Flame, Flower2, Snowflake, Sparkles, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story, valueLabel} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {Slider} from "@/components/ui/slider";
import {MaskLayer, ToneLayers, toneFilter, toneLook} from "@/components/stage/dressing";

// Pickers for the stage dressing (engine 923dc056): a tone or a mask as a
// small picture of a scene with it applied (the same drawing as the stage
// sketch), particles as icons, a caption's place as a 3×3 grid, amounts and
// the wind as sliders. Nothing to type.

/** The icon for a particle kind ("none" clears). */
export const particleIcons: Record<string, LucideIcon> = {snow: Snowflake, rain: CloudRain, petals: Flower2, dust: Sparkles, embers: Flame, none: Ban};

/** A tiny scene to show a tone or a mask on: sky, sun, hills and a figure. */
function MiniScene() {
  return (
    <>
      <span className="absolute inset-0 bg-[linear-gradient(180deg,#78a9de_0%,#bcd6ee_58%,#e9e1c9_100%)]" />
      <span className="absolute top-[16%] right-[18%] size-[22%] rounded-full bg-[#fff3c4]" style={{aspectRatio: "1"}} />
      <span className="absolute inset-x-0 bottom-0 h-[34%] rounded-t-[60%_100%] bg-[#5f8a5a]" />
      <span className="absolute bottom-[8%] left-[30%] h-[52%] w-[12%] rounded-t-full bg-[#2f3442]" />
    </>
  );
}

/** A small picture of the scene with a tone (`look` or a colour) or a mask on it. */
export function DressingSwatch({kind, value, color, className}: {kind: "tone" | "mask"; value?: string; color?: string; className?: string}) {
  const gpu = useProject((state) => state.manifest?.graphicsTier === "gpu-effects");
  const none = value === "none" || (value === undefined && color === undefined);
  const look = kind === "tone" && !none ? toneLook({look: value, color, amount: 1}, gpu) : undefined;
  return (
    <span className={cn("relative isolate block aspect-video overflow-hidden rounded-[4px] ring-1 ring-white/10", className)} aria-hidden>
      <span className="absolute inset-0" style={{filter: toneFilter(look)}}><MiniScene /></span>
      {look && <ToneLayers look={look} />}
      {kind === "mask" && !none && value !== undefined && <MaskLayer mask={{kind: value, amount: 1}} width={160} height={90} />}
      {none && <span className="absolute inset-0 flex items-center justify-center"><Ban className="size-3.5 text-black/45" strokeWidth={2} /></span>}
    </span>
  );
}

/** Keys move through a row of radio tiles (arrows), as a radio group does. */
function useRovingKeys(count: number, columns: number, onPick: (at: number) => void) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent, at: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : event.key === "ArrowDown" ? columns : event.key === "ArrowUp" ? -columns : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(count - 1, at + step));
    onPick(next);
    refs.current[next]?.focus();
  };
  return {refs, onKeyDown};
}

/**
 * A look picker: a tile per value with its picture (a tone's or a mask's
 * swatch, a particle kind's icon) and its name. Picking the current one
 * again leaves it as written.
 */
export function LookPicker({look, values, value, placeholder, onChange, command, param, label}: {
  look: "tone" | "mask" | "particles";
  values: readonly string[];
  value: string | undefined;
  placeholder?: string;
  onChange(value: string | undefined): void;
  command?: string;
  param?: string;
  label?: string;
}) {
  const t = useT(story);
  const shown = value ?? placeholder;
  const columns = look === "particles" ? 3 : 3;
  const {refs, onKeyDown} = useRovingKeys(values.length, columns, (at) => onChange(values[at]));
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1.5">
      {values.map((item, at) => {
        const selected = shown === item;
        const Icon = particleIcons[item];
        return (
          <button
            key={item}
            ref={(element) => {
              refs.current[at] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (shown === undefined && at === 0) ? 0 : -1}
            title={item}
            onKeyDown={(event) => onKeyDown(event, at)}
            onClick={() => onChange(item)}
            className={cn(
              "overflow-hidden rounded-md border p-1 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue/60",
              selected ? "border-blue bg-blue/10" : "border-edge-strong hover:border-edge-hover",
            )}
          >
            {look === "particles" ? (
              <span className={cn("flex aspect-video items-center justify-center rounded-[4px] bg-[linear-gradient(180deg,#1d2433,#2a3346)]", item === "none" && "bg-white/[0.04]")}>
                {Icon && <Icon className={cn("size-4", item === "none" ? "text-faint-foreground" : "text-white/85")} strokeWidth={1.75} />}
              </span>
            ) : (
              <DressingSwatch kind={look} value={item} className="w-full" />
            )}
            <span className="mt-1 block truncate text-sm text-foreground/90">{valueLabel(t, item, command, param)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Where a caption stands: the screen as a 3×3 grid (the two middle sides are not places). */
const placeGrid: (string | null)[] = ["top-left", "top", "top-right", null, "center", null, "bottom-left", "bottom", "bottom-right"];

export function PlacePicker({value, placeholder, onChange, label}: {value: string | undefined; placeholder?: string; onChange(value: string | undefined): void; label?: string}) {
  const t = useT(story);
  const shown = value ?? placeholder;
  const places = placeGrid.filter((place): place is string => place !== null);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const move = (event: KeyboardEvent, place: string) => {
    const at = placeGrid.indexOf(place);
    const row = Math.floor(at / 3);
    const column = at % 3;
    const delta = event.key === "ArrowRight" ? [0, 1] : event.key === "ArrowLeft" ? [0, -1] : event.key === "ArrowDown" ? [1, 0] : event.key === "ArrowUp" ? [-1, 0] : null;
    if (!delta) return;
    event.preventDefault();
    // Step over the cells that are not places.
    for (let r = row + delta[0]!, c = column + delta[1]!; r >= 0 && r < 3 && c >= 0 && c < 3; r += delta[0]!, c += delta[1]!) {
      const next = placeGrid[r * 3 + c];
      if (next) {
        onChange(next);
        refs.current[next]?.focus();
        return;
      }
    }
  };
  return (
    <div className="flex items-center gap-2.5">
      <div role="radiogroup" aria-label={label} className="grid aspect-video w-28 shrink-0 grid-cols-3 grid-rows-3 gap-0.5 rounded-md border border-edge-strong bg-[linear-gradient(180deg,#2b2e37,#1c1e25)] p-0.5">
        {placeGrid.map((place, at) => place === null ? <span key={at} /> : (
          <button
            key={place}
            ref={(element) => {
              refs.current[place] = element;
            }}
            type="button"
            role="radio"
            aria-checked={shown === place}
            aria-label={valueLabel(t, place)}
            title={valueLabel(t, place)}
            tabIndex={shown === place || (shown === undefined && place === places[0]) ? 0 : -1}
            onKeyDown={(event) => move(event, place)}
            onClick={() => onChange(place)}
            className={cn("flex items-center justify-center rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-blue/60",
              shown === place ? "bg-blue/25" : "hover:bg-white/10")}
          >
            <span className={cn("h-1 w-3 rounded-full", shown === place ? "bg-blue" : "bg-white/30")} />
          </button>
        ))}
      </div>
      <span className="min-w-0 truncate text-sm text-muted-foreground">{shown ? valueLabel(t, shown) : ""}</span>
    </div>
  );
}

/** A bounded amount as a slider, with its value beside it; the default shows when nothing is written. */
export function SliderInput({value, placeholder, min, max, step, onChange, start, end, label}: {
  value: number | undefined;
  placeholder?: string;
  min: number;
  max: number;
  step: number;
  onChange(value: number): void;
  /** Words or icons at the two ends (the wind's ← and →). */
  start?: ReactNode;
  end?: ReactNode;
  label?: string;
}) {
  const fallback = placeholder !== undefined && Number.isFinite(Number(placeholder)) ? Number(placeholder) : min;
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? value ?? fallback;
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return (
    <span className="flex min-w-0 items-center gap-2">
      {start && <span className="shrink-0 text-faint-foreground">{start}</span>}
      <Slider
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={[shown]}
        onValueChange={([next]) => setDragging(next ?? shown)}
        onValueCommit={([next]) => {
          setDragging(null);
          if (next !== undefined) onChange(Number(next.toFixed(decimals)));
        }}
        className="min-w-0 flex-1"
      />
      {end && <span className="shrink-0 text-faint-foreground">{end}</span>}
      <span className={cn("w-9 shrink-0 text-right font-mono text-xs tabular-nums", value === undefined && dragging === null ? "text-faint-foreground" : "text-foreground")}>
        {shown.toFixed(decimals)}
      </span>
    </span>
  );
}
