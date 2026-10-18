import {memo, useEffect, useMemo, useState, type CSSProperties} from "react";
import {Clapperboard, ImageIcon, ToggleLeft} from "lucide-react";
import {fileUrl} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import type {Box, ResolvedScene} from "@/lib/screens/resolve";
import {defaultFontSize} from "@/lib/screens/resolve";
import {modalPanel} from "@/lib/screens/ops";
import {num, record, str, type JsonValue} from "@/lib/screens/model";
import {lookup, type MockState} from "@/lib/screens/mock";

// Draws a resolved screen as positioned DOM boxes at game resolution; the
// canvas scales the whole stage. It is an authoring view of what the Player
// draws (appearance, text, images, sliders, item templates), not the Player.

const fontFamilies = new Map<string, string>();
const fontLoads = new Map<string, Promise<void>>();

/**
 * Registers a project font file once and returns its CSS family name.
 * `url` loads the font from there instead (a preset's bundled font).
 */
export function useProjectFont(path: string | undefined, url?: string): string | undefined {
  const root = useProject((state) => state.root);
  const absolute = url ?? (path ? (/^[A-Za-z]:|^\//u.test(path) ? path : `${root}/${path}`) : undefined);
  const [, setLoaded] = useState(0);
  useEffect(() => {
    if (!absolute || fontLoads.has(absolute)) return;
    const family = `pxfont-${fontFamilies.size + 1}`;
    fontFamilies.set(absolute, family);
    const face = new FontFace(family, `url("${url ?? fileUrl(absolute)}")`);
    const load = face.load().then((loaded) => {
      document.fonts.add(loaded);
      setLoaded((value) => value + 1);
    }).catch(() => undefined);
    fontLoads.set(absolute, load);
  }, [absolute]);
  return absolute ? fontFamilies.get(absolute) : undefined;
}

const imageSizes = new Map<string, {w: number; h: number}>();
function useImageSize(url: string | undefined) {
  const [size, setSize] = useState(url ? imageSizes.get(url) : undefined);
  useEffect(() => {
    if (!url) return;
    const known = imageSizes.get(url);
    if (known) {
      setSize(known);
      return;
    }
    const image = new Image();
    image.onload = () => {
      const value = {w: image.naturalWidth, h: image.naturalHeight};
      imageSizes.set(url, value);
      setSize(value);
    };
    image.src = url;
  }, [url]);
  return size;
}

export interface RenderContext {
  root: string;
  mock: MockState | null;
  /** Theme font for nodes without a `font`. */
  themeFont?: string;
  hover: string | null;
  interaction: "none" | "hover" | "pressed";
  /** Faint drawing of nodes hidden at start, while designing. */
  design: boolean;
  /** Bumps file URLs when assets change on disk. */
  revision: number;
  /** A URL for a file the project does not have yet (a library preset's art and fonts). */
  resolveAsset?: (path: string) => string | undefined;
}

export function assetUrl(context: RenderContext, path: string | undefined): string | undefined {
  if (!path) return undefined;
  const bundled = context.resolveAsset?.(path);
  if (bundled) return bundled;
  const absolute = /^[A-Za-z]:|^\//u.test(path) ? path : `${context.root}/${path}`;
  return fileUrl(absolute, context.revision);
}

function cssColor(value: JsonValue | undefined): string | undefined {
  return typeof value === "string" && /^#?[0-9a-f]{3,8}$/iu.test(value) ? (value.startsWith("#") ? value : `#${value}`) : undefined;
}

function boxStyle(box: Box, context: RenderContext, state: "normal" | "hover" | "pressed"): CSSProperties {
  const style = record(box.node.props.style) ?? {};
  const css: CSSProperties = {};
  const hovering = state !== "normal";
  const background = cssColor(hovering ? style.hoverBackgroundColor ?? style.backgroundColor : style.backgroundColor);
  const gradient = cssColor(style.gradientColor);
  if (background && gradient) css.background = `linear-gradient(${style.gradientDirection === "horizontal" ? "to right" : "to bottom"}, ${background}, ${gradient})`;
  else if (background) css.background = background;
  if (typeof style.cornerRadius === "number") css.borderRadius = style.cornerRadius;
  const borderColor = cssColor(hovering ? style.hoverBorderColor ?? style.borderColor : style.borderColor);
  if (typeof style.borderWidth === "number" && style.borderWidth > 0 && borderColor) css.boxShadow = `inset 0 0 0 ${style.borderWidth}px ${borderColor}`;
  const shadow = cssColor(style.shadowColor);
  if (shadow) {
    const drop = `${num(style.shadowOffsetX, 0)}px ${num(style.shadowOffsetY, 4)}px ${num(style.shadowBlur, 12)}px ${shadow}`;
    css.boxShadow = css.boxShadow ? `${css.boxShadow}, ${drop}` : drop;
  }
  const color = cssColor(hovering ? style.hoverTextColor ?? style.textColor : style.textColor);
  if (color) css.color = color;
  if (state === "pressed") css.filter = "brightness(0.85)";
  void context;
  return css;
}

function alignment(value: JsonValue | undefined, fallback: "start" | "center" | "end"): "start" | "center" | "end" {
  return value === "Left" || value === "Top" ? "start" : value === "Center" ? "center" : value === "Right" || value === "Bottom" ? "end" : fallback;
}

function TextContent({box, context, center}: {box: Box; context: RenderContext; center?: boolean}) {
  const props = box.node.props;
  const family = useProjectFont(str(props.font), str(props.font) ? context.resolveAsset?.(str(props.font)!) : undefined);
  if (box.text === undefined || box.text === "") return null;
  const fontSize = num(props.fontSize, defaultFontSize);
  const outline = num(props.outlineSize, 0);
  const outlineColor = cssColor(props.outlineColor) ?? "#000000";
  const horizontal = alignment(props.horizontalAlignment, center ? "center" : "start");
  const vertical = alignment(props.verticalAlignment, center ? "center" : "start");
  const vertical90 = props.vertical === true;
  const text = props.markup !== undefined || box.node.type === "RichTextLabel" ? stripMarkup(box.text) : box.text;
  return (
    <div
      className="absolute inset-0 flex"
      style={{
        justifyContent: horizontal === "start" ? "flex-start" : horizontal === "end" ? "flex-end" : "center",
        alignItems: vertical === "start" ? "flex-start" : vertical === "end" ? "flex-end" : "center",
        textAlign: horizontal === "start" ? "left" : horizontal === "end" ? "right" : "center",
      }}
    >
      <span
        style={{
          fontSize, lineHeight: 1.35, fontFamily: family ?? context.themeFont ?? undefined,
          letterSpacing: typeof props.letterSpacing === "number" ? props.letterSpacing : undefined,
          whiteSpace: props.wrap === true ? "pre-wrap" : "pre",
          overflowWrap: props.wrap === true ? "anywhere" : undefined,
          WebkitTextStroke: outline > 0 ? `${outline * 2}px ${outlineColor}` : undefined,
          paintOrder: outline > 0 ? "stroke fill" : undefined,
          writingMode: vertical90 ? "vertical-rl" : undefined,
          opacity: box.placeholder ? 0.45 : undefined,
          fontStyle: box.placeholder ? "italic" : undefined,
          width: props.wrap === true ? "100%" : undefined,
        }}
      >
        {text}
      </span>
    </div>
  );
}

/** RichTextLabel markup ([ruby=よみ]漢字[/ruby], [b]...) shown as plain text. */
function stripMarkup(text: string): string {
  return text.replace(/\[\/?[a-z]+(?:=[^\]]*)?\]/giu, "");
}

/** Nine-slice props (`slice` in image pixels, `sliceScale`, `sliceCenter`) as CSS border-image, or null. */
function nineSlice(props: Record<string, JsonValue | undefined>): {margins: number[]; scale: number; center: boolean} | null {
  const slice = props.slice;
  const margins = typeof slice === "number" ? [slice, slice, slice, slice] : Array.isArray(slice) && slice.length === 4 && slice.every((value) => typeof value === "number") ? slice as number[] : null;
  if (!margins) return null;
  return {margins, scale: num(props.sliceScale, 1), center: props.sliceCenter !== false};
}

function SlicedFill({url, slice, opacity}: {url: string; slice: {margins: number[]; scale: number; center: boolean}; opacity?: number}) {
  const [left, top, right, bottom] = slice.margins as [number, number, number, number];
  return (
    <div
      className="pointer-events-none absolute inset-0"
      style={{
        borderStyle: "solid", borderColor: "transparent", opacity,
        borderWidth: `${top * slice.scale}px ${right * slice.scale}px ${bottom * slice.scale}px ${left * slice.scale}px`,
        borderImage: `url("${url}") ${top} ${right} ${bottom} ${left}${slice.center ? " fill" : ""} / ${top * slice.scale}px ${right * slice.scale}px ${bottom * slice.scale}px ${left * slice.scale}px stretch`,
      }}
    />
  );
}

function ImageFill({url, scaleMode, region, opacity, rect}: {url: string; scaleMode?: string; region?: number[]; opacity?: number; rect: {w: number; h: number}}) {
  const natural = useImageSize(region ? url : undefined);
  if (region && natural && region[2]! > 0 && region[3]! > 0) {
    const sx = rect.w / region[2]!;
    const sy = rect.h / region[3]!;
    return (
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `url("${url}")`, backgroundRepeat: "no-repeat",
          backgroundSize: `${natural.w * sx}px ${natural.h * sy}px`, backgroundPosition: `${-region[0]! * sx}px ${-region[1]! * sy}px`, opacity,
        }}
      />
    );
  }
  const fit = scaleMode === "Fill" ? "cover" : scaleMode === "Fit" ? "contain" : scaleMode === "Original" ? "none" : "fill";
  return <img src={url} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full select-none" style={{objectFit: fit, objectPosition: scaleMode === "Original" ? "left top" : undefined, opacity}} />;
}

