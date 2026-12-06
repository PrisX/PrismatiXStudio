import {useEffect, useMemo, useRef, useState} from "react";
import {Pause, Play, Repeat, RotateCcw} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {fileUrl} from "@/lib/host/bridge";
import {fileLoopPoints, type FileLoopPoints} from "@/lib/assets/loop-points";
import {InfoTip} from "@/components/studio/info-tip";
import {Button} from "@/components/ui/button";

// A music file's loop points on its waveform: the loop start and end as two
// handles to drag, the points the file itself carries (LOOPSTART/LOOPEND
// comments, a WAV smpl loop) shown and restorable, and two ways to listen:
// the whole track, and the seam (the last seconds before the loop end
// running into the loop start, as the Player plays it). The engine reads
// loop points from the file or from the line (`loop-start=`/`loop-end=`);
// it has no per-asset setting, so a change is written on the music line.

/** Seconds as the line writes them: `12.5s` (milliseconds kept). */
export function loopPointText(seconds: number): string {
  return `${Math.round(seconds * 1000) / 1000}s`;
}

/** A loop point as written (`12.5s`, `800ms`, or samples at `rate`), in seconds. */
export function loopPointSeconds(value: string | undefined, rate: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const match = /^(?:(\d+)|(\d+(?:\.\d+)?)(ms|s))$/u.exec(value.trim());
  if (!match) return undefined;
  if (match[1] !== undefined) return rate ? Number(match[1]) / rate : undefined;
  return Number(match[2]) / (match[3] === "ms" ? 1000 : 1);
}

let context: AudioContext | null = null;
const fetched = new Map<string, Promise<ArrayBuffer>>();
const decoded = new Map<string, Promise<AudioBuffer>>();

/** The file's bytes, fetched once for both the waveform and its loop points. */
function bytesOf(path: string): Promise<ArrayBuffer> {
  let pending = fetched.get(path);
  if (!pending) {
    pending = fetch(fileUrl(path)).then((response) => response.arrayBuffer());
    fetched.set(path, pending);
    pending.catch(() => fetched.delete(path));
  }
  return pending;
}

function decode(path: string): Promise<AudioBuffer> {
  let pending = decoded.get(path);
  if (!pending) {
    context ??= new AudioContext();
    const audio = context;
    // decodeAudioData takes the buffer over: it gets a copy.
    pending = bytesOf(path).then((bytes) => audio.decodeAudioData(bytes.slice(0)));
    decoded.set(path, pending);
    pending.catch(() => decoded.delete(path));
  }
  return pending;
}

/** Min and max of each column of the waveform. */
function peaks(buffer: AudioBuffer, columns: number): Float32Array {
  const data = buffer.getChannelData(0);
  const out = new Float32Array(columns * 2);
  const step = Math.max(1, Math.floor(data.length / columns));
  for (let column = 0; column < columns; column += 1) {
    let low = 1;
    let high = -1;
    const from = column * step;
    for (let at = from; at < Math.min(data.length, from + step); at += 1) {
      const value = data[at]!;
      if (value < low) low = value;
      if (value > high) high = value;
    }
    out[column * 2] = low;
    out[column * 2 + 1] = high;
  }
  return out;
}

export interface LoopValue {
  start?: string;
  end?: string;
}

