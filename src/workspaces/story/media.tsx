import {useMemo, type ReactNode} from "react";
import {create} from "zustand";
import {Image as ImageIcon, Pause, Play} from "lucide-react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {useResolveStoryAsset} from "@/lib/project/assets";
import {useProject} from "@/lib/project/store";
import type {CharacterInfo} from "@/lib/project/types";
import {nameColorOf} from "@/lib/cast/name-style";
import type {AssetCategory} from "@/lib/story/catalog";
import {expressionPath, findCharacter} from "@/components/stage/StageView";
import {parseDuration, formatDuration} from "@/components/studio/fields";
import {fieldReference} from "@/lib/story/macro-rows";
import {PortraitSvg, usePortraitDocs} from "@/workspaces/cast/shared";

// Small pictures of what a Story line refers to: avatars, expression and
// asset thumbnails, an audio preview button, timing bars and a position glyph.

export function unquote(name: string): string {
  return name.startsWith("\"") && name.endsWith("\"") && name.length >= 2 ? name.slice(1, -1) : name;
}

export function useCharacter(name: string | null | undefined): CharacterInfo | undefined {
  const characters = useProject((state) => state.characters);
  return useMemo(() => (name ? findCharacter(characters, unquote(name)) ?? findCharacter(characters, name) : undefined), [characters, name]);
}

export function useSpeakerLook(name: string | null | undefined): {label: string; color?: string; character?: CharacterInfo} {
  const character = useCharacter(name);
  return {
    label: character?.displayName ?? (name ? unquote(name) : ""),
    color: nameColorOf(character?.doc),
    character,
  };
}

export function Avatar({name, character, expression, size = 20, className}: {
  name?: string | null;
  character?: CharacterInfo;
  expression?: string;
  size?: number;
  className?: string;
}) {
  const found = useCharacter(character ? null : name);
  const resolved = character ?? found;
  const root = useProject((state) => state.root) ?? "";
  const src = resolved ? expressionPath(root, resolved, expression) : undefined;
  const label = resolved?.displayName ?? (name ? unquote(name) : "?");
  const color = nameColorOf(resolved?.doc);
  // A custom command's field (`%誰`) is no character: its chip says what it is.
  if (!character && fieldReference(name)) return null;
  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.08] ring-1 ring-white/10", className)}
      style={{width: size, height: size}}
      aria-hidden
    >
      {src && !src.endsWith(".pxportrait") ? (
        <img src={fileUrl(src)} alt="" draggable={false} loading="lazy" className="size-full object-cover object-[50%_12%] [image-rendering:auto]" style={{transform: "scale(1.9)", transformOrigin: "50% 18%"}} />
      ) : (
        <span className="text-sm font-medium" style={{color: color ?? "var(--muted-foreground)", fontSize: Math.max(12, size * 0.45)}}>
          {[...label][0] ?? "?"}
        </span>
      )}
    </span>
  );
}

export function ExpressionThumb({character, expression, size = 28, className}: {
  character: CharacterInfo | undefined;
  expression: string | undefined;
  size?: number;
  className?: string;
}) {
  const root = useProject((state) => state.root) ?? "";
  const src = character ? expressionPath(root, character, expression) : undefined;
  return (
    <span className={cn("inline-flex shrink-0 items-end justify-center overflow-hidden rounded-[5px] bg-white/[0.05] ring-1 ring-white/10", className)} style={{width: size, height: size}}>
      {src && src.endsWith(".pxportrait") ? (
        <PortraitThumb path={src} />
      ) : src ? (
        <img src={fileUrl(src)} alt="" loading="lazy" draggable={false} className="size-full object-cover object-top" />
      ) : (
        <ImageIcon className="m-auto size-3 text-faint-foreground" strokeWidth={1.75} />
      )}
    </span>
  );
}

/** A layered portrait (a PSD's expression) as a thumbnail: its top, as an image's thumbnail shows (object-cover, top). */
function PortraitThumb({path}: {path: string}) {
  const doc = usePortraitDocs([path])[path];
  if (!doc) return <ImageIcon className="m-auto size-3 text-faint-foreground" strokeWidth={1.75} />;
  return <span className="flex size-full items-start overflow-hidden"><PortraitSvg doc={doc} className="h-auto w-full shrink-0" /></span>;
}