function Placeholder({icon: Icon, label}: {icon: typeof ImageIcon; label?: string}) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 overflow-hidden text-white/35" style={{background: "repeating-linear-gradient(45deg, #ffffff08 0 10px, #ffffff03 10px 20px)", outline: "1px dashed #ffffff26", outlineOffset: -1}}>
      <Icon style={{width: "min(30%, 64px)", height: "min(30%, 64px)"}} strokeWidth={1.25} />
      {label && <span style={{fontSize: "max(12px, min(5vw, 18px))"}} className="max-w-full truncate px-2">{label}</span>}
    </div>
  );
}

function skinNormal(skin: JsonValue | undefined): string | undefined {
  if (typeof skin === "string") return skin ? `${skin}-normal.png` : undefined;
  const object = record(skin);
  if (object && typeof object.base === "string") return `${object.base}-normal${typeof object.extension === "string" ? object.extension : ".png"}`;
  return undefined;
}

function sliderValue(box: Box, context: RenderContext): number {
  const props = box.node.props;
  const min = num(props.minimum, 0);
  const max = num(props.maximum, 100);
  let value = num(props.value, (min + max) / 2);
  if (context.mock) {
    const name = str(props.name) ?? "";
    const named: Record<string, string> = {Master: "settings.masterValue", BGM: "settings.bgmValue", SE: "settings.seValue", Voice: "settings.voiceValue", TextSpeed: "settings.textSpeedValue"};
    const option = str(props.option);
    const mocked = named[name] ? lookup(context.mock, named[name]!) : option ? lookup(context.mock, `options.${option}`) : undefined;
    if (typeof mocked === "number") value = mocked;
  }
  return max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
}

