import {fileUrl} from "@/lib/host/bridge";
import {useStoryAssetNames} from "@/lib/project/assets";
import * as React from "react";
import type {ActorPose} from "@/lib/motion/actions";
import {useImageSize} from "@/lib/motion/client";
import {useProject} from "@/lib/project/store";
import {expressionPath} from "@/components/stage/StageView";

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

/** A character sprite at native size, feet on the bottom edge, with an action pose about its feet. */
export function Sprite({src, x, pose, alpha = 1, scale = 1, offsetY = 0, rotate = 0, height}: {
  src: string | undefined;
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
  const s = scale * pose.scale;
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


/** The first character's default expression, to give stage previews a subject. */
export function useDefaultSprite(): string | undefined {
  const characters = useProject((state) => state.characters);
  const root = useProject((state) => state.root) ?? "";
  const character = characters.find((item) => item.doc);
  return expressionPath(root, character, undefined);
}
