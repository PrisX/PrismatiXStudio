import {useEffect, useMemo, useState} from "react";
import {fileUrl} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterExpression} from "@/lib/project/types";
import {emptyStage, type StageState} from "@/lib/story/stage";
import type {StagePosition} from "@/lib/story/staging";
import {storyStagePositionX} from "@/lib/story/sdk/story-stage-placement.js";
import {StageView} from "@/components/stage/StageView";
import {isPortrait} from "@/lib/cast/character";
import {imageSize, type ImageSize} from "@/lib/cast/host";
import type {PortraitDocument} from "@/lib/cast/portrait";
import {stageScale, stageY} from "@/lib/cast/stage-size";
import {PortraitSvg, useFileVersions} from "./shared";

// A mini Stage for one expression at the game's resolution: the chosen
// background, the sprite at one of the nine positions at the character's
// stage size (where the Player puts it: the SDK's storyStagePositionX, its
// anchor on the position, standing on the bottom edge), and the game's own
// message window with the speaker's name and the expression's face. The
// document being edited is drawn, not the saved one, so size and colour
// changes show while dragging.

/** Pixel size of an expression's sprite (an image, or a .pxportrait canvas). */
export function useSpriteSize(expression: CharacterExpression | undefined, portraits: Record<string, PortraitDocument | null>): ImageSize | null {
  const root = useProject((state) => state.root) ?? "";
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
  return portrait ? {width: portrait.width, height: portrait.height} : sprite;
}

export function CastStage({path, doc, expression, portraits, position, background, line, className}: {
  /** The character file, so the message window uses this (unsaved) document. */
  path: string;
  doc: CharacterDocument;
  expression: CharacterExpression | undefined;
  portraits: Record<string, PortraitDocument | null>;
  position: StagePosition;
  background: string | undefined;
  line: string;
  className?: string;
}) {
  const root = useProject((state) => state.root) ?? "";
  const manifest = useProject((state) => state.manifest);
  const characters = useProject((state) => state.characters);
  const versions = useFileVersions();
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;

  const assetPath = expression?.assetPath;
  const absolute = assetPath ? join(root, assetPath) : undefined;
  const portrait = absolute && isPortrait(assetPath) ? portraits[absolute] ?? null : null;
  const spriteSize = useSpriteSize(expression, portraits);

  const projectLocale = manifest?.defaultLocale ?? "zh-TW";
  const name = doc.displayNames?.[projectLocale] ?? doc.displayName;
  const alias = doc.aliases[0] ?? "";
  const cast = useMemo(() => characters.map((character) => character.path === path ? {...character, alias, displayName: name, doc} : character),
    [characters, path, alias, name, doc]);
  const state = useMemo<StageState>(() => ({
    ...emptyStage(),
    background: background ? {asset: background} : undefined,
    dialogue: {speaker: alias, text: line, face: expression?.name},
  }), [background, alias, line, expression?.name]);

  const scale = stageScale(doc);
  const shown = spriteSize ? {width: spriteSize.width * scale, height: spriteSize.height * scale} : null;
  const anchor = typeof doc.stage?.anchor === "number" && doc.stage.anchor >= 0 && doc.stage.anchor <= 1 ? doc.stage.anchor : 0.5;

  return (
    <StageView state={state} cast={cast} className={className}>
      {shown && absolute && (
        <div
          className="absolute"
          style={{
            left: storyStagePositionX(position, width, {anchor, width: shown.width}) - shown.width * anchor,
            top: height - shown.height + stageY(doc),
            width: shown.width,
            height: shown.height,
          }}
        >
          {portrait ? (
            <PortraitSvg doc={portrait} className="size-full" version={versions} />
          ) : (
            <img src={fileUrl(absolute, versions.get(absolute))} alt="" draggable={false} className="size-full max-w-none" />
          )}
        </div>
      )}
    </StageView>
  );
}