function Content({box, context, state}: {box: Box; context: RenderContext; state: "normal" | "hover" | "pressed"}) {
  const props = box.node.props;
  const runtime = record(props.runtimeProperties);
  switch (box.node.type) {
    case "Text":
    case "RichTextLabel":
      return <TextContent box={box} context={context} />;
    case "Button":
      return <TextContent box={box} context={context} center />;
    case "TextureButton":
    case "KeyBindingButton":
    case "WheelBindingButton": {
      const path = state === "pressed" ? str(props.pressedPath) ?? str(props.hoverPath) ?? str(props.normalPath)
        : state === "hover" ? str(props.hoverPath) ?? str(props.normalPath) : str(props.normalPath);
      const url = assetUrl(context, path);
      return (
        <>
          {url ? (nineSlice(props) ? <SlicedFill url={url} slice={nineSlice(props)!} /> : <ImageFill url={url} scaleMode={str(props.scaleMode) ?? "Stretch"} rect={box.rect} />)
            : box.node.type === "TextureButton" && !box.text ? <Placeholder icon={ImageIcon} label={str(props.name)} /> : null}
          <TextContent box={box} context={context} center />
        </>
      );
    }
    case "Image": {
      const url = assetUrl(context, str(props.path) ?? str(runtime?.path));
      const region = Array.isArray(props.region) ? props.region as number[] : undefined;
      const opacity = typeof props.opacity === "number" ? props.opacity : undefined;
      if (url && nineSlice(props)) return <SlicedFill url={url} slice={nineSlice(props)!} opacity={opacity} />;
      return url ? <ImageFill url={url} scaleMode={str(props.scaleMode) ?? "Fit"} region={region} opacity={opacity} rect={box.rect} /> : <Placeholder icon={ImageIcon} label={str(props.name)} />;
    }
    case "ColorRect":
      return <div className="absolute inset-0" style={{background: cssColor(props.color), borderRadius: "inherit"}} />;
    case "Motion":
      return <Placeholder icon={Clapperboard} label={str(props.path)?.split("/").pop() || "Motion"} />;
    case "SpriteText": {
      const glyphs = Array.isArray(props.glyphs) ? props.glyphs.map((glyph) => record(glyph)).filter(Boolean) as Record<string, JsonValue>[] : [];
      const text = box.text ?? str(props.text) ?? "";
      const advance = num(props.advance, 0);
      let x = 0;
      return (
        <>
          {[...text].map((character, index) => {
            const glyph = glyphs.find((item) => item.character === character);
            const left = x;
            x += advance || num(glyph?.width, 0);
            if (!glyph) return null;
            const url = assetUrl(context, str(glyph.path));
            return url ? <img key={index} src={url} alt="" draggable={false} className="absolute" style={{left: left + num(glyph.x, 0), top: num(glyph.y, 0), width: num(glyph.width, 0), height: num(glyph.height, 0)}} /> : null;
          })}
          {glyphs.length === 0 && <Placeholder icon={ImageIcon} label={text} />}
        </>
      );
    }
    case "Slider": {
      const fraction = sliderValue(box, context);
      const rail = assetUrl(context, str(props.railPath));
      const knob = assetUrl(context, str(props.knobPath));
      const railHeight = num(props.railHeight, rail ? box.rect.h : Math.max(4, box.rect.h * 0.18));
      const knobSize = num(props.knobSize, Math.max(12, box.rect.h * 0.7));
      return (
        <>
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 overflow-hidden rounded-full" style={{height: railHeight, background: rail ? undefined : "#FFFFFF33"}}>
            {rail ? <img src={rail} alt="" draggable={false} className="absolute inset-0 size-full" style={{clipPath: props.fillRailToValue === true ? `inset(0 ${(1 - fraction) * 100}% 0 0)` : undefined}} />
              : <div className="h-full rounded-full" style={{width: `${fraction * 100}%`, background: "#FFFFFFCC"}} />}
          </div>
          <div className="absolute top-1/2" style={{left: `calc(${fraction * 100}% - ${knobSize / 2}px)`, width: knobSize, height: knobSize, transform: "translateY(-50%)"}}>
            {knob ? <img src={knob} alt="" draggable={false} className="size-full" /> : <div className="size-full rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.5)]" />}
          </div>
        </>
      );
    }
    case "Toggle":
    case "Radio": {
      const skin = box.node.type === "Toggle" ? props.off : props.skin;
      const url = assetUrl(context, skinNormal(skin));
      return url ? <ImageFill url={url} scaleMode="Stretch" rect={box.rect} /> : <Placeholder icon={ToggleLeft} />;
    }
    case "TextField": {
      const text = box.text ?? "";
      return (
        <div className="absolute inset-0 flex items-center overflow-hidden" style={{paddingInline: Math.max(6, box.rect.h * 0.25)}}>
          <span style={{fontSize: num(props.fontSize, defaultFontSize), opacity: props.placeholder !== undefined && !props.text ? 0.45 : 1, whiteSpace: "pre"}}>{text}</span>
        </div>
      );
    }
    case "Modal": {
      const backdrop = assetUrl(context, str(props.backdropPath));
      const panel = modalPanel(box);
      return (
        <>
          {backdrop ? <ImageFill url={backdrop} scaleMode="Stretch" rect={box.rect} /> : <div className="absolute inset-0" style={{background: cssColor(props.backdropColor) ?? "#00000099"}} />}
          <div className="absolute" style={{left: panel.x - box.rect.x, top: panel.y - box.rect.y, width: panel.w, height: panel.h, outline: context.design ? "1px dashed #ffffff30" : undefined}} />
        </>
      );
    }
    case "Control": {
      const color = record(runtime?.color);
      if (str(props.runtimeType) === "ColorRect" && typeof color?.value === "string") return <div className="absolute inset-0" style={{background: cssColor(color.value)}} />;
      if (str(props.runtimeType) === "TextureRect" && typeof runtime?.path === "string") {
        const url = assetUrl(context, runtime.path);
        return url ? <ImageFill url={url} scaleMode={str(runtime.scaleMode) ?? "Fit"} rect={box.rect} /> : null;
      }
      return box.text ? <TextContent box={box} context={context} center /> : null;
    }
    default:
      return null;
  }
}