export function AssetThumb({category, name, className, fit = "cover"}: {
  category: AssetCategory;
  name: string | undefined;
  className?: string;
  fit?: "cover" | "contain";
}) {
  const resolve = useResolveStoryAsset();
  const path = name ? resolve(category, name) : undefined;
  if (fieldReference(name)) return null;
  return (
    <span className={cn("checker relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[4px] ring-1 ring-white/10", className)}>
      {path ? (
        <img src={fileUrl(path)} alt="" loading="lazy" draggable={false} className={cn("absolute inset-0 size-full", fit === "cover" ? "object-cover" : "object-contain")} />
      ) : name === "black" || name === "white" ? (
        <span className="absolute inset-0" style={{background: name}} />
      ) : (
        <ImageIcon className="size-3 text-faint-foreground" strokeWidth={1.75} />
      )}
    </span>
  );
}

// Audio preview: one sound at a time across the editor. -------------------------------

const usePreview = create<{playing: string | null}>(() => ({playing: null}));
let player: HTMLAudioElement | null = null;

export function stopPreview() {
  player?.pause();
  usePreview.setState({playing: null});
}

export function togglePreview(path: string) {
  if (usePreview.getState().playing === path) {
    stopPreview();
    return;
  }
  player?.pause();
  player = new Audio(fileUrl(path));
  player.addEventListener("ended", () => usePreview.setState({playing: null}));
  player.addEventListener("error", () => usePreview.setState({playing: null}));
  void player.play().catch(() => usePreview.setState({playing: null}));
  usePreview.setState({playing: path});
}

export function AudioButton({category, name, path: given, className}: {
  category?: AssetCategory;
  name?: string;
  path?: string;
  className?: string;
}) {
  const resolve = useResolveStoryAsset();
  const path = given ?? (category && name ? resolve(category, name) : undefined);
  const playing = usePreview((state) => state.playing === path && path !== undefined);
  if (!given && fieldReference(name)) return null;
  return (
    <button
      type="button"
      disabled={!path}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (path) togglePreview(path);
      }}
      aria-label={playing ? "Stop" : "Play"}
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-foreground transition-colors hover:bg-white/[0.16] disabled:opacity-35",
        playing && "bg-cat-audio/25 text-cat-audio",
        className,
      )}
    >
      {playing ? <Pause className="size-2.5" strokeWidth={2.25} /> : <Play className="ml-px size-2.5" strokeWidth={2.25} />}
    </button>
  );
}

/** A duration as a short bar (log scale) and its value. */
export function TimingBar({value, className, tone = "bg-current"}: {value: string | undefined; className?: string; tone?: string}) {
  const ms = parseDuration(value);
  if (ms === undefined) return value ? <span className="font-mono text-xs text-faint-foreground">{value}</span> : null;
  const width = ms <= 0 ? 2 : Math.max(4, Math.min(56, Math.log10(ms / 50 + 1) * 24));
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className="relative h-1 w-14 overflow-hidden rounded-full bg-white/[0.07]">
        <span className={cn("absolute inset-y-0 left-0 rounded-full opacity-70", tone)} style={{width}} />
      </span>
      <span className="font-mono text-xs tabular-nums text-muted-foreground">{formatDuration(ms)}</span>
    </span>
  );
}

const slotOf: Record<string, number> = {left: 0, "1": 0, center: 1, centre: 1, "2": 1, right: 2, "3": 2};

export function isPosition(value: string | undefined): boolean {
  return value !== undefined && value.toLowerCase() in slotOf;
}

/** Three slots with the chosen one lit: where a character stands. */
export function PositionGlyph({value, className}: {value: string | undefined; className?: string}) {
  const slot = value ? slotOf[value.toLowerCase()] : undefined;
  if (slot === undefined) return null;
  return (
    <span className={cn("inline-flex items-end gap-[2px]", className)} title={value} aria-label={value}>
      {[0, 1, 2].map((index) => (
        <span key={index} className={cn("w-[3px] rounded-[1px]", index === slot ? "h-2.5 bg-current" : "h-1.5 bg-white/20")} />
      ))}
    </span>
  );
}

export function Swatch({color, className}: {color: string | undefined; className?: string}) {
  const css = color && /^#?[0-9a-f]{3,8}$/iu.test(color) ? (color.startsWith("#") ? color : `#${color}`) : color;
  return (
    <span className={cn("checker inline-block size-3 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-white/20", className)}>
      <span className="block size-full" style={{background: css}} />
    </span>
  );
}

/** A small rounded token used in summaries. */
export function Chip({children, className, mono, title}: {children: ReactNode; className?: string; mono?: boolean; title?: string}) {
  return (
    <span title={title} className={cn("inline-flex h-5 max-w-full min-w-0 items-center gap-1 rounded-[5px] bg-white/[0.06] px-1.5 text-xs text-muted-foreground", mono && "font-mono", className)}>
      {children}
    </span>
  );
}
