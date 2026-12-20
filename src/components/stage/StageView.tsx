import {useEffect, useRef, useState, type CSSProperties, type ReactNode} from "react";
import {cn} from "@/lib/utils";
import {fileUrl, fs} from "@/lib/host/bridge";
import {useResolveStoryAsset} from "@/lib/project/assets";
import {join, useProject} from "@/lib/project/store";
import type {CharacterInfo, NameStyle} from "@/lib/project/types";
import {nameColorOf} from "@/lib/cast/name-style";
import {effectiveDirection, type StageState} from "@/lib/story/stage";
import {depthBlur, depthTransform, restingCamera, type CameraState} from "@/lib/story/camera-depth";
import {CaptionLayer, CoverLayers, MaskLayer, ParticleLayer, ToneLayers, toneFilter, toneLook} from "./dressing";
import {stripMarkup} from "./markup";
import {ProjectHudLayer, useProjectHud} from "./ProjectHud";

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

/** The point across a character's picture that stands on its position (`stage.anchor`, 0.5 when left out). */
export function anchorOf(character: CharacterInfo | undefined): number {
  const anchor = character?.doc?.stage?.anchor;
  return typeof anchor === "number" && Number.isFinite(anchor) ? Math.max(0, Math.min(1, anchor)) : 0.5;
}

/** The characters in drawing order: lower z behind, then the order they came on (the Player's node order). */
export function drawingOrder<T extends {z?: number; order: number}>(characters: readonly T[]): T[] {
  return [...characters].sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || a.order - b.order);
}

// New pictures cross-fade in (a stand-in for the Player's transitions).
const fade = "px-stage-fade 260ms ease-out";
const keyframes = "@keyframes px-stage-fade{from{opacity:0}to{opacity:1}}";

function speakerLabel(characters: readonly CharacterInfo[], speaker: string | null | undefined) {
  if (!speaker) return {name: null as string | null, color: undefined as string | undefined, style: undefined as NameStyle | undefined};
  const character = findCharacter(characters, speaker);
  return {name: character?.displayName ?? speaker.replace(/^"|"$/gu, ""), color: nameColorOf(character?.doc), style: character?.doc?.nameStyle};
}

/** The first `count` characters of `text` (after markup is removed). */
function revealed(text: string, count: number | undefined): string {
  const plain = stripMarkup(text);
  if (count === undefined || count >= plain.length) return plain;
  return [...plain].slice(0, Math.max(0, Math.floor(count))).join("");
}

function hasDepth(state: StageState): boolean {
  const camera = state.camera;
  return Object.keys(state.depths ?? {}).length > 0 || !!camera.rotation || (camera.blur ?? 0) > 0 || (camera.sway ?? 0) > 0;
}

/** One layer seen through the camera at `depth`: its own scale and share of the pan, softened off the focus. */
function DepthLayer({camera, depth, width, height, cover, children}: {camera: CameraState | null; depth: number; width: number; height: number; cover?: boolean; children: ReactNode}) {
  if (!camera) return <>{children}</>;
  const {transform, opacity} = depthTransform(camera, depth, width, height, {cover});
  const blur = depthBlur(camera, depth, height);
  return (
    <div className="absolute inset-0" style={{transform, transformOrigin: "0 0", opacity, filter: blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : undefined}}>
      {children}
    </div>
  );
}

