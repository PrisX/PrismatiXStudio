import {memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject} from "react";
import {Clapperboard, ImageIcon, ToggleLeft} from "lucide-react";
import {slotLine} from "@/lib/screens/slot-card";
import {fileUrl} from "@/lib/host/bridge";
import {fileVersion} from "@/lib/project/file-versions";
import {useProject} from "@/lib/project/store";
import type {Box, ResolvedScene} from "@/lib/screens/resolve";
import {defaultFontSize} from "@/lib/screens/resolve";
import {modalPanel} from "@/lib/screens/ops";
import {num, paddingSides, record, str, type JsonValue} from "@/lib/screens/model";
import {lookup, type MockState} from "@/lib/screens/mock";
import {fitPolicy, fitText, textArea} from "@/lib/screens/text-fit";
import {fauxBoldPx, fauxItalicDegrees, maxOutlineSize, textGradientOf, textShadowOf} from "@/lib/screens/text-effects";
import {controlTypes, stateLook, type ControlState} from "@/lib/screens/control-states";

// Draws a resolved screen as positioned DOM boxes at game resolution; the
// canvas scales the whole stage. It is an authoring view of what the Player
// draws (appearance, text, images, sliders, item templates), not the Player.

const fontFamilies = new Map<string, string>();
/** Each font file's load: true once its face is in the document, false when it failed. */
const fontLoads = new Map<string, Promise<boolean>>();
/** Family names are never reused, also after a failed load is forgotten. */
let fontCount = 0;

/**
 * Registers a project font file once and returns its CSS family name.
 * `url` loads the font from there instead (a preset's bundled font).
 */
