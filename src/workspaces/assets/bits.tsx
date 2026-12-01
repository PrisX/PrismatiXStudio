import {memo, useEffect, useRef, useState} from "react";
import {
  AudioWaveform, Blend, File, FileQuestion, Film, Folder, Image as ImageIcon, LayoutTemplate, Mic, Music, Type, UserRound, Wind,
  type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import type {LibraryCategory} from "@/lib/assets/classify";
import type {LibraryEntry} from "@/lib/assets/library";
import type {PortraitInfo} from "@/lib/assets/references";
import {cachedPeaks} from "@/lib/assets/audio";
import {cachedThumb, rememberThumb, thumbKey} from "@/lib/assets/thumbs";
import {formatSeconds} from "@/lib/assets/format";
import {useMediaMeta} from "@/lib/assets/meta";

export const categoryIcon: Record<LibraryCategory, LucideIcon> = {
  bg: ImageIcon, sprite: UserRound, bgm: Music, se: AudioWaveform, voice: Mic, ambience: Wind,
  video: Film, rule: Blend, ui: LayoutTemplate, font: Type, other: File,
};

/** Images in the stage hue, sound in the audio hue, video in the effect hue. */
export const categoryTone: Record<LibraryCategory, string> = {
  bg: "text-cat-stage", sprite: "text-cat-stage", rule: "text-cat-stage", ui: "text-cat-stage",
  bgm: "text-cat-audio", se: "text-cat-audio", voice: "text-cat-audio", ambience: "text-cat-audio",
  video: "text-cat-effect", font: "text-cat-text", other: "text-muted-foreground",
};

export function CategoryGlyph({category, className}: {category: LibraryCategory; className?: string}) {
  const Icon = categoryIcon[category];
  return <Icon className={cn("size-3.5 shrink-0", categoryTone[category], className)} strokeWidth={1.75} />;
}

// Fonts ------------------------------------------------------------------------

const fontFamilies = new Map<string, Promise<string | null>>();
/** Family names are never reused, also after a failed load is forgotten. */
let fontCount = 0;

/** Registers a project font file under a private family name. */
export function useProjectFont(path: string | undefined, mtime: number | undefined): string | null {
  const [family, setFamily] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    const key = `${path}@${mtime ?? 0}`;
    let task = fontFamilies.get(key);
    if (!task) {
      fontCount += 1;
      const name = `pxasset-${fontCount}`;
      task = new FontFace(name, `url("${fileUrl(path, mtime)}")`).load().then((face) => {
        document.fonts.add(face);
        return name;
      }).catch(() => {
        // Not kept: the next use tries again (the bridge may have moved meanwhile).
        fontFamilies.delete(key);
        return null;
      });
      fontFamilies.set(key, task);
    }
    void task.then((value) => alive && setFamily(value));
    return () => {
      alive = false;
    };
  }, [path, mtime]);
  return family;
}

/** Sample text in the project's language. */
export function specimenText(locale: string | undefined): {short: string; line: string} {
  const lang = (locale ?? "zh-TW").toLowerCase();
  if (lang.startsWith("ja")) return {short: "桜あ", line: "桜の詩、夜明けの約束。あいうえお アイウエオ 0123"};
  if (lang.startsWith("ko")) return {short: "가Aa", line: "다람쥐 헌 쳇바퀴에 타고파 0123"};
  if (lang === "zh-cn" || lang === "zh-hans") return {short: "永Aa", line: "春眠不觉晓，处处闻啼鸟。夜来风雨声 0123"};
  if (lang.startsWith("zh")) return {short: "永Aa", line: "春眠不覺曉，處處聞啼鳥。夜來風雨聲 0123"};
  return {short: "Aa", line: "The quick brown fox jumps over the lazy dog 0123"};
}

// Portraits --------------------------------------------------------------------

