import * as React from "react";
import {Check, ChevronDown, Copy, ImageOff, Pause, Play, RotateCcw, TextCursorInput} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {motion} from "@/lib/i18n/messages/motion";
import {fileUrl} from "@/lib/host/bridge";
import {fileKind} from "@/lib/project/assets";
import {basename, useProject} from "@/lib/project/store";
import {copyText} from "@/lib/motion/client";
import {insertAtStoryCursor} from "@/lib/story/insert";
import {useStoryCursor} from "@/lib/story/cursor";
import {ease, engineEaseNames} from "@/lib/motion/easing";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {IconButton} from "@/components/studio/primitives";
import {inputClass, Picker} from "@/components/studio/fields";
import {useElementSize} from "@/components/stage/StageView";

// Pieces every Motion section shares: the Story line bar, image pickers with
// thumbnails, a stage frame at game resolution, a preview clock and scrubber,
// and small curve plots.

export function useMotionT() {
  return useT(motion);
}

export function useResolution() {
  const manifest = useProject((state) => state.manifest);
  return {width: manifest?.resolution?.width ?? 1920, height: manifest?.resolution?.height ?? 1080};
}

/** A Story line ready to paste, with a copy button. */
export function StoryLine({line, hint, className, extra}: {line: string; hint?: React.ReactNode; className?: string; extra?: React.ReactNode}) {
  const lineText = line;
  const t = useMotionT();
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    if (await copyText(line)) {
      setCopied(true);
      toast.success(t("copy.done"), {description: t("copy.hint")});
      setTimeout(() => setCopied(false), 1400);
    }
  };
  const at = useStoryCursor((state) => state.at);
  const insert = async () => {
    const line = await insertAtStoryCursor(lineText.split(/\r?\n/u));
    if (line !== null && at) toast.success(t("copy.inserted", {at: `${at.split(":")[0]}:${line}`}));
  };
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <code className="well selectable flex h-8 min-w-0 flex-1 items-center overflow-x-auto rounded-md px-2.5 font-mono text-xs whitespace-nowrap text-cat-effect">
        {line}
      </code>
      {extra}
      <IconButton
        icon={TextCursorInput}
        label={at ? `${t("copy.insert")} · ${at}` : t("copy.noCursor")}
        disabled={!at}
        size="md"
        onClick={() => void insert()}
      />
      <button
        type="button"
        onClick={() => void copy()}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
      >
        {copied ? <Check className="size-3.5" strokeWidth={1.75} /> : <Copy className="size-3.5" strokeWidth={1.75} />}
        {t("copy.line")}
      </button>
      {hint && <span className="hidden text-xs text-faint-foreground xl:inline">{hint}</span>}
    </div>
  );
}

export function Thumb({path, className, contain}: {path: string | undefined; className?: string; contain?: boolean}) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [path]);
  return (
    <span className={cn("checker relative flex shrink-0 items-center justify-center overflow-hidden rounded-[5px] ring-1 ring-white/10", className)}>
      {path && !failed ? (
        <img
          src={fileUrl(path)}
          alt=""
          draggable={false}
          loading="lazy"
          onError={() => setFailed(true)}
          className={cn("size-full", contain ? "object-contain" : "object-cover")}
        />
      ) : (
        <ImageOff className="size-3 text-faint-foreground" strokeWidth={1.75} />
      )}
    </span>
  );
}

export interface ImageOption {
  /** What gets written (a project-relative path or a Story short name). */
  value: string;
  /** Absolute path for the thumbnail. */
  path: string;
  label?: string;
}

/** Project images as project-relative paths. */
export function useProjectImages(): ImageOption[] {
  const files = useProject((state) => state.files);
  const rel = useProject((state) => state.rel);
  return React.useMemo(
    () => files
      .filter((file) => file.kind === "file" && fileKind(file.path) === "image" && !file.path.includes("/.prismatix"))
      .map((file) => ({value: rel(file.path), path: file.path}))
      .sort((a, b) => a.value.localeCompare(b.value)),
    [files, rel],
  );
}

export function useProjectAudio(): ImageOption[] {
  const files = useProject((state) => state.files);
  const rel = useProject((state) => state.rel);
  return React.useMemo(
    () => files
      .filter((file) => file.kind === "file" && fileKind(file.path) === "audio" && !file.path.includes("/.prismatix"))
      .map((file) => ({value: rel(file.path), path: file.path}))
      .sort((a, b) => a.value.localeCompare(b.value)),
    [files, rel],
  );
}