export function useProjectFont(path: string | undefined, url?: string): string | undefined {
  const root = useProject((state) => state.root);
  const absolute = url ?? (path ? (/^[A-Za-z]:|^\//u.test(path) ? path : `${root}/${path}`) : undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [absolute]);
  useEffect(() => {
    if (!absolute) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A load that failed is asked for again; one that worked draws again through fontsChanged (useSyncExternalStore below).
    const settle = (load: Promise<boolean>) => void load.then((ok) => {
      if (alive && !ok && attempt < retryDelays.length) timer = setTimeout(() => alive && setAttempt(attempt + 1), retryDelays[attempt]);
    });
    const pending = fontLoads.get(absolute);
    if (pending) {
      settle(pending);
    } else {
      fontCount += 1;
      const family = `pxfont-${fontCount}`;
      fontFamilies.set(absolute, family);
      const face = new FontFace(family, `url("${retryUrl(url ?? fileUrl(absolute), attempt)}")`);
      const load = face.load().then((loaded) => {
        document.fonts.add(loaded);
        fontsChanged();
        return true;
      }).catch(() => {
        // Not kept: asked for again a few times (the bridge was busy, or the file was written after its screen), then on the next use.
        fontLoads.delete(absolute);
        fontFamilies.delete(absolute);
        return false;
      });
      fontLoads.set(absolute, load);
      settle(load);
    }
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [absolute, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  useSyncExternalStore(subscribeFonts, () => fontVersion);
  return absolute ? fontFamilies.get(absolute) : undefined;
}

// Optical vertical centring, as the Player draws it ---------------------------------
//
// The Player centres a vertically centred caption on its letters rather than on
// the font's line box (Renderer2D::OpticalCenterOffset): the ink of 中 when the
// text has CJK, kana or Hangul, else of H, sits on the box's middle. Here each
// line is moved by the same rule: a hidden probe line in the caption's font
// shows where the browser puts the baseline (a zero-size inline-block sits on
// it), a canvas measures the reference glyph's ink, and the lift moves that
// ink's middle onto the middle of the line. Per font and line height; cached.

let fontVersion = 0;
const fontListeners = new Set<() => void>();
const lifts = new Map<string, number>();
const baselines = new Map<string, number>();
let inkCanvas: CanvasRenderingContext2D | null | undefined;

/** A project font finished loading: measurements in the fallback font are stale. */
function fontsChanged() {
  fontVersion += 1;
  lifts.clear();
  baselines.clear();
  for (const listener of fontListeners) listener();
}
function subscribeFonts(listener: () => void) {
  fontListeners.add(listener);
  return () => fontListeners.delete(listener);
}

/** CJK ideographs, kana, Hangul and fullwidth forms (U+2E80 and up, not variation selectors), as the Player decides. */
function hasIdeographs(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0)!;
    if (code >= 0x2e80 && !(code >= 0xfe00 && code <= 0xfe0f)) return true;
  }
  return false;
}

/**
 * Pixels (negative is up) that put the letters of a line of `text` on the
 * middle of the line, in the CSS `font` with the CSS `lineHeight` ("1.35",
 * "normal").
 */
export function opticalLift(text: string, font: string, fontSize: number, lineHeight: string): number {
  const reference = hasIdeographs(text) ? "中" : "H";
  const key = `${font}|${lineHeight}|${reference}`;
  const known = lifts.get(key);
  if (known !== undefined) return known;
  inkCanvas ??= document.createElement("canvas").getContext("2d");
  if (!inkCanvas) return 0;
  // Canvas ink bounds are whole pixels: measure at 1000px and scale down.
  inkCanvas.font = font.replace(`${fontSize}px`, "1000px");
  const metrics = inkCanvas.measureText(reference);
  const inkMiddle = (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2 * fontSize / 1000;
  const probe = document.createElement("span");
  probe.style.cssText = `position:fixed;left:-10000px;top:0;display:block;visibility:hidden;white-space:pre;font:${font};line-height:${lineHeight}`;
  const marker = document.createElement("i");
  marker.style.cssText = "display:inline-block;width:0;height:0";
  probe.append(marker, reference);
  document.body.append(probe);
  const top = probe.getBoundingClientRect().top;
  const baseline = marker.getBoundingClientRect().bottom - top;
  const height = probe.offsetHeight;
  probe.remove();
  const limit = fontSize * 0.25;
  const value = height / 2 - (baseline - inkMiddle);
  const lift = Number.isFinite(value) ? Math.round(Math.max(-limit, Math.min(limit, value)) * 100) / 100 : 0;
  lifts.set(key, lift);
  return lift;
}

/** Pixels from the top of a line to its baseline, in the CSS `font` and `lineHeight`. */
function lineBaseline(font: string, lineHeight: string): number {
  const key = `${font}|${lineHeight}`;
  const known = baselines.get(key);
  if (known !== undefined) return known;
  const probe = document.createElement("span");
  probe.style.cssText = `position:fixed;left:-10000px;top:0;display:block;visibility:hidden;white-space:pre;font:${font};line-height:${lineHeight}`;
  const marker = document.createElement("i");
  marker.style.cssText = "display:inline-block;width:0;height:0";
  probe.append(marker, "H");
  document.body.append(probe);
  const value = marker.getBoundingClientRect().bottom - probe.getBoundingClientRect().top;
  probe.remove();
  baselines.set(key, value);
  return value;
}

/** Where the first line of `ref`'s text sits on its baseline (faux italic leans about it). */
function useBaseline(ref: RefObject<HTMLElement | null>, fontSize: number, enabled: boolean): number {
  const version = useSyncExternalStore(subscribeFonts, () => fontVersion);
  const [baseline, setBaseline] = useState(fontSize);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const style = getComputedStyle(element);
    setBaseline(lineBaseline(`${style.fontStyle} ${style.fontWeight} ${fontSize}px ${style.fontFamily}`, style.lineHeight));
  });
  void version;
  return baseline;
}

/** The optical lift for a centred caption drawn by `ref` (its font is read from it); re-measured when fonts load. */
function useOpticalLift(ref: RefObject<HTMLElement | null>, text: string, fontSize: number, lineHeight: string, enabled: boolean): number {
  const version = useSyncExternalStore(subscribeFonts, () => fontVersion);
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) {
      setLift(0);
      return;
    }
    const style = getComputedStyle(element);
    setLift(opticalLift(text, `${style.fontStyle} ${style.fontWeight} ${fontSize}px ${style.fontFamily}`, fontSize, lineHeight));
  });
  void version;
  return lift;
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
  /** The state the hovered and selected controls are drawn in (the toolbar's pointer button, the Inspector's states). */
  interaction: "none" | ControlState;
  /** The selected layers: drawn in `interaction` too, so an edit to a state's look is seen on the control. */
  selected?: readonly string[];
  /** Faint drawing of nodes hidden at start, while designing. */
  design: boolean;
  /** Draws again when files change on disk (each file's URL carries its own version). */
  revision: number;
  /** A URL for a file the project does not have yet (a library preset's art and fonts). */
  resolveAsset?: (path: string) => string | undefined;
  /** Focus mode: the layer being worked on; everything outside it is drawn dimmed. */
  focus?: string | null;
}

