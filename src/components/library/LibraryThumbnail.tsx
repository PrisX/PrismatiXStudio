import {memo, useEffect, useMemo, useRef, useState} from "react";
import {ArrowRightLeft, FileCode2, Settings2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale} from "@/lib/i18n";
import {useProject} from "@/lib/project/store";
import {libraryAssetKey, type LibraryContext, type LibraryItem} from "@/lib/library/catalog";
import {defaultMock} from "@/lib/screens/mock";
import {resolveScene} from "@/lib/screens/resolve";
import {SceneLayer, type RenderContext} from "@/workspaces/screens/render";
import {libraryAssetUrl, libraryPreviewUrl} from "./assets";

// A library item drawn small: its screen with sample data as the Player
// would fill it (live, from the same document the item adds), or the lines
// it inserts. Screens with see-through parts (HUD, menus over the game) sit
// on a stand-in scene so they read as they will in the game.

const stage = "linear-gradient(168deg, #2a2236 0%, #6d4a52 38%, #c88a5e 62%, #3a2a2c 100%)";

/** The preset's art and fonts come from the library until they are added to the project (a font as its small preview subset). */
const bundled = (path: string) => {
  const key = libraryAssetKey(path);
  return key ? libraryPreviewUrl(key) : undefined;
};

/** Draws only once scrolled into view: a grid of seventy live screens stays light. */
function useVisible<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
    }, {rootMargin: "200px"});
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);
  return [ref, visible];
}

export const LibraryThumbnail = memo(function LibraryThumbnail({item, context, themeFont, className}: {
  item: LibraryItem;
  context: LibraryContext;
  themeFont?: string;
  className?: string;
}) {
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const revision = useProject((state) => state.revision);
  const [ref, visible] = useVisible<HTMLDivElement>();
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  const preview = useMemo(() => (visible ? item.preview(context) : null), [visible, item, context]);
  const mock = useMemo(() => {
    const value = defaultMock(locale);
    for (const [path, item] of Object.entries(preview?.mock ?? {})) value.values[path] = item;
    return value;
  }, [preview, locale]);
  const scene = useMemo(() => (preview?.doc ? resolveScene(preview.doc, {mock}) : null), [preview, mock]);
  const aspect = `${context.ctx.w} / ${context.ctx.h}`;
  const overGame = ["hud", "save", "settings", "backlog", "gallery", "pieces"].includes(item.category);

  return (
    <div ref={ref} className={cn("relative w-full overflow-hidden bg-[#0b0b0d]", className)} style={{aspectRatio: aspect, background: overGame ? stage : undefined}}>
      {preview?.doc && scene && width > 0 && (
        <div className="pointer-events-none absolute top-0 left-0 origin-top-left"
          style={{width: preview.doc.scene.width, height: preview.doc.scene.height, transform: `scale(${width / preview.doc.scene.width})`}}>
          <SceneLayer scene={scene} context={{root, mock, themeFont, hover: null, interaction: "none", design: false, revision, resolveAsset: bundled} satisfies RenderContext} />
        </div>
      )}
      {preview && !preview.doc && (
        <LinesPreview item={item} lines={preview.lines ?? []} image={preview.image ? libraryAssetUrl(preview.image) : undefined}
          caption={preview.caption ? (locale === "en" ? preview.caption.en : preview.caption.zh) : undefined} />
      )}
    </div>
  );
});

function LinesPreview({item, lines, caption, image}: {item: LibraryItem; lines: string[]; caption?: string; image?: string}) {
  const Icon = item.kind === "settings" ? Settings2 : item.category === "transitions" ? ArrowRightLeft : FileCode2;
  return (
    <div className="absolute inset-0 flex flex-col bg-[linear-gradient(180deg,#0f0f11,#0a0a0b)] p-[6%]">
      {/* A rule image: the darker an area, the sooner it changes. */}
      {image && <img src={image} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover opacity-55 [mask-image:linear-gradient(180deg,transparent_0%,#000_45%)]" />}
      <div className="relative mb-[4%] flex items-center gap-1.5 text-faint-foreground">
        <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
        {caption && <span className="truncate font-mono text-2xs">{caption}</span>}
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden font-mono text-[10.5px] leading-[1.55] text-muted-foreground [mask-image:linear-gradient(180deg,#000_70%,transparent)]">
        {lines.map((line, index) => (
          <div key={index} className={cn("truncate whitespace-pre", line.startsWith("[") ? "text-[oklch(0.79_0.1_230)]" : line.startsWith("*") ? "text-[oklch(0.84_0.12_80)]" : line.startsWith("-") ? "text-foreground" : undefined)}>
            {line || " "}
          </div>
        ))}
      </div>
    </div>
  );
}