export function LoopEditor({path, value, onApply, className}: {
  path: string;
  /** The line's loop points as written (absent: the file's own, else the whole track). */
  value?: LoopValue;
  /** Writes the points on the line (undefined: back to the file's own); absent, the editor only shows and plays. */
  onApply?(value: LoopValue): void;
  className?: string;
}) {
  const t = useT(messages);
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  const [tags, setTags] = useState<FileLoopPoints | null>(null);
  const [failed, setFailed] = useState(false);
  const [points, setPoints] = useState<{start: number; end: number} | null>(null);
  const [playing, setPlaying] = useState<"track" | "seam" | null>(null);
  const [drag, setDrag] = useState<"start" | "end" | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let live = true;
    setBuffer(null);
    setFailed(false);
    void decode(path).then((result) => live && setBuffer(result), () => live && setFailed(true));
    void bytesOf(path).then((bytes) => fileLoopPoints(new Uint8Array(bytes))).then((result) => live && setTags(result), () => live && setTags(null));
    return () => {
      live = false;
      source.current?.stop();
    };
  }, [path]);

  const duration = buffer?.duration ?? 0;
  const rate = tags?.sampleRate ?? buffer?.sampleRate;
  // The file's own points, in seconds (the end exclusive, as the engine reads it).
  const own = useMemo(() => ({
    start: tags?.start !== undefined && rate ? tags.start / rate : undefined,
    end: tags?.end !== undefined && rate ? tags.end / rate : undefined,
  }), [tags, rate]);
  useEffect(() => {
    if (!buffer) return;
    setPoints({
      start: loopPointSeconds(value?.start, rate) ?? own.start ?? 0,
      end: loopPointSeconds(value?.end, rate) ?? own.end ?? buffer.duration,
    });
  }, [buffer, value?.start, value?.end, own, rate]);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !buffer) return;
    const width = element.width;
    const height = element.height;
    const draw = element.getContext("2d")!;
    draw.clearRect(0, 0, width, height);
    const columns = peaks(buffer, width);
    draw.fillStyle = "rgba(126, 182, 255, 0.75)";
    for (let column = 0; column < width; column += 1) {
      const low = columns[column * 2]!;
      const high = columns[column * 2 + 1]!;
      draw.fillRect(column, ((1 - high) / 2) * height, 1, Math.max(1, ((high - low) / 2) * height));
    }
  }, [buffer]);

  const stop = () => {
    source.current?.stop();
    source.current = null;
    setPlaying(null);
  };
  const play = (mode: "track" | "seam") => {
    if (!buffer || !points || !context) return;
    stop();
    void context.resume();
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    node.loopStart = points.start;
    node.loopEnd = points.end;
    node.connect(context.destination);
    // The seam: two seconds before the loop end, into the loop start, two seconds after.
    const from = mode === "seam" ? Math.max(points.start, points.end - 2) : 0;
    node.start(0, from);
    if (mode === "seam") node.stop(context.currentTime + (points.end - from) + 2);
    node.onended = () => {
      if (source.current === node) {
        source.current = null;
        setPlaying(null);
      }
    };
    source.current = node;
    setPlaying(mode);
  };

  const secondsAt = (clientX: number) => {
    const rect = frame.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? Math.max(0, Math.min(duration, ((clientX - rect.left) / rect.width) * duration)) : 0;
  };
  const moved = points !== null && (Math.abs(points.start - (own.start ?? 0)) > 0.0005 || Math.abs(points.end - (own.end ?? duration)) > 0.0005);
  const written = value?.start !== undefined || value?.end !== undefined;

  if (failed) return <p className={cn("text-sm text-muted-foreground", className)}>{t("loop.cannotRead")}</p>;
  return (
    <div className={cn("space-y-2", className)}>
      <div
        ref={frame}
        className="relative h-20 touch-none overflow-hidden rounded-md bg-black/40 ring-1 ring-white/10"
        onPointerMove={(event) => {
          if (!drag || !points) return;
          const at = secondsAt(event.clientX);
          setPoints(drag === "start" ? {...points, start: Math.min(at, points.end - 0.05)} : {...points, end: Math.max(at, points.start + 0.05)});
        }}
        onPointerUp={() => setDrag(null)}
      >
        <canvas ref={canvas} width={480} height={80} className="absolute inset-0 size-full" aria-hidden />
        {!buffer && <span className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">{t("loop.loading")}</span>}
        {buffer && points && (
          <>
            {/* The part that repeats. */}
            <span className="pointer-events-none absolute inset-y-0 bg-cat-audio/15" style={{left: `${(points.start / duration) * 100}%`, width: `${((points.end - points.start) / duration) * 100}%`}} />
            {(["start", "end"] as const).map((which) => (
              <button
                key={which}
                type="button"
                aria-label={t(which === "start" ? "loop.start" : "loop.end")}
                title={t(which === "start" ? "loop.start" : "loop.end")}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDrag(which);
                }}
                onPointerUp={() => setDrag(null)}
                onKeyDown={(event) => {
                  const delta = event.key === "ArrowLeft" ? -0.01 : event.key === "ArrowRight" ? 0.01 : 0;
                  if (delta === 0) return;
                  event.preventDefault();
                  const step = delta * (event.shiftKey ? 100 : 1);
                  setPoints(which === "start" ? {...points, start: Math.max(0, Math.min(points.end - 0.05, points.start + step))}
                    : {...points, end: Math.min(duration, Math.max(points.start + 0.05, points.end + step))});
                }}
                className="absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize outline-none focus-visible:ring-2 focus-visible:ring-blue"
                style={{left: `${((which === "start" ? points.start : points.end) / duration) * 100}%`}}
              >
                <span className="mx-auto block h-full w-0.5 bg-cat-audio" />
              </button>
            ))}
          </>
        )}
      </div>
      {buffer && points && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-muted-foreground">{t("loop.start")} <span className="font-mono text-foreground">{loopPointText(points.start)}</span></span>
          <span className="text-muted-foreground">{t("loop.end")} <span className="font-mono text-foreground">{loopPointText(points.end)}</span></span>
          <span className="flex items-center gap-1 text-muted-foreground">
            {tags && (tags.start !== undefined || tags.end !== undefined) ? t("loop.fromFile") : t("loop.noneInFile")}
            <InfoTip>{t("loop.hint")}</InfoTip>
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="secondary" disabled={!buffer} onClick={() => (playing === "track" ? stop() : play("track"))}>
          {playing === "track" ? <Pause strokeWidth={1.75} /> : <Play strokeWidth={1.75} />}{t("loop.playTrack")}
        </Button>
        <Button size="sm" variant="secondary" disabled={!buffer} onClick={() => (playing === "seam" ? stop() : play("seam"))}>
          {playing === "seam" ? <Pause strokeWidth={1.75} /> : <Repeat strokeWidth={1.75} />}{t("loop.playSeam")}
        </Button>
        {onApply && (
          <>
            <Button size="sm" disabled={!buffer || !points || !moved} onClick={() => points && onApply({start: loopPointText(points.start), end: loopPointText(points.end)})}>
              {t("loop.apply")}
            </Button>
            {written && (
              <Button size="sm" variant="ghost" onClick={() => onApply({})}>
                <RotateCcw strokeWidth={1.75} />{t("loop.useFile")}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