function Cells({box, context}: {box: Box; context: RenderContext}) {
  if (!box.cells?.length) return null;
  const fontSize = Math.max(14, Math.min(28, (box.cells[0]?.rect.h ?? 60) * 0.26));
  return (
    <>
      {box.cells.map((cell, index) => {
        const left = cell.rect.x - box.rect.x;
        const top = cell.rect.y - box.rect.y;
        const item = cell.item;
        const style: CSSProperties = {left, top, width: cell.rect.w, height: cell.rect.h, fontSize, fontFamily: context.themeFont};
        // data-cell: the animation preview plays list item transitions on these, in order.
        if (cell.kind === "entries") {
          return (
            <div key={index} data-cell={index} className="absolute flex gap-[1em] overflow-hidden px-[0.5em]" style={style}>
              <span className="w-[7em] shrink-0 truncate" style={{color: "#F6E6BEE6"}}>{String(item.speaker ?? "")}</span>
              <span className="min-w-0 flex-1" style={{color: "#FFFFFFD9"}}>{String(item.text ?? "")}</span>
            </div>
          );
        }
        if (cell.kind === "choices") {
          return <div key={index} data-cell={index} className="absolute flex items-center justify-center rounded-[0.4em]" style={{...style, background: "#000000A6", color: "#FFFFFFE6", boxShadow: "inset 0 0 0 1px #FFFFFF26"}}>{String(item.text ?? "")}</div>;
        }
        if (cell.kind === "gallery") {
          return <div key={index} data-cell={index} className="absolute flex items-end overflow-hidden rounded-[0.3em] p-[0.4em]" style={{...style, background: item.locked ? "#FFFFFF0A" : "#FFFFFF1A", color: "#FFFFFFB3", fontSize: fontSize * 0.8}}>{item.locked ? "🔒" : String(item.title ?? "")}</div>;
        }
        return (
          <div key={index} data-cell={index} className="absolute flex flex-col justify-center gap-[0.2em] overflow-hidden rounded-[0.3em] px-[0.8em]" style={{...style, background: "#FFFFFF12", boxShadow: "inset 0 0 0 1px #FFFFFF1F", color: "#FFFFFFD9", fontSize: fontSize * 0.75}}>
            <span style={{color: "#FFFFFF80"}}>No.{String(item.number ?? index + 1)}</span>
            <span className="truncate" style={{fontSize: fontSize * 0.9}}>{item.occupied ? String(item.title ?? "") : "—"}</span>
            {Boolean(item.occupied) && <span style={{color: "#FFFFFF8C"}}>{String(item.subtitle ?? "")}</span>}
          </div>
        );
      })}
    </>
  );
}