/** How faint layers outside the focused one are drawn. */
const outsideFocus = 0.18;

export function assetUrl(context: RenderContext, path: string | undefined): string | undefined {
  if (!path) return undefined;
  const bundled = context.resolveAsset?.(path);
  if (bundled) return bundled;
  const absolute = /^[A-Za-z]:|^\//u.test(path) ? path : `${context.root}/${path}`;
  return fileUrl(absolute, fileVersion(absolute));
}

function cssColor(value: JsonValue | undefined): string | undefined {
  return typeof value === "string" && /^#?[0-9a-f]{3,8}$/iu.test(value) ? (value.startsWith("#") ? value : `#${value}`) : undefined;
}

function boxStyle(box: Box, context: RenderContext, state: "normal" | ControlState): CSSProperties {
  const style = record(box.node.props.style) ?? {};
  const css: CSSProperties = {};
  // The colours of this state, as the Player picks them (lib/screens/control-states.ts).
  const look = stateLook(style, state);
  const background = cssColor(look.fill);
  const gradient = look.gradient ? cssColor(look.gradient) : undefined;
  // A gradient without a fill starts from clear, as the Player's (the stock HUD's WindowFade fades in from the picture).
  if (gradient) css.background = `linear-gradient(${style.gradientDirection === "horizontal" ? "to right" : "to bottom"}, ${background ?? "transparent"}, ${gradient})`;
  else if (background) css.background = background;
  if (typeof style.cornerRadius === "number") css.borderRadius = style.cornerRadius;
  const borderColor = cssColor(look.border);
  if (typeof style.borderWidth === "number" && style.borderWidth > 0 && borderColor) css.boxShadow = `inset 0 0 0 ${style.borderWidth}px ${borderColor}`;
  const shadow = cssColor(look.shadow);
  if (shadow) {
    const drop = `${num(style.shadowOffsetX, 0)}px ${num(style.shadowOffsetY, 4)}px ${num(style.shadowBlur, 12)}px ${shadow}`;
    css.boxShadow = css.boxShadow ? `${css.boxShadow}, ${drop}` : drop;
  }
  const color = cssColor(look.text);
  if (color) css.color = color;
  void context;
  return css;
}

/** Whether a layer's look draws a gradient (boxStyle), which a colour rectangle shows instead of its flat colour. */
function gradientFill(props: Record<string, JsonValue | undefined>): boolean {
  const style = record(props.style);
  return !!style && cssColor(style.gradientColor) !== undefined;
}

function alignment(value: JsonValue | undefined, fallback: "start" | "center" | "end"): "start" | "center" | "end" {
  return value === "Left" || value === "Top" ? "start" : value === "Center" ? "center" : value === "Right" || value === "Bottom" ? "end" : fallback;
}

/**
 * Where a button lays out its caption, as the Player's Button::CaptionArea:
 * the box minus `contentPadding`, then a side inset of up to 12px (8% of the
 * padded width) so narrow buttons do not clip their text.
 */
export function captionInsets(props: Record<string, JsonValue | undefined>, width: number): {left: number; top: number; right: number; bottom: number} {
  const [left, top, right, bottom] = paddingSides(props.contentPadding) ?? [0, 0, 0, 0];
  const side = Math.min(12, Math.max(0, width - left - right) * 0.08);
  return {left: left + side, top, right: right + side, bottom};
}