export function StageView({state, className, showWindow = true, reveal, cast, children}: {
  state: StageState;
  className?: string;
  showWindow?: boolean;
  /** Characters of the current line shown so far (a typewriter); all when omitted. */
  reveal?: number;
  /** The characters to draw from, when an editor has unsaved ones; the project's otherwise. */
  cast?: readonly CharacterInfo[];
  /** Drawn in stage pixels above the characters and below the message window. */
  children?: ReactNode;
}) {
  const root = useProject((store) => store.root) ?? "";
  const manifest = useProject((store) => store.manifest);
  const projectCharacters = useProject((store) => store.characters);
  const characters = cast ?? projectCharacters;
  const resolve = useResolveStoryAsset();
  const width = manifest?.resolution?.width ?? 1920;
  const height = manifest?.resolution?.height ?? 1080;
  const [ref, size] = useElementSize<HTMLDivElement>();
  const scale = size.width > 0 ? Math.min(size.width / width, size.height / height) : 0;

  const background = state.background ? resolve("bg", state.background.asset) : undefined;
  // The stage dressing at this line, drawn as the Player does (components/stage/dressing.tsx).
  const dressing = state.dressing;
  const tone = dressing.tone ? toneLook(dressing.tone, manifest?.graphicsTier === "gpu-effects") : undefined;
  const filter = toneFilter(tone);
  // Automatic direction's focus: with two or more on stage, everyone but the speaker a little dimmer and smaller.
  const direction = effectiveDirection(state.direction, manifest?.settings?.["player.direction"]);
  const focused = direction.focus && state.focus !== null && state.characters.length >= 2
    ? state.characters.find((character) => character.alias === state.focus || findCharacter(characters, state.focus!)?.alias === character.alias)?.alias
    : undefined;
  const speaker = speakerLabel(characters, state.dialogue?.speaker);
  const face = messageFace(root, characters, state);
  // The project's own HUD when it has one; otherwise the engine's built-in look.
  const projectHud = useProjectHud();
  // Depth, a roll, depth of field or sway: each layer through the camera at its own depth (lib/story/camera-depth.ts).
  const deep = hasDepth(state) ? {...restingCamera, ...state.camera} : null;
  const depthAt = (target: string) => {
    const depths = state.depths ?? {};
    if (Object.hasOwn(depths, target)) return depths[target]!;
    const alias = findCharacter(characters, target)?.alias;
    const written = Object.keys(depths).find((key) => alias !== undefined && findCharacter(characters, key)?.alias === alias);
    return written === undefined ? 0 : depths[written]!;
  };

  return (
    <div ref={ref} className={cn("relative flex items-center justify-center overflow-hidden", className)}>
      <style>{keyframes}</style>
      {scale > 0 && (
        // No background yet: a neutral backdrop (never black, never a logo), so a character reads against it.
        <div className={cn("relative isolate shrink-0 overflow-hidden", state.background ? "bg-black" : "bg-[linear-gradient(160deg,#2b2e37_0%,#1c1e25_55%,#121318_100%)]")} style={{width: width * scale, height: height * scale}}>
          <div
            className="absolute top-0 left-0 origin-top-left"
            style={{
              width, height, filter,
              // With depth, a roll or depth of field (engine 3072e160), each layer draws through the camera at its own depth.
              transform: deep ? `scale(${scale})` : `scale(${scale}) translate(${state.camera.x + width / 2}px, ${state.camera.y + height / 2}px) scale(${state.camera.zoom}) translate(${-width / 2}px, ${-height / 2}px)`,
              transformOrigin: "0 0",
              transition: deep ? undefined : "transform 300ms var(--ease-out), filter 300ms",
            }}
          >
            {background && (
              <DepthLayer camera={deep} depth={depthAt("bg")} width={width} height={height} cover>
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
              </DepthLayer>
            )}
            {state.images.filter((image) => image.z < 0).map((image) => <Layer key={image.name} image={image} resolve={resolve} />)}
            {dressing.particles.back && <ParticleLayer particles={dressing.particles.back} width={width * scale} height={height * scale} className="pointer-events-none absolute inset-0" style={{width, height}} />}
            {drawingOrder(state.characters).map((character) => {
              const info = findCharacter(characters, character.alias);
              const src = character.asset
                ? resolve("sprite", character.asset) ?? join(root, character.asset)
                : expressionPath(root, info, character.expression);
              // As the Player's Stage: native size × scale, its anchor point
              // (stage.anchor across the picture) on its position or its share
              // of the arranged stage, standing on the bottom edge; offstage
              // just outside the screen. A scale or y the Story leaves out is
              // the character's own size.
              const stage = info?.doc?.stage;
              const anchor = anchorOf(info);
              const shift = character.offstage === "left" ? "-100%" : character.offstage === "right" ? "0%" : `${-anchor * 100}%`;
              const dimmed = focused !== undefined && character.alias !== focused;
              const style = {
                left: (character.offstage === "left" ? 0 : character.offstage === "right" ? width : width * character.at) + (character.x ?? 0),
                bottom: -(character.y ?? stage?.y ?? 0),
                transform: `translateX(${shift}) scale(${(character.scale ?? stage?.scale ?? 1) * (dimmed ? 0.985 : 1)}) rotate(${character.rotate ?? 0}deg)${character.flip ? " scaleX(-1)" : ""}`,
                transformOrigin: `${anchor * 100}% 100%`,
                // 78% and a touch cool, as the Player's focus draws the others.
                filter: dimmed ? "brightness(0.78) saturate(0.9) hue-rotate(-4deg)" : undefined,
                transition: "left 300ms var(--ease-out), transform 320ms var(--ease-out), filter 300ms var(--ease-out)",
                animation: fade,
              };
              const drawn = src?.endsWith(".pxportrait") ? (
                <LayeredPortrait key={character.alias} path={src} root={root} className="absolute" style={style} />
              ) : !src ? (
                // A character without art yet: a quiet stand-in at its slot.
                <div key={character.alias} className="absolute flex items-start justify-center rounded-t-[40%] bg-gradient-to-b from-white/14 to-white/4 pt-[6%] text-white/60"
                  style={{...style, width: width * 0.2, height: height * 0.78, fontSize: 34}}>
                  {info?.displayName ?? character.alias}
                </div>
              ) : (
                <img key={character.alias} src={fileUrl(src)} alt={character.alias} draggable={false} className="absolute max-w-none" style={style} />
              );
              if (!deep) return drawn;
              return <DepthLayer key={character.alias} camera={deep} depth={depthAt(character.alias)} width={width} height={height}>{drawn}</DepthLayer>;
            })}
            {dressing.particles.front && <ParticleLayer particles={dressing.particles.front} width={width * scale} height={height * scale} className="pointer-events-none absolute inset-0" style={{width, height}} />}
            {children}
            {state.images.filter((image) => image.z >= 0).map((image) => <Layer key={image.name} image={image} resolve={resolve} />)}
          </div>
          {/* Over the stage, under the message window: the tone, the mask, the bars and curtain, the caption. */}
          {tone && <ToneLayers look={tone} />}
          {dressing.mask && <MaskLayer mask={dressing.mask} width={width} height={height} resolveImage={(name) => resolve("bg", name)} />}
          <CoverLayers dressing={dressing} height={height * scale} />
          {dressing.caption && (
            <div className="pointer-events-none absolute top-0 left-0 origin-top-left" style={{width, height, transform: `scale(${scale})`}}>
              <CaptionLayer caption={dressing.caption} width={width} height={height} />
            </div>
          )}
          {showWindow && state.hudVisible && (state.nvl || state.dialogue) && (
            projectHud ? (
              <ProjectHudLayer
                doc={projectHud}
                width={width * scale}
                height={height * scale}
                line={{
                  speaker: state.nvl ? null : speaker.name,
                  speakerColor: speaker.color,
                  speakerStyle: speaker.style,
                  text: state.dialogue ? revealed(state.dialogue.text, reveal) : "",
                  nvl: !!state.nvl,
                  nvlText: (state.nvl ?? []).map((line, index, all) => {
                    const label = speakerLabel(characters, line.speaker).name;
                    const text = index === all.length - 1 ? revealed(line.text, reveal) : stripMarkup(line.text);
                    return label ? `【${label}】${text}` : text;
                  }).join("\n\n"),
                  waiting: reveal === undefined || (state.dialogue ? reveal >= stripMarkup(state.dialogue.text).length : true),
                }}
              />
            ) : (
              <BuiltinHud state={state} width={width} height={height} scale={scale} reveal={reveal} speaker={speaker} face={face} root={root} characters={characters} />
            )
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

/**
 * The Player's built-in HUD as the engine lays it out (BuiltinUiPackage.cpp,
 * engine 33f9258a) on its 1280 x 720 design, scaled: a message window that
 * fades in from the picture over 100 px and stays deep under the words
 * (#020408 at 82 to 92%), a name plate (a white wash fading to the right with
 * a bright left edge), the name and the line with a soft shadow, the quick
 * menu on the name's row and a ▼ while the line waits; a chapter's title on a
 * plate in the name plate's style at the top left, as it slides in.
 */
function BuiltinHud({state, width, height, scale, reveal, speaker, face, root, characters}: {
  state: StageState;
  width: number;
  height: number;
  scale: number;
  reveal?: number;
  speaker: {name: string | null; color?: string};
  face: string | undefined;
  root: string;
  characters: readonly CharacterInfo[];
}) {
  const quick = ["Auto", "Skip", "Log", "Q.Save", "Q.Load", "Save", "Load", "Config", "Hide"];
  const waiting = state.dialogue ? reveal === undefined || reveal >= stripMarkup(state.dialogue.text).length : false;
  // Design pixels (1280 x 720) to the stage's.
  const d = Math.min(width / 1280, height / 720);
  const shadow = `0 ${d}px ${2 * d}px rgb(0 0 0 / 0.65)`;
  const chapter = state.events.includes("chapter") && state.chapter ? state.chapter : null;
  return (
    <div className="pointer-events-none absolute top-0 left-0 origin-top-left text-white" style={{width, height, transform: `scale(${scale})`}}>
      {chapter && (
        <div className="absolute flex items-center" style={{left: 40 * d, top: 28 * d, height: 40 * d}}>
          <div className="absolute inset-y-0 left-0" style={{width: 360 * d, background: "rgb(0 0 0 / 0.74)"}} />
          <div className="absolute inset-y-0" style={{left: 360 * d, width: 200 * d, background: "linear-gradient(to right, rgb(0 0 0 / 0.74), transparent)"}} />
          <div className="absolute" style={{left: 0, top: 6 * d, width: 3 * d, height: 28 * d, background: "rgb(255 255 255 / 0.85)"}} />
          <span className="relative truncate font-bold" style={{paddingLeft: 22 * d, maxWidth: 542 * d, fontSize: 16 * d, letterSpacing: d, textShadow: `0 ${d}px ${2 * d}px rgb(0 0 0 / 0.6)`}}>{chapter}</span>
        </div>
      )}
      {state.nvl ? (
        <div className="absolute inset-0 bg-black/60" style={{padding: `${height * 0.07}px ${width * 0.12}px`, fontSize: height * 0.027}}>
          {state.nvl.map((line, index) => {
            const last = index === state.nvl!.length - 1;
            const label = speakerLabel(characters, line.speaker);
            return (
              <p key={index} className="font-semibold whitespace-pre-wrap" style={{marginBottom: "0.9em", lineHeight: 1.7}}>
                {label.name && <span style={{color: label.color ?? "#FFFFFF"}}>【{label.name}】</span>}
                {last ? revealed(line.text, reveal) : stripMarkup(line.text)}
              </p>
            );
          })}
        </div>
      ) : state.dialogue && (
        <div className="absolute right-0 bottom-0 left-0" style={{height: 246 * d}}>
          <div className="absolute inset-x-0 top-0" style={{height: 100 * d, background: "linear-gradient(to bottom, rgb(2 4 8 / 0), rgb(2 4 8 / 0.82))"}} />
          <div className="absolute inset-x-0 bottom-0" style={{top: 100 * d, background: "linear-gradient(to bottom, rgb(2 4 8 / 0.82), rgb(2 4 8 / 0.92))"}} />
          {speaker.name && (
            <>
              <div className="absolute" style={{left: 148 * d, top: 70 * d, width: 340 * d, height: 36 * d, background: "linear-gradient(to right, rgb(255 255 255 / 0.15), rgb(255 255 255 / 0))"}} />
              <div className="absolute" style={{left: 148 * d, top: 74 * d, width: 3 * d, height: 28 * d, background: "rgb(255 255 255 / 0.85)"}} />
            </>
          )}
          <div className="absolute flex" style={{left: (1280 - 24 - quick.length * 72) * d, top: 72 * d, height: 32 * d}}>
            {quick.map((label) => <span key={label} className="flex items-center justify-center font-bold text-white/78" style={{width: 72 * d, fontSize: 14 * d}}>{label}</span>)}
          </div>
          {face && (
            face.endsWith(".pxportrait")
              ? <LayeredPortrait path={face} root={root} fit={118 * d} className="absolute" style={{left: 24 * d, top: 114 * d}} />
              : <img src={fileUrl(face)} alt="" draggable={false} className="absolute object-contain" style={{left: 24 * d, top: 114 * d, height: 118 * d, maxWidth: 118 * d}} />
          )}
          {speaker.name && (
            <p className="absolute flex items-center truncate font-bold" style={{left: 164 * d, top: 70 * d, width: 420 * d, height: 36 * d, color: speaker.color ?? "#FFFFFF", fontSize: 21 * d, textShadow: shadow}}>{speaker.name}</p>
          )}
          <p className="absolute whitespace-pre-wrap" style={{left: 164 * d, top: 114 * d, width: 952 * d, height: 118 * d, fontSize: 24 * d, lineHeight: 1.5, textShadow: shadow}}>{revealed(state.dialogue.text, reveal)}</p>
          {waiting && <span className="absolute text-white/80" style={{left: 1120 * d, top: 200 * d, fontSize: 13 * d}}>▼</span>}
        </div>
      )}
    </div>
  );
}
