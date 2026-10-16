import {useEffect, useRef, useState} from "react";
import {cn} from "@/lib/utils";
import {fileUrl} from "@/lib/host/bridge";
import {useResolveStoryAsset} from "@/lib/project/assets";
import {join, useProject} from "@/lib/project/store";
import type {CharacterInfo} from "@/lib/project/types";
import type {StageState} from "@/lib/story/stage";

// A faithful-enough drawing of the Stage at the game's resolution, scaled to
// fit its container: background, image layers, characters by slot, and a
// neutral message window. It is an authoring view, not the Player.

export function findCharacter(characters: readonly CharacterInfo[], alias: string): CharacterInfo | undefined {
  return characters.find((character) => character.alias === alias || character.doc?.aliases.includes(alias) || character.displayName === alias);
}

export function expressionPath(root: string, character: CharacterInfo | undefined, expression: string | undefined): string | undefined {
  const doc = character?.doc;
  if (!doc) return undefined;
  const match = (expression && doc.expressions.find((item) => item.name === expression || item.aliases.includes(expression) || item.id === expression)) ||
    doc.expressions.find((item) => item.aliases.includes("default")) || doc.expressions[0];
  return match?.assetPath ? join(root, match.assetPath) : undefined;
}

export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({width: 0, height: 0});
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({width: entry.contentRect.width, height: entry.contentRect.height});
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

export function StageView({state, className, showWindow = true}: {state: StageState; className?: string; showWindow?: boolean}) {
  const root = useProject((store) => store.root) ?? "";
  const manifest = useProject((store) => store.manifest);
  const characters = useProject((store) => store.characters);
  const resolve = useResolveStoryAsset();
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;
  const [ref, size] = useElementSize<HTMLDivElement>();
  const scale = size.width > 0 ? Math.min(size.width / width, size.height / height) : 0;

  const background = state.background ? resolve("bg", state.background.asset) : undefined;
  const slotX: Record<number, number> = {1: 0.22, 2: 0.5, 3: 0.78};
  const filter = state.tone === "gray" ? "grayscale(1)" : state.tone === "sepia" ? "sepia(0.85)" : undefined;
  const speakerName = state.dialogue?.speaker
    ? findCharacter(characters, state.dialogue.speaker)?.displayName ?? state.dialogue.speaker.replace(/^"|"$/gu, "")
    : null;
  const nameColor = state.dialogue?.speaker ? findCharacter(characters, state.dialogue.speaker)?.doc?.nameColor : undefined;

  return (
    <div ref={ref} className={cn("relative flex items-center justify-center overflow-hidden", className)}>
      {scale > 0 && (
        <div
          className="relative shrink-0 overflow-hidden bg-black"
          style={{width: width * scale, height: height * scale}}
        >
          <div
            className="absolute top-0 left-0 origin-top-left"
            style={{
              width, height, filter,
              transform: `scale(${scale}) translate(${-state.camera.x}px, ${-state.camera.y}px) scale(${state.camera.zoom})`,
              transformOrigin: "0 0",
            }}
          >
            {background && (
              <img
                src={fileUrl(background)}
                alt=""
                draggable={false}
                className="absolute max-w-none"
                style={state.background?.x !== undefined || state.background?.zoom !== undefined
                  ? {left: state.background.x ?? 0, top: state.background.y ?? 0, transform: `scale(${state.background.zoom ?? 1})`, transformOrigin: "0 0"}
                  : {inset: 0, width: "100%", height: "100%", objectFit: "cover"}}
              />
            )}
            {state.images.filter((image) => image.z < 0).map((image) => <Layer key={image.name} image={image} resolve={resolve} />)}
            {state.characters.map((character) => {
              const src = expressionPath(root, findCharacter(characters, character.alias), character.expression);
              if (!src || src.endsWith(".pxportrait")) return null;
              return (
                <img
                  key={character.alias}
                  src={fileUrl(src)}
                  alt={character.alias}
                  draggable={false}
                  className="absolute bottom-0 max-w-none"
                  style={{
                    left: width * slotX[character.slot]! + (character.x ?? 0),
                    height: height * 0.95,
                    transform: `translate(-50%, ${character.y ?? 0}px) scale(${character.scale ?? 1}) rotate(${character.rotate ?? 0}deg)`,
                    transformOrigin: "50% 100%",
                  }}
                />
              );
            })}
            {state.images.filter((image) => image.z >= 0).map((image) => <Layer key={image.name} image={image} resolve={resolve} />)}
          </div>
          {showWindow && state.nvl && (
            <div className="absolute inset-0 bg-black/60 p-[6%] text-white" style={{fontSize: 28 * scale}}>
              {state.nvl.map((line, index) => (
                <p key={index} className="mb-[0.8em] leading-relaxed">{line.speaker ? `【${line.speaker}】` : ""}{stripMarkup(line.text)}</p>
              ))}
            </div>
          )}
          {showWindow && !state.nvl && state.hudVisible && state.dialogue && (
            <div
              className="absolute right-[4%] bottom-[4%] left-[4%] rounded-[0.6em] bg-black/62 text-white ring-1 ring-white/12 backdrop-blur-sm"
              style={{fontSize: 30 * scale, minHeight: height * 0.2 * scale, padding: "0.9em 1.2em"}}
            >
              {speakerName && <p className="mb-[0.35em] font-semibold" style={{color: nameColor ?? "#F2E6C9", fontSize: "0.9em"}}>{speakerName}</p>}
              <p className="leading-[1.6] whitespace-pre-wrap">{stripMarkup(state.dialogue.text)}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Layer({image, resolve}: {image: StageState["images"][number]; resolve: ReturnType<typeof useResolveStoryAsset>}) {
  const path = resolve("bg", image.asset);
  if (!path) return null;
  return (
    <img
      src={fileUrl(path)}
      alt={image.name}
      draggable={false}
      className="absolute max-w-none"
      style={{left: image.x ?? 0, top: image.y ?? 0, opacity: image.alpha ?? 1, transform: `scale(${image.zoom ?? 1})`, transformOrigin: "0 0"}}
    />
  );
}

/** Text as the player reads it: style tags removed, ruby shown as base(reading). */
export function stripMarkup(text: string): string {
  return text
    .replace(/\[ruby=([^\]]*)\](.*?)\[\/ruby\]/gu, "$2")
    .replace(/\[(?:\/?(?:b|i|nowait|speed|size|color|font)(?:[= ][^\]]*)?|br|w [^\]]*)\]/gu, (tag) => (tag === "[br]" ? "\n" : ""));
}