function TextContent({box, context, center, button}: {box: Box; context: RenderContext; center?: boolean; button?: boolean}) {
  const props = box.node.props;
  const family = useProjectFont(str(props.font), str(props.font) ? context.resolveAsset?.(str(props.font)!) : undefined);
  const span = useRef<HTMLSpanElement>(null);
  // Text that fits its box (engine dff69300): the size it shrinks to, and whether it is still cut.
  const rawText = box.text === undefined ? "" : props.markup !== undefined || box.node.type === "RichTextLabel" ? stripMarkup(box.text) : box.text;
  const area = button ? (() => {
    const inset = captionInsets(props, box.rect.w);
    return {width: box.rect.w - inset.left - inset.right, height: box.rect.h - inset.top - inset.bottom};
  })() : textArea(props, box.rect.w, box.rect.h);
  const policy = fitPolicy(box.node.type, props);
  const fit = policy && rawText ? fitText(box.node.type, props, rawText, area.width, area.height, measureFor(family ?? context.themeFont), defaultFontSize) : null;
  const fontSize = fit ? fit.fontSize : num(props.fontSize, defaultFontSize);
  const ellipsis = fit?.cut === true && fit.textOverflow === "ellipsis";
  const wraps = props.wrap === true || fit?.wraps === true;
  const vertical = alignment(props.verticalAlignment, center ? "center" : "start");
  const vertical90 = props.vertical === true;
  const text = rawText;
  // A RichTextLabel's lineHeight is line to line as a multiple of the font size, as the Player spaces it.
  const ownLineHeight = box.node.type === "RichTextLabel" ? num(props.lineHeight, 0) : 0;
  const lineHeight = ownLineHeight > 0 ? ownLineHeight : 1.35;
  const lift = useOpticalLift(span, text, fontSize, String(lineHeight), vertical === "center" && !vertical90 && text !== "");
  const slant = fauxItalicDegrees(props.italic);
  const baseline = useBaseline(span, fontSize, slant !== 0 && text !== "");
  if (box.text === undefined || box.text === "") return null;
  const outline = Math.min(maxOutlineSize, num(props.outlineSize, 0));
  const outlineColor = cssColor(props.outlineColor) ?? "#000000";
  const horizontal = alignment(props.horizontalAlignment, center ? "center" : "start");
  // A button's caption is inset like the Player's.
  const inset = button ? captionInsets(props, box.rect.w) : undefined;
  // The Player draws shadow, then outline, then fill, each grown by faux
  // bold. A stroke grows a glyph by half its width; the outline and the
  // shadow sit on a copy of the text under the fill, and a gradient fill
  // is the text's clip of a background.
  const bold = fauxBoldPx(props.bold, fontSize);
  const shadow = textShadowOf(props.textShadow);
  const gradient = textGradientOf(props.textGradient);
  const shadowCss = shadow ? `${shadow.x}px ${shadow.y}px ${shadow.blur}px ${shadow.color}` : undefined;
  const under = outline > 0 || (shadow && gradient);
  const underStyle: CSSProperties | undefined = under ? {
    gridArea: "1 / 1",
    color: outline > 0 ? outlineColor : "transparent",
    WebkitTextStroke: outline + bold > 0 ? `${(outline + bold) * 2}px ${outline > 0 ? outlineColor : "transparent"}` : undefined,
    textShadow: shadowCss,
  } : undefined;
  const fillStyle: CSSProperties = {
    gridArea: "1 / 1",
    WebkitTextStroke: bold > 0 ? `${bold * 2}px ${gradient ? "transparent" : "currentColor"}` : undefined,
    textShadow: under ? undefined : shadowCss,
    ...(gradient ? {
      color: "transparent",
      backgroundImage: `linear-gradient(${gradient.direction === "horizontal" ? "to right" : "to bottom"}, ${gradient.from}, ${gradient.to})`,
      WebkitBackgroundClip: "text", backgroundClip: "text",
    } : {}),
  };
  return (
    <div
      className="absolute inset-0 flex"
      style={{
        ...inset,
        justifyContent: horizontal === "start" ? "flex-start" : horizontal === "end" ? "flex-end" : "center",
        alignItems: vertical === "start" ? "flex-start" : vertical === "end" ? "flex-end" : "center",
        textAlign: horizontal === "start" ? "left" : horizontal === "end" ? "right" : "center",
      }}
    >
      <span
        ref={span}
        style={{
          display: "grid",
          position: lift ? "relative" : undefined, top: lift || undefined,
          fontSize, lineHeight, fontFamily: family ?? context.themeFont ?? undefined,
          letterSpacing: typeof props.letterSpacing === "number" ? props.letterSpacing : undefined,
          whiteSpace: wraps ? "pre-wrap" : "pre",
          overflowWrap: wraps ? "anywhere" : undefined,
          writingMode: vertical90 ? "vertical-rl" : undefined,
          opacity: box.placeholder ? 0.45 : undefined,
          fontStyle: box.placeholder ? "italic" : undefined,
          width: wraps || ellipsis ? "100%" : undefined,
          // Still too long at its smallest size: ended with "…" on its last line, as the Player does.
          ...(ellipsis && !wraps ? {overflow: "hidden", textOverflow: "ellipsis", display: "block"} : {}),
          ...(ellipsis && wraps ? {overflow: "hidden", display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: fit!.maxLines > 0 ? fit!.maxLines : Math.max(1, Math.floor(area.height / (fontSize * lineHeight)))} : {}),
          // Faux italic leans the glyphs right about the first line's baseline.
          transform: slant ? `skewX(${-slant}deg)` : undefined,
          transformOrigin: slant ? `0 ${baseline}px` : undefined,
        }}
      >
        {underStyle && <span aria-hidden style={underStyle}>{text}</span>}
        <span style={fillStyle}>{text}</span>
      </span>
    </div>
  );
}

