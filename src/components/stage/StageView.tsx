import {useEffect, useRef, useState, type CSSProperties} from "react";
import {cn} from "@/lib/utils";
import {fileUrl, fs} from "@/lib/host/bridge";
import {useResolveStoryAsset} from "@/lib/project/assets";
import {join, useProject} from "@/lib/project/store";
import type {CharacterInfo} from "@/lib/project/types";
import type {StageState} from "@/lib/story/stage";
import {stripMarkup} from "./markup";

export {stripMarkup};

// A faithful-enough drawing of the Stage at the game's resolution, scaled to
// fit its container: background, image layers, characters by slot, and a
// message window (ADV) or a full-screen page (NVL). It is an authoring view,
// not the Player: transitions are short cross-fades and slides.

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

const slotX: Record<number, number> = {1: 0.25, 2: 0.5, 3: 0.75};

// New pictures cross-fade in (a stand-in for the Player's transitions).
const fade = "px-stage-fade 260ms ease-out";
const keyframes = "@keyframes px-stage-fade{from{opacity:0}to{opacity:1}}";

function speakerLabel(characters: readonly CharacterInfo[], speaker: string | null | undefined) {
  if (!speaker) return {name: null as string | null, color: undefined as string | undefined};
  const character = findCharacter(characters, speaker);
  return {name: character?.displayName ?? speaker.replace(/^"|"$/gu, ""), color: character?.doc?.nameColor};
}

/** The first `count` characters of `text` (after markup is removed). */
function revealed(text: string, count: number | undefined): string {
  const plain = stripMarkup(text);
  if (count === undefined || count >= plain.length) return plain;
  return [...plain].slice(0, Math.max(0, Math.floor(count))).join("");
}