const NodeBox = memo(function NodeBox({box, context, opacity}: {box: Box; context: RenderContext; opacity: number}) {
  const hovered = context.hover === box.id;
  const state: "normal" | "hover" | "pressed" = hovered && context.interaction !== "none" ? context.interaction : "normal";
  const style = boxStyle(box, context, state);
  const clip = box.clip;
  const clipPath = clip
    ? `inset(${Math.max(0, clip.y - box.rect.y)}px ${Math.max(0, box.rect.x + box.rect.w - clip.x - clip.w)}px ${Math.max(0, box.rect.y + box.rect.h - clip.y - clip.h)}px ${Math.max(0, clip.x - box.rect.x)}px)`
    : undefined;
  const faint = context.design && box.startsHidden;
  return (
    <div
      data-node={box.ghost ? undefined : box.id}
      data-box-id={box.id}
      data-box-order={box.order}
      className="pointer-events-none absolute"
      style={{
        left: box.rect.x, top: box.rect.y, width: box.rect.w, height: box.rect.h,
        ...style,
        opacity: opacity * (faint ? 0.35 : 1) * (box.ghost ? 0.85 : 1),
        clipPath,
        color: style.color ?? "#FFFFFFE6",
      }}
    >
      <Content box={box} context={context} state={state} />
      <Cells box={box} context={context} />
    </div>
  );
});