/** A searchable grid of image thumbnails. */
export function ImagePicker({value, options, onCommit, placeholder, allowNone, className}: {
  value: string | undefined;
  options: ImageOption[];
  onCommit(value: string | undefined): void;
  placeholder?: string;
  allowNone?: boolean;
  className?: string;
}) {
  const t = useMotionT();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const selected = options.find((option) => option.value === value);
  const lowered = query.trim().toLowerCase();
  const filtered = lowered ? options.filter((option) => `${option.value} ${option.label ?? ""}`.toLowerCase().includes(lowered)) : options;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={cn(inputClass, "flex h-8 items-center gap-2 text-left", className)}>
          <Thumb path={selected?.path} className="size-6" />
          <span className={cn("min-w-0 flex-1 truncate", !value && "text-faint-foreground")}>
            {selected?.label ?? (value ? basename(value) : placeholder ?? t("image.choose"))}
          </span>
          <ChevronDown className="size-3 shrink-0 text-faint-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[21.25rem] p-2">
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("image.search")}
          className="mb-2 h-7 w-full rounded-md bg-white/[0.05] px-2 text-sm outline-none placeholder:text-faint-foreground"
        />
        <div className="grid max-h-80 grid-cols-3 gap-1.5 overflow-y-auto pr-0.5">
          {allowNone && (
            <button
              type="button"
              onClick={() => {
                onCommit(undefined);
                setOpen(false);
              }}
              className={cn("flex aspect-[4/3] flex-col items-center justify-center gap-1 rounded-md text-sm text-muted-foreground ring-1 ring-white/10 hover:bg-white/[0.06]",
                !value && "ring-blue")}
            >
              {t("image.none")}
            </button>
          )}
          {filtered.map((option) => (
            <button
              key={option.value}
              type="button"
              title={option.value}
              onClick={() => {
                onCommit(option.value);
                setOpen(false);
              }}
              className={cn("group flex min-w-0 flex-col gap-1 rounded-md p-1 text-left hover:bg-white/[0.06]", option.value === value && "bg-blue/15")}
            >
              <Thumb path={option.path} contain className={cn("aspect-[4/3] w-full", option.value === value && "ring-blue/70")} />
              <span className="truncate text-sm text-muted-foreground group-hover:text-foreground">{option.label ?? basename(option.value)}</span>
            </button>
          ))}
        </div>
        {filtered.length === 0 && <p className="py-6 text-center text-xs text-faint-foreground">{t("image.empty")}</p>}
      </PopoverContent>
    </Popover>
  );
}

/** Children are laid out in game pixels; the frame scales them to fit. */
export function StageFrame({width, height, children, className, background = "bg-black", overlay}: {
  width: number;
  height: number;
  children: React.ReactNode;
  className?: string;
  background?: string;
  overlay?: React.ReactNode;
}) {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const scale = size.width > 0 ? Math.min(size.width / width, size.height / height) : 0;
  return (
    <div ref={ref} className={cn("relative flex min-h-0 items-center justify-center overflow-hidden", className)}>
      {scale > 0 && (
        <div className={cn("relative shrink-0 overflow-hidden shadow-[0_0_0_1px_oklch(1_0_0/0.08)]", background)} style={{width: width * scale, height: height * scale}}>
          <div className="absolute top-0 left-0 origin-top-left" style={{width, height, transform: `scale(${scale})`}}>
            {children}
          </div>
          {overlay}
        </div>
      )}
    </div>
  );
}

/** A preview clock: elapsed seconds that advance while playing. */
export function useClock(duration: number, options: {loop?: boolean; autoplay?: boolean} = {}) {
  const [elapsed, setElapsed] = React.useState(0);
  const [playing, setPlaying] = React.useState(options.autoplay ?? false);
  const state = React.useRef({elapsed: 0, duration, loop: options.loop ?? false});
  state.current.duration = duration;
  state.current.loop = options.loop ?? false;
  React.useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      let next = state.current.elapsed + dt;
      const limit = state.current.duration;
      if (Number.isFinite(limit) && next >= limit) {
        if (state.current.loop && limit > 0) next %= limit;
        else {
          next = limit;
          state.current.elapsed = next;
          setElapsed(next);
          setPlaying(false);
          return;
        }
      }
      state.current.elapsed = next;
      setElapsed(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  const seek = React.useCallback((value: number) => {
    state.current.elapsed = Math.max(0, value);
    setElapsed(state.current.elapsed);
  }, []);
  const restart = React.useCallback(() => {
    state.current.elapsed = 0;
    setElapsed(0);
    setPlaying(true);
  }, []);
  const toggle = React.useCallback(() => {
    setPlaying((value) => {
      if (!value && Number.isFinite(state.current.duration) && state.current.elapsed >= state.current.duration) {
        state.current.elapsed = 0;
        setElapsed(0);
      }
      return !value;
    });
  }, []);
  return {elapsed, playing, setPlaying, seek, restart, toggle};
}

/** Play/restart buttons, a time readout and a scrubbable progress bar. */
export function PreviewTransport({clock, duration, marks, children, className}: {
  clock: ReturnType<typeof useClock>;
  duration: number;
  marks?: number[];
  children?: React.ReactNode;
  className?: string;
}) {
  const t = useMotionT();
  const bar = React.useRef<HTMLDivElement>(null);
  const span = Number.isFinite(duration) && duration > 0 ? duration : 1;
  const scrub = (event: React.PointerEvent) => {
    const element = bar.current;
    if (!element) return;
    element.setPointerCapture(event.pointerId);
    clock.setPlaying(false);
    const update = (clientX: number) => {
      const rect = element.getBoundingClientRect();
      clock.seek(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * span);
    };
    update(event.clientX);
    const move = (moveEvent: PointerEvent) => update(moveEvent.clientX);
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
  };
  const shown = Math.min(clock.elapsed, span);
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <IconButton icon={clock.playing ? Pause : Play} label={clock.playing ? t("transport.pause") : t("transport.play")} onClick={clock.toggle} size="md" />
      <IconButton icon={RotateCcw} label={t("transport.restart")} onClick={clock.restart} />
      <div ref={bar} onPointerDown={scrub} className="well relative h-6 min-w-0 flex-1 cursor-pointer touch-none rounded-md">
        {(marks ?? []).map((mark, index) => (
          <span key={index} className="absolute top-1 bottom-1 w-px bg-white/15" style={{left: `${(mark / span) * 100}%`}} />
        ))}
        <span className="absolute inset-y-0 left-0 rounded-l-md bg-blue/15" style={{width: `${(shown / span) * 100}%`}} />
        <span className="absolute -top-0.5 -bottom-0.5 w-0.5 rounded-full bg-blue" style={{left: `calc(${(shown / span) * 100}% - 1px)`}} />
      </div>
      <span className="w-24 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
        {shown.toFixed(2)}s / {Number.isFinite(duration) ? `${duration.toFixed(2)}s` : "∞"}
      </span>
      {children}
    </div>
  );
}

