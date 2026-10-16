import {useEffect, useMemo, useState} from "react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterExpression} from "@/lib/project/types";
import {emptyStage} from "@/lib/story/stage";
import {StageView, useElementSize} from "@/components/stage/StageView";
import {isPortrait} from "@/lib/cast/character";
import {imageSize, type ImageSize} from "@/lib/cast/host";
import type {PortraitDocument} from "@/lib/cast/portrait";
import {PortraitSvg, useFileVersions} from "./shared";

// A mini Stage for one expression: the chosen background (drawn by
// StageView), the sprite at its native size bottom-aligned on its slot as the
// Player places it (25% / 50% / 75% of the width), and the message window
// with the speaker's name in its colour and the expression's face.

const slotX: Record<1 | 2 | 3, number> = {1: 0.25, 2: 0.5, 3: 0.75};

export function CastStage({doc, expression, portraits, slot, background, line, className}: {
  doc: CharacterDocument;
  expression: CharacterExpression | undefined;
  portraits: Record<string, PortraitDocument | null>;
  slot: 1 | 2 | 3;
  background: string | undefined;
  line: string;
  className?: string;
}) {
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const versions = useFileVersions();
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;
  const [ref, size] = useElementSize<HTMLDivElement>();
  const scale = size.width > 0 ? Math.min(size.width / width, size.height / height) : 0;

  const assetPath = expression?.assetPath;
  const absolute = assetPath ? join(root, assetPath) : undefined;
  const portrait = absolute && isPortrait(assetPath) ? portraits[absolute] ?? null : null;
  const [sprite, setSprite] = useState<ImageSize | null>(null);
  useEffect(() => {
    setSprite(null);
    if (!absolute || isPortrait(absolute)) return;
    let cancelled = false;
    void imageSize(absolute).then((value) => {
      if (!cancelled) setSprite(value);
    });
    return () => {
      cancelled = true;
    };
  }, [absolute]);
  const spriteSize = portrait ? {width: portrait.width, height: portrait.height} : sprite;

  const state = useMemo(() => ({...emptyStage(), background: background ? {asset: background} : undefined}), [background]);
  const projectLocale = manifest?.defaultLocale ?? "zh-TW";
  const name = doc.displayNames?.[projectLocale] ?? doc.displayName;
  const face = expression?.facePath ? join(root, expression.facePath) : undefined;

  return (
    <div ref={ref} className={cn("relative overflow-hidden", className)}>
      <StageView state={state} showWindow={false} className="absolute inset-0" />
      {scale > 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative shrink-0 overflow-hidden" style={{width: width * scale, height: height * scale}}>
            <div className="absolute top-0 left-0 origin-top-left" style={{width, height, transform: `scale(${scale})`}}>
              {spriteSize && absolute && (
                <div
                  className="absolute"
                  style={{
                    left: width * slotX[slot] - spriteSize.width / 2,
                    top: height - spriteSize.height,
                    width: spriteSize.width,
                    height: spriteSize.height,
                  }}
                >
                  {portrait ? (
                    <PortraitSvg doc={portrait} className="size-full" version={versions} />
                  ) : (
                    <img src={fileUrl(absolute, versions.get(absolute))} alt="" draggable={false} className="size-full" />
                  )}
                </div>
              )}
              <div
                className="absolute right-[4%] bottom-[4%] left-[4%] flex gap-[1em] rounded-[0.6em] bg-black/62 text-white ring-1 ring-white/12"
                style={{fontSize: 30, minHeight: height * 0.2, padding: "0.9em 1.2em"}}
              >
                {face && versions.has(face) && (
                  <img src={fileUrl(face, versions.get(face))} alt="" draggable={false} className="shrink-0 self-center object-contain" style={{height: height * 0.16, maxWidth: height * 0.2}} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="mb-[0.35em] font-semibold" style={{color: doc.nameColor ?? "#F2E6C9", fontSize: "0.9em"}}>{name}</p>
                  <p className="leading-[1.6] whitespace-pre-wrap">{line}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