export function StageView({state, className, showWindow = true, reveal}: {
  state: StageState;
  className?: string;
  showWindow?: boolean;
  /** Characters of the current line shown so far (a typewriter); all when omitted. */
  reveal?: number;
}) {
  const root = useProject((store) => store.root) ?? "";
  const manifest = useProject((store) => store.manifest);
  const characters = useProject((store) => store.characters);
  const resolve = useResolveStoryAsset();
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;
  const [ref, size] = useElementSize<HTMLDivElement>();
  const scale = size.width > 0 ? Math.min(size.width / width, size.height / height) : 0;

  const background = state.background ? resolve("bg", state.background.asset) : undefined;
  const filter = state.tone === "gray" ? "grayscale(1)" : state.tone === "sepia" ? "sepia(0.85)" : undefined;
  const speaker = speakerLabel(characters, state.dialogue?.speaker);
  const face = messageFace(root, characters, state);

  return (
    <div ref={ref} className={cn("relative flex items-center justify-center overflow-hidden", className)}>
      <style>{keyframes}</style>
      {scale > 0 && (
        <div className="relative shrink-0 overflow-hidden bg-black" style={{width: width * scale, height: height * scale}}>
          <div
            className="absolute top-0 left-0 origin-top-left"
            style={{
              width, height, filter,
              transform: `scale(${scale}) translate(${-state.camera.x}px, ${-state.camera.y}px) scale(${state.camera.zoom})`,
              transformOrigin: "0 0",
              transition: "transform 300ms var(--ease-out), filter 300ms",
            }}
          >
            {background && (
              <img
                key={background}
                src={fileUrl(background)}
                alt=""
                draggable={false}
                className="absolute max-w-none"
                style={state.background?.x !== undefined || state.background?.zoom !== undefined
                  ? {left: state.background.x ?? 0, top: state.background.y ?? 0, transform: `scale(${state.background.zoom ?? 1})`, transformOrigin: "0 0", animation: fade}
                  : {inset: 0, width: "100%", height: "100%", objectFit: "cover", animation: fade}}
              />
            )}
            {state.images.filter((image) => image.z < 0).map((image) => <Layer key={image.name} image={image} resolve={resolve} />)}
            {state.characters.map((character) => {
              const info = findCharacter(characters, character.alias);
              const src = character.asset
                ? resolve("sprite", character.asset) ?? join(root, character.asset)
                : expressionPath(root, info, character.expression);
              // As the Player's Stage: native size × scale, centred on the slot
              // (25% / 50% / 75% of the width) and standing on the bottom edge.
              const style = {
                left: width * slotX[character.slot]! + (character.x ?? 0),
                bottom: -(character.y ?? 0),
                transform: `translateX(-50%) scale(${character.scale ?? 1}) rotate(${character.rotate ?? 0}deg)`,
                transformOrigin: "50% 100%",
                transition: "left 320ms var(--ease-out), transform 320ms var(--ease-out)",
                animation: fade,
              };
              if (src?.endsWith(".pxportrait")) {
                return <LayeredPortrait key={character.alias} path={src} root={root} className="absolute" style={style} />;
              }
              if (!src) {
                // A character without art yet: a quiet stand-in at its slot.
                return (
                  <div key={character.alias} className="absolute flex items-start justify-center rounded-t-[40%] bg-gradient-to-b from-white/14 to-white/4 pt-[6%] text-white/60"
                    style={{...style, width: width * 0.2, height: height * 0.78, fontSize: 34}}>
                    {info?.displayName ?? character.alias}
                  </div>
                );
              }
              return <img key={character.alias} src={fileUrl(src)} alt={character.alias} draggable={false} className="absolute max-w-none" style={style} />;
            })}
            {state.images.filter((image) => image.z >= 0).map((image) => <Layer key={image.name} image={image} resolve={resolve} />)}
          </div>
          {showWindow && state.nvl && (
            <div className="absolute inset-0 overflow-hidden bg-black/62 px-[7%] py-[6%] text-white" style={{fontSize: 30 * scale}}>
              {state.nvl.map((line, index) => {
                const last = index === state.nvl!.length - 1;
                const label = speakerLabel(characters, line.speaker);
                return (
                  <p key={index} className="mb-[0.7em] leading-[1.75] whitespace-pre-wrap">
                    {label.name && <span style={{color: label.color ?? "#F2E6C9"}}>【{label.name}】</span>}
                    {last ? revealed(line.text, reveal) : stripMarkup(line.text)}
                  </p>
                );
              })}
            </div>
          )}
          {showWindow && !state.nvl && state.hudVisible && state.dialogue && (
            <div
              className="absolute right-[3.5%] bottom-[3.5%] left-[3.5%] rounded-[0.55em] bg-gradient-to-b from-black/55 to-black/72 text-white ring-1 ring-white/12 backdrop-blur-[6px]"
              style={{fontSize: 30 * scale, minHeight: height * 0.22 * scale, padding: "1em 1.3em 1.1em"}}
            >
              {speaker.name && (
                <p
                  className="absolute -top-[0.75em] left-[1.1em] rounded-[0.35em] bg-black/80 px-[0.7em] py-[0.15em] font-semibold ring-1 ring-white/14"
                  style={{color: speaker.color ?? "#F2E6C9", fontSize: "0.82em"}}
                >
                  {speaker.name}
                </p>
              )}
              <div className="flex gap-[0.9em]">
                {face && (
                  face.endsWith(".pxportrait")
                    ? <LayeredPortrait path={face} root={root} fit={height * 0.17} className="shrink-0" />
                    : <img src={fileUrl(face)} alt="" draggable={false} className="shrink-0 object-contain" style={{height: height * 0.17, maxWidth: height * 0.17}} />
                )}
                <p className="min-w-0 flex-1 pt-[0.2em] leading-[1.65] whitespace-pre-wrap">{revealed(state.dialogue.text, reveal)}</p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The message-window face: the speaker's expression on stage (else its
 * default expression), when that expression names a `facePath`.
 */
function messageFace(root: string, characters: readonly CharacterInfo[], state: StageState): string | undefined {
  const alias = state.dialogue?.speaker;
  if (!alias || state.nvl) return undefined;
  const info = findCharacter(characters, alias);
  const doc = info?.doc;
  if (!doc) return undefined;
  const lineFace = state.dialogue?.face;
  if (lineFace === "none") return undefined;
  const onStage = state.characters.find((character) => character.alias === alias || doc.aliases.includes(character.alias));
  const expression = lineFace ?? onStage?.expression;
  const match = (expression && doc.expressions.find((item) => item.name === expression || item.aliases.includes(expression) || item.id === expression)) ||
    doc.expressions.find((item) => item.aliases.includes("default")) || doc.expressions[0];
  return match?.facePath ? join(root, match.facePath) : undefined;
}

interface PortraitLayer {
  path: string;
  x?: number;
  y?: number;
  width: number;
  height: number;
  opacity?: number;
}

interface PortraitDocument {
  width: number;
  height: number;
  layers: PortraitLayer[];
}

const portraits = new Map<string, Promise<PortraitDocument | null>>();

function loadPortrait(path: string): Promise<PortraitDocument | null> {
  let pending = portraits.get(path);
  if (!pending) {
    pending = fs.read(path).then((text) => JSON.parse(text) as PortraitDocument).catch(() => null);
    portraits.set(path, pending);
    // Re-read after edits: forget the cached document after a while.
    setTimeout(() => portraits.delete(path), 4000);
  }
  return pending;
}

/** A `.pxportrait`: its layers drawn in order on the portrait's own canvas. */
function LayeredPortrait({path, root, className, style, fit}: {path: string; root: string; className?: string; style?: CSSProperties; fit?: number}) {
  const [doc, setDoc] = useState<PortraitDocument | null>(null);
  useEffect(() => {
    let live = true;
    void loadPortrait(path).then((value) => live && setDoc(value));
    return () => {
      live = false;
    };
  }, [path]);
  if (!doc || !(doc.width > 0) || !(doc.height > 0)) return null;
  const ratio = fit ? fit / Math.max(doc.width, doc.height) : 1;
  return (
    <div className={className} style={{...style, width: doc.width * ratio, height: doc.height * ratio}}>
      <div className="relative origin-top-left" style={{width: doc.width, height: doc.height, transform: ratio === 1 ? undefined : `scale(${ratio})`}}>
        {doc.layers.map((layer, index) => (
          <img
            key={`${index}-${layer.path}`}
            src={fileUrl(join(root, layer.path))}
            alt=""
            draggable={false}
            className="absolute max-w-none"
            style={{left: layer.x ?? 0, top: layer.y ?? 0, width: layer.width, height: layer.height, opacity: (layer.opacity ?? 255) / 255}}
          />
        ))}
      </div>
    </div>
  );
}

function Layer({image, resolve}: {image: StageState["images"][number]; resolve: ReturnType<typeof useResolveStoryAsset>}) {
  const path = resolve("bg", image.asset);
  if (!path) return null;
  return (
    <img
      key={path}
      src={fileUrl(path)}
      alt={image.name}
      draggable={false}
      className="absolute max-w-none"
      style={{left: image.x ?? 0, top: image.y ?? 0, opacity: image.alpha ?? 1, transform: `scale(${image.zoom ?? 1})`, transformOrigin: "0 0", animation: fade}}
    />
  );
}