/** A small plot of `fn` over [0, 1] (or the given range). */
export function CurvePlot({fn, from = 0, to = 1, className, playhead, samples = 64, stroke = "var(--blue)"}: {
  fn: (t: number) => number;
  from?: number;
  to?: number;
  className?: string;
  playhead?: number;
  samples?: number;
  stroke?: string;
}) {
  const values = React.useMemo(() => Array.from({length: samples + 1}, (_, index) => fn(from + ((to - from) * index) / samples)), [fn, from, to, samples]);
  const min = Math.min(0, ...values);
  const max = Math.max(1e-6, ...values);
  const range = max - min || 1;
  const points = values.map((value, index) => `${(index / samples) * 100},${100 - ((value - min) / range) * 100}`).join(" ");
  return (
    <svg viewBox="-2 -6 104 112" preserveAspectRatio="none" className={cn("overflow-visible", className)}>
      <line x1="0" x2="100" y1={100 - ((0 - min) / range) * 100} y2={100 - ((0 - min) / range) * 100} stroke="oklch(1 0 0 / 0.1)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      <polyline points={points} fill="none" stroke={stroke} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {playhead !== undefined && (
        <line x1={((playhead - from) / (to - from || 1)) * 100} x2={((playhead - from) / (to - from || 1)) * 100} y1="-6" y2="106" stroke="oklch(1 0 0 / 0.5)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}

/** Engine ease names, each with its curve. */
export function EasePicker({value, onCommit, placeholder}: {value: string | undefined; onCommit(value: string | undefined): void; placeholder?: string}) {
  const options = React.useMemo(() => engineEaseNames.map((name) => ({
    value: name,
    label: name,
    icon: <CurvePlot fn={(time) => ease(name, time)} className="h-3.5 w-5 shrink-0" samples={24} />,
  })), []);
  return <Picker value={value} options={options} onCommit={onCommit} placeholder={placeholder} />;
}

/** A labelled row for the section control panels. */
export function ControlRow({label, children, hint}: {label: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode}) {
  return (
    <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-2">
      <span className="truncate text-sm text-muted-foreground">{label}</span>
      <div className="min-w-0">
        {children}
        {hint && <p className="mt-1 text-xs leading-snug text-faint-foreground">{hint}</p>}
      </div>
    </div>
  );
}

/** A vertical split whose lower pane height the author drags. */
export function useSplit(key: string, initial: number, min = 120, max = 900) {
  const [size, setSize] = React.useState(() => {
    try {
      const stored = Number(localStorage.getItem(`prismatix.motion.${key}`));
      return Number.isFinite(stored) && stored >= min ? Math.min(max, stored) : initial;
    } catch {
      return initial;
    }
  });
  const onPointerDown = (event: React.PointerEvent) => {
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const start = size;
    let latest = start;
    const move = (moveEvent: PointerEvent) => {
      latest = Math.min(max, Math.max(min, start - (moveEvent.clientY - startY)));
      setSize(latest);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      try {
        localStorage.setItem(`prismatix.motion.${key}`, String(Math.round(latest)));
      } catch {
        // Only a layout preference.
      }
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };
  return {size, handle: <div onPointerDown={onPointerDown} className="group flex h-2 shrink-0 cursor-row-resize touch-none items-center justify-center" aria-hidden>
    <span className="h-0.5 w-10 rounded-full bg-white/10 transition-colors group-hover:bg-white/30" />
  </div>};
}