/** Text widths for the fit, in the font the canvas draws with. */
function measureFor(family: string | undefined) {
  return (text: string, fontSize: number) => {
    const holder = measureFor as unknown as {canvas?: HTMLCanvasElement};
    holder.canvas ??= document.createElement("canvas");
    const context = holder.canvas.getContext("2d")!;
    context.font = `${fontSize}px ${family ?? '"Noto Sans TC", "Microsoft JhengHei UI", sans-serif'}`;
    const lines = text.split("\n");
    return {w: Math.max(...lines.map((line) => context.measureText(line).width)) + 4, h: lines.length * fontSize * 1.35};
  };
}

/** A text field's text or hint, centred on its letters like the Player's (hint and text share the reference). */
function FieldText({box}: {box: Box}) {
  const props = box.node.props;
  const span = useRef<HTMLSpanElement>(null);
  const text = box.text ?? "";
  const fontSize = num(props.fontSize, defaultFontSize);
  const lift = useOpticalLift(span, `${str(props.placeholder) ?? ""}${str(props.text) ?? ""}${text}`, fontSize, "normal", text !== "");
  return (
    <div className="absolute inset-0 flex items-center overflow-hidden" style={{paddingInline: Math.max(6, box.rect.h * 0.25)}}>
      <span ref={span} style={{position: lift ? "relative" : undefined, top: lift || undefined, fontSize, opacity: props.placeholder !== undefined && !props.text ? 0.45 : 1, whiteSpace: "pre"}}>{text}</span>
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

/**
 * A picture's URL that loads: when it fails (asked for before its file was
 * written, as a Library set writes its screens before their art, or while
 * the bridge was busy) it is asked for again a few times, then kept as it
 * is. Without this a picture that failed once stays missing and the sketch
 * is darker than the engine's frame of the same screen (a backdrop is
 * usually the screen's largest, brightest layer).
 */
export function retryUrl(url: string, attempt: number): string {
  return attempt === 0 ? url : `${url}${url.includes("?") ? "&" : "?"}retry=${attempt}`;
}

const retryDelays = [300, 1000, 3000, 8000];

function useLoadingUrl(url: string): string {
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [url]);
  const current = retryUrl(url, attempt);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const probe = new Image();
    probe.onerror = () => {
      if (!alive || attempt >= retryDelays.length) return;
      timer = setTimeout(() => {
        if (alive) setAttempt(attempt + 1);
      }, retryDelays[attempt]);
    };
    probe.src = current;
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      probe.onerror = null;
    };
  }, [current, attempt]);
  return current;
}