/** Effective opacity: own style.opacity times every ancestor's. */
function opacities(scene: ResolvedScene): Map<Box, number> {
  const result = new Map<Box, number>();
  const byIdAll = new Map<string, Box>();
  for (const box of scene.boxes) if (!box.ghost) byIdAll.set(box.id, box);
  const own = (box: Box) => num(record(box.node.props.style)?.opacity, 1);
  for (const box of scene.boxes) {
    let value = own(box);
    let parent = box.parentId ? byIdAll.get(box.parentId) : undefined;
    while (parent) {
      value *= own(parent);
      parent = parent.parentId ? byIdAll.get(parent.parentId) : undefined;
    }
    result.set(box, value);
  }
  return result;
}

export function SceneLayer({scene, context}: {scene: ResolvedScene; context: RenderContext}) {
  const alpha = useMemo(() => opacities(scene), [scene]);
  return (
    <>
      {scene.boxes.map((box, index) => {
        if (box.editorHidden || !box.shown) return null;
        return <NodeBox key={`${box.id}:${index}`} box={box} context={context} opacity={alpha.get(box) ?? 1} />;
      })}
    </>
  );
}

/** Size of a game-resolution stage scaled into a box (for thumbnails). */
export function fitScale(width: number, height: number, boxWidth: number, boxHeight: number) {
  return Math.min(boxWidth / width, boxHeight / height);
}