/** A layered portrait drawn from its layers, cropped to what is painted. */
export function PortraitPicture({info, className, crop = true}: {info: PortraitInfo; className?: string; crop?: boolean}) {
  const root = useProject((state) => state.root) ?? "";
  const layers = info.layers.filter((layer) => layer.width && layer.height);
  if (layers.length === 0) return <FileQuestion className="size-5 text-faint-foreground" strokeWidth={1.5} />;
  const box = crop
    ? layers.reduce((acc, layer) => ({
      left: Math.min(acc.left, layer.x ?? 0), top: Math.min(acc.top, layer.y ?? 0),
      right: Math.max(acc.right, (layer.x ?? 0) + layer.width!), bottom: Math.max(acc.bottom, (layer.y ?? 0) + layer.height!),
    }), {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity})
    : {left: 0, top: 0, right: info.width ?? 1, bottom: info.height ?? 1};
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  return (
    <div className={cn("relative max-h-full max-w-full", className)} style={{aspectRatio: `${width} / ${height}`, height: height >= width ? "100%" : undefined, width: width > height ? "100%" : undefined}}>
      {layers.map((layer, index) => (
        <img
          key={index}
          src={fileUrl(`${root}/${layer.path}`)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="absolute"
          style={{
            left: `${(((layer.x ?? 0) - box.left) / width) * 100}%`,
            top: `${(((layer.y ?? 0) - box.top) / height) * 100}%`,
            width: `${(layer.width! / width) * 100}%`,
            height: `${(layer.height! / height) * 100}%`,
          }}
        />
      ))}
    </div>
  );
}

// Waveforms --------------------------------------------------------------------

export function WaveBars({peaks, className, progress, bars = 64}: {peaks: Float32Array; className?: string; progress?: number; bars?: number}) {
  const step = peaks.length / bars;
  return (
    <div className={cn("flex h-full w-full items-center gap-px", className)}>
      {Array.from({length: bars}, (_, index) => {
        let peak = 0;
        for (let at = Math.floor(index * step); at < Math.floor((index + 1) * step); at += 1) peak = Math.max(peak, peaks[at] ?? 0);
        const played = progress !== undefined && index / bars < progress;
        return <span key={index} className={cn("min-h-px flex-1 rounded-full", played ? "bg-cat-audio" : "bg-cat-audio/45")} style={{height: `${Math.max(4, peak * 100)}%`}} />;
      })}
    </div>
  );
}

// Thumbnails -------------------------------------------------------------------

/** What a tile shows for a file. Lazy: images load as they scroll into view. */
export const Thumb = memo(function Thumb({entry, portrait, size, locale}: {entry: LibraryEntry; portrait?: PortraitInfo; size: number; locale?: string}) {
  const [failed, setFailed] = useState(false);
  if (entry.kind === "image" && !failed) {
    const key = thumbKey(entry.path, entry.mtime);
    const small = cachedThumb(key);
    return (
      <img
        src={small ?? fileUrl(entry.path, entry.mtime)}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        crossOrigin="anonymous"
        onLoad={small ? undefined : (event) => rememberThumb(key, event.currentTarget)}
        onError={() => setFailed(true)}
        className="max-h-full max-w-full object-contain"
      />
    );
  }
  if (entry.kind === "portrait" && portrait) return <PortraitPicture info={portrait} />;
  if (entry.kind === "audio") return <AudioThumb entry={entry} />;
  if (entry.kind === "video") return <VideoThumb entry={entry} />;
  if (entry.kind === "font") return <FontThumb entry={entry} size={size} locale={locale} />;
  const extension = /\.([^.]+)$/u.exec(entry.name)?.[1]?.toUpperCase() ?? "";
  return (
    <div className="flex flex-col items-center gap-1 text-faint-foreground">
      <File className="size-6" strokeWidth={1.25} />
      {extension && <span className="font-mono text-2xs">{extension}</span>}
    </div>
  );
});

function AudioThumb({entry}: {entry: LibraryEntry}) {
  const meta = useMediaMeta(entry.path, entry.mtime);
  const peaks = cachedPeaks(entry.path, entry.mtime);
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3">
      {peaks ? (
        <div className="h-1/2 w-full"><WaveBars peaks={peaks} bars={32} /></div>
      ) : (
        <CategoryGlyph category={entry.category} className="size-6 opacity-80" />
      )}
      {meta?.duration !== undefined && <span className="font-mono text-2xs tabular-nums text-muted-foreground">{formatSeconds(meta.duration)}</span>}
    </div>
  );
}

function VideoThumb({entry}: {entry: LibraryEntry}) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const playable = /\.(mp4|webm|mov|m4v)$/iu.test(entry.name);
  if (!playable || failed) return <Film className="size-6 text-cat-effect/80" strokeWidth={1.5} />;
  return (
    <video
      ref={ref}
      src={`${fileUrl(entry.path, entry.mtime)}#t=0.5`}
      preload="metadata"
      muted
      playsInline
      onError={() => setFailed(true)}
      className="max-h-full max-w-full object-contain"
    />
  );
}

/** Roughly how many ems wide `text` sets: CJK and Hangul are square, Latin narrower. */
function emWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const wide = (code >= 0x2e80 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xffef);
    width += wide ? 1 : 0.68;
  }
  return width;
}

function FontThumb({entry, size, locale}: {entry: LibraryEntry; size: number; locale?: string}) {
  const family = useProjectFont(entry.path, entry.mtime);
  const sample = specimenText(locale);
  // Sized to fit the tile with room for wide faces and overhanging glyphs
  // (no clipping box on the text itself), centred on both axes.
  const fontSize = Math.max(10, Math.round(Math.min(size / 4.2, (size - 28) / (emWidth(sample.short) * 1.25))));
  return (
    <span
      className={cn("flex items-center justify-center leading-none whitespace-nowrap text-foreground transition-opacity duration-200", family ? "opacity-100" : "opacity-30")}
      style={{fontFamily: family ? `"${family}"` : undefined, fontSize, height: "1.3em"}}
    >
      {sample.short}
    </span>
  );
}

export function FolderGlyph({className}: {className?: string}) {
  return <Folder className={cn("size-3.5 shrink-0 text-muted-foreground", className)} strokeWidth={1.75} />;
}