function SlicedFill({url: asked, slice, opacity}: {url: string; slice: {margins: number[]; scale: number; center: boolean}; opacity?: number}) {
  const url = useLoadingUrl(asked);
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

function ImageFill({url: asked, scaleMode, region, opacity, rect}: {url: string; scaleMode?: string; region?: number[]; opacity?: number; rect: {w: number; h: number}}) {
  const url = useLoadingUrl(asked);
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

function Content({box, context, state}: {box: Box; context: RenderContext; state: "normal" | ControlState}) {
  const props = box.node.props;
  const runtime = record(props.runtimeProperties);
  switch (box.node.type) {
    case "Text":
    case "RichTextLabel":
      return <TextContent box={box} context={context} />;
    case "Button":
      return <TextContent box={box} context={context} center button />;
    case "TextureButton":
    case "KeyBindingButton":
    case "WheelBindingButton": {
      const path = state === "pressed" ? str(props.pressedPath) ?? str(props.hoverPath) ?? str(props.normalPath)
        : state === "hover" ? str(props.hoverPath) ?? str(props.normalPath)
        : state === "disabled" ? str(props.disabledPath) ?? str(props.normalPath) : str(props.normalPath);
      const url = assetUrl(context, path);
      return (
        <>
          {url ? (nineSlice(props) ? <SlicedFill url={url} slice={nineSlice(props)!} /> : <ImageFill url={url} scaleMode={str(props.scaleMode) ?? "Stretch"} rect={box.rect} />)
            : box.node.type === "TextureButton" && !box.text ? <Placeholder icon={ImageIcon} label={str(props.name)} /> : null}
          <TextContent box={box} context={context} center button />
        </>
      );
    }
    case "Image": {
      // A picture bound to data (a character's name plate) shows the preview's value.
      const bound = record(props.bind)?.path;
      const boundPath = typeof bound === "string" ? bound : str(record(bound)?.path);
      const data = boundPath && context.mock ? lookup(context.mock, boundPath, box.item) : undefined;
      const url = assetUrl(context, (typeof data === "string" && data ? data : undefined) ?? str(props.path) ?? str(runtime?.path));
      const region = Array.isArray(props.region) ? props.region as number[] : undefined;
      const opacity = typeof props.opacity === "number" ? props.opacity : undefined;
      if (url && nineSlice(props)) return <SlicedFill url={url} slice={nineSlice(props)!} opacity={opacity} />;
      return url ? <ImageFill url={url} scaleMode={str(props.scaleMode) ?? "Fit"} region={region} opacity={opacity} rect={box.rect} /> : <Placeholder icon={ImageIcon} label={str(props.name)} />;
    }
    case "ColorRect":
      // A gradient in its look replaces the flat colour, as the Player draws it (a scrim that fades out).
      return gradientFill(props) ? null : <div className="absolute inset-0" style={{background: cssColor(props.color), borderRadius: "inherit"}} />;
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
    case "TextField":
      return <FieldText box={box} />;
    case "Modal": {
      const backdrop = assetUrl(context, str(props.backdropPath));
      const panel = modalPanel(box);
      return (
        <>
          {/* A dialog not open when the screen opens is designed faintly without its backdrop, which would dim the whole screen. */}
          {context.design && box.startsHidden ? null
            : backdrop ? <ImageFill url={backdrop} scaleMode="Stretch" rect={box.rect} /> : <div className="absolute inset-0" style={{background: cssColor(props.backdropColor) ?? "#00000099"}} />}
          <div className="absolute" style={{left: panel.x - box.rect.x, top: panel.y - box.rect.y, width: panel.w, height: panel.h, outline: context.design ? "1px dashed #ffffff30" : undefined}} />
        </>
      );
    }
    case "Control": {
      const color = record(runtime?.color);
      if (str(props.runtimeType) === "ColorRect" && typeof color?.value === "string") return gradientFill(props) ? null : <div className="absolute inset-0" style={{background: cssColor(color.value)}} />;
      if (str(props.runtimeType) === "TextureRect" && typeof runtime?.path === "string") {
        const url = assetUrl(context, runtime.path);
        return url ? <ImageFill url={url} scaleMode={str(runtime.scaleMode) ?? "Fit"} rect={box.rect} /> : null;
      }
      if (str(props.runtimeType) === "ProgressBar") {
        // A meter (lib/variables): its track in the background colour, the bar in the focus colour, as the Player draws a ProgressBar.
        // Its value, and its ends (bound to a variable's range, vars.<name>.minimum / .maximum, or as set; 0 to 100 by default).
        const read = (key: string, fallback: number) => {
          const bound = record(props.bind)?.[key];
          const path = typeof bound === "string" ? bound : str(record(bound)?.path);
          const data = path && context.mock ? lookup(context.mock, path, box.item) : undefined;
          return typeof data === "number" ? data : num(runtime?.[key], num(props[key], fallback));
        };
        const low = read("minimum", 0);
        const high = read("maximum", 100);
        const fraction = high > low ? Math.min(1, Math.max(0, (read("value", (low + high) / 2) - low) / (high - low))) : 0;
        const look = record(props.style);
        return (
          <div className="absolute inset-0 overflow-hidden" style={{background: cssColor(look?.backgroundColor) ?? "#00000080", borderRadius: "inherit"}}>
            <div className="h-full" style={{width: `${fraction * 100}%`, background: cssColor(look?.focusColor) ?? "#FFFFFFE6", borderRadius: "inherit"}} />
          </div>
        );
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
        return <SlotCard key={index} index={index} item={item} style={style} context={context} />;
      })}
    </>
  );
}

/**
 * A save slot of the stock Save and Load screens, as the Player's SlotCard
 * draws it (engine bd2abc4d, GalgameUIScreens.cpp): the picture at 16:9 on the
 * left (an outlined frame when empty, the number on a dark plate for a save
 * without one); its number or QUICK / AUTO tag with the date on the first
 * row; the chapter; the line that was on screen. Sizes are the Player's for a
 * 376 x 100 slot of the 1280 x 720 design, scaled.
 */
function SlotCard({index, item, style, context}: {index: number; item: Record<string, JsonValue>; style: CSSProperties; context: RenderContext}) {
  const width = Number(style.width);
  const height = Number(style.height);
  const s = Math.max(0.5, Math.min(width / 376, height / 100));
  const u = (value: number) => value * s;
  const words = context.mock?.values ?? {};
  const word = (key: string, fallback: string) => (typeof words[`stockText.${key}`] === "string" && words[`stockText.${key}`] ? String(words[`stockText.${key}`]) : fallback);
  const text = (value: JsonValue | undefined) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
  // A host that gives only a title and a subtitle: shown as chapter and date.
  let chapter = text(item.chapter);
  let date = text(item.date);
  if (text(item.title) && !chapter && !text(item.line) && !date) {
    chapter = text(item.title);
    date = text(item.subtitle).trimStart();
  }
  const occupied = item.occupied !== false && (!!chapter || !!text(item.line) || !!date || !!text(item.image));
  const enabled = item.enabled !== false;
  const opacity = enabled ? 1 : 0.42;
  const pad = u(8);
  let thumbH = height - pad * 2;
  let thumbW = thumbH * 16 / 9;
  if (thumbW > width * 0.42) {
    thumbW = width * 0.42;
    thumbH = thumbW * 9 / 16;
  }
  const slot = Number.parseInt(text(item.argument), 10);
  const number = Number.isFinite(slot) && slot >= 0 ? String(slot + 1).padStart(2, "0") : "";
  const tag = item.group === "auto" ? word("save.auto", "AUTO") : item.group === "quick" ? word("save.quick", "QUICK") : "";
  const picture = occupied && text(item.image) ? assetUrl(context, text(item.image)) : undefined;
  const said = occupied ? slotLine(item) : "";
  const alpha = (value: number) => `rgba(255,255,255,${(value / 255) * opacity})`;
  const left = pad + thumbW + u(14);
  return (
    <div data-cell={index} className="absolute overflow-hidden" style={{...style, borderRadius: u(4), background: enabled ? "#FFFFFF0C" : "#FFFFFF08", boxShadow: `inset 0 0 0 1px ${alpha(30)}`, fontSize: undefined}}>
      <div className="absolute flex items-center justify-center overflow-hidden" style={{left: pad, top: (height - thumbH) / 2, width: thumbW, height: thumbH, borderRadius: u(2),
        ...(occupied ? picture ? {background: "#000"} : {background: `linear-gradient(to bottom, rgba(44,46,58,${opacity}), rgba(22,23,30,${opacity}))`} : {background: alpha(8), boxShadow: `inset 0 0 0 1px ${alpha(34)}`})}}>
        {!occupied && <span style={{fontSize: Math.max(10, u(12)), fontWeight: 700, color: alpha(110)}}>{word("save.empty", "—")}</span>}
        {occupied && picture && <img src={picture} alt="" draggable={false} className="size-full object-cover" style={{opacity: (215 / 255) * opacity}} />}
        {occupied && !picture && <span style={{fontSize: Math.max(10, u(26)), fontWeight: 700, color: alpha(56)}}>{number || "—"}</span>}
      </div>
      <div className="absolute flex flex-col" style={{left, top: u(9), right: u(12), bottom: u(7)}}>
        <div className="flex items-center gap-[0.5em] whitespace-nowrap" style={{fontSize: Math.max(10, u(13)), lineHeight: 1.3, marginBottom: u(4)}}>
          {tag ? (
            <span className="rounded-full" style={{background: alpha(225), color: `rgba(14,14,18,${opacity})`, fontWeight: 700, fontSize: Math.max(10, u(11.5)), padding: `0 ${u(6)}px`}}>{tag}</span>
          ) : number ? <span style={{fontWeight: 700, color: alpha(150)}}>No.{number}</span> : null}
          {occupied && date && <span className="ml-auto truncate" style={{color: alpha(150)}}>{date}</span>}
        </div>
        {occupied && chapter && <span className="truncate" style={{fontSize: Math.max(10, u(16)), fontWeight: 700, lineHeight: 1.3, color: `rgba(255,255,255,${0.92 * opacity})`, marginBottom: u(3)}}>{chapter}</span>}
        {said && <span className="line-clamp-2 min-h-0" style={{fontSize: Math.max(10, u(14)), lineHeight: 1.3, color: alpha(178)}}>{said}</span>}
      </div>
    </div>
  );
}

const NodeBox = memo(function NodeBox({box, context, opacity}: {box: Box; context: RenderContext; opacity: number}) {
  // The hovered layer, and a selected control: drawn in the state being previewed.
  const shown = context.hover === box.id || (controlTypes.has(box.node.type) && (context.selected?.includes(box.id) ?? false));
  const state: "normal" | ControlState = shown && context.interaction !== "none" ? context.interaction : "normal";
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
  const focus = context.focus ?? null;
  const inside = useCallback((box: Box) => {
    for (let cursor: Box | null = box; cursor; cursor = cursor.parent) if (cursor.id === focus) return true;
    return false;
  }, [focus]);
  return (
    <>
      {scene.boxes.map((box, index) => {
        if (box.editorHidden || !box.shown) return null;
        const dim = focus !== null && !inside(box) ? outsideFocus : 1;
        return <NodeBox key={`${box.id}:${index}`} box={box} context={context} opacity={(alpha.get(box) ?? 1) * dim} />;
      })}
    </>
  );
}

/** Size of a game-resolution stage scaled into a box (for thumbnails). */
export function fitScale(width: number, height: number, boxWidth: number, boxHeight: number) {
  return Math.min(boxWidth / width, boxHeight / height);
}

