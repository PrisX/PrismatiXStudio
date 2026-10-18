import {fileUrl} from "@/lib/host/bridge";
import {useStoryAssetNames} from "@/lib/project/assets";
import * as React from "react";
import type {ActorPose} from "@/lib/motion/actions";
import {useImageSize} from "@/lib/motion/client";
import {useProject} from "@/lib/project/store";
import {expressionPath} from "@/components/stage/StageView";
import {stageScale, stageY} from "@/lib/cast/stage-size";
import type {CharacterDocument} from "@/lib/project/types";

// Stage pieces the action and transition previews share: the background,
// and a character sprite drawn the way the Stage draws actors (native size,
// feet on the bottom edge, action pose turning and stretching about the feet).

export function useBackground(): [string | undefined, (value: string | undefined) => void, {value: string; path: string}[]] {
  const names = useStoryAssetNames("bg");
  // null means "no background"; undefined means the first one.
  const [bg, setBg] = React.useState<string | null | undefined>();
  const options = names.map((item) => ({value: item.name, path: item.path}));
  const chosen = bg === null ? undefined : bg ?? options[0]?.value;
  return [chosen, (value) => setBg(value ?? null), options];
}

/**
 * A character sprite, feet on the bottom edge, with an action pose about its
 * feet. Like the Player, a scale or offset left out is the character's own
 * stage size (Characters → 舞台尺寸), not native size.
 */
export function Sprite({src, doc, x, pose, alpha = 1, scale, offsetY, rotate = 0, height}: {
  src: string | undefined;
  doc?: CharacterDocument | null;
  x: number;
  pose: ActorPose;
  alpha?: number;
  scale?: number;
  offsetY?: number;
  rotate?: number;
  height: number;
}) {
  const size = useImageSize(src);
  if (!src || src.endsWith(".pxportrait") || !size) return null;
  const s = (scale ?? stageScale(doc)) * pose.scale;
  offsetY ??= stageY(doc);
  const width = size.width * s;
  const drawn = size.height * s;
  return (
    <img
      src={fileUrl(src)}
      alt=""
      draggable={false}
      className="absolute max-w-none"
      style={{
        left: x - width / 2 + pose.x,
        top: height - drawn + offsetY + pose.y,
        width,
        height: drawn,
        opacity: alpha,
        transformOrigin: "50% 100%",
        transform: `rotate(${rotate + pose.rotation}deg) scaleY(${pose.scaleY})`,
      }}
    />
  );
}

export function Backdrop({path}: {path: string | undefined}) {
  return path ? <img src={fileUrl(path)} alt="" draggable={false} className="absolute inset-0 size-full object-cover" /> : null;
}


/** The first character's default expression and its document, to give stage previews a subject. */
export function useDefaultSprite(): {path: string | undefined; doc: CharacterDocument | null | undefined} {
  const characters = useProject((state) => state.characters);
  const root = useProject((state) => state.root) ?? "";
  const character = characters.find((item) => item.doc);
  return {path: expressionPath(root, character, undefined), doc: character?.doc};
}
