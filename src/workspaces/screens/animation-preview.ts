import {pair, record, type JsonValue} from "@/lib/screens/model";
import type {ResolvedScene} from "@/lib/screens/resolve";

// Plays an authored show/hide/hover animation on the Screens canvas the way
// the Player draws it (Control::Draw): fade, slide from the offset, wipe from
// an edge, scale about the centre, after the delay, with each child or list
// item a stagger step after the previous one. The canvas draws every node as
// its own absolutely placed element, so a parent's animation is applied to
// its descendants relative to the parent's rectangle.

export type Wipe = "none" | "left" | "right" | "up" | "down";

export interface AnimationSpec {
  seconds: number;
  delay: number;
  offset: [number, number];
  ease: string;
  wipe: Wipe;
  scale: number;
  fade: boolean;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const curves: Record<string, [string, string]> = {
  quad: ["cubic-bezier(0.25, 0.46, 0.45, 0.94)", "cubic-bezier(0.55, 0.085, 0.68, 0.53)"],
  linear: ["linear", "linear"],
  cubic: ["cubic-bezier(0.215, 0.61, 0.355, 1)", "cubic-bezier(0.55, 0.055, 0.675, 0.19)"],
  back: ["cubic-bezier(0.175, 0.885, 0.32, 1.275)", "cubic-bezier(0.6, -0.28, 0.735, 0.045)"],
};

const wipes: readonly Wipe[] = ["none", "left", "right", "up", "down"];

/** The authored transition object (`showTransition`, `itemShowTransition`...) with the engine's defaults filled in. */
export function animationSpec(value: JsonValue | undefined, phase: "show" | "hide", linear = false): AnimationSpec | null {
  const raw = record(value);
  if (!raw || typeof raw.seconds !== "number") return null;
  const offset = pair(raw.offset);
  const object = record(raw.offset);
  // Without an offset the Player slides a show up 8px and does not slide a hide.
  const defaultY = phase === "show" ? 8 : 0;
  return {
    seconds: raw.seconds,
    delay: phase === "show" && typeof raw.delay === "number" ? raw.delay : 0,
    offset: offset ?? [typeof object?.x === "number" ? object.x : 0, typeof object?.y === "number" ? object.y : defaultY],
    ease: linear && (raw.ease === undefined || raw.ease === "quad") ? "linear" : typeof raw.ease === "string" ? raw.ease : "quad",
    wipe: wipes.includes(raw.wipe as Wipe) ? raw.wipe as Wipe : "none",
    scale: typeof raw.scale === "number" ? raw.scale : 1,
    fade: raw.fade !== false,
  };
}

function canvasElements(selector: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[data-screen-canvas] ${selector}`)];
}

function rectOf(element: HTMLElement, parent?: Rect): Rect {
  const px = (value: string) => Number.parseFloat(value) || 0;
  const rect = {x: px(element.style.left), y: px(element.style.top), w: px(element.style.width), h: px(element.style.height)};
  // Cells are placed inside their list's element.
  return parent ? {...rect, x: rect.x + parent.x, y: rect.y + parent.y} : rect;
}

/** clip-path that shows `frame` revealed by `reveal` (0..1) from the wipe edge, in `rect`'s own coordinates. */
function wipeClip(rect: Rect, frame: Rect, wipe: Wipe, reveal: number): string | undefined {
  if (wipe === "none") return undefined;
  let top = 0, right = 0, bottom = 0, left = 0;
  if (wipe === "left") right = rect.x + rect.w - (frame.x + frame.w * reveal);
  if (wipe === "right") left = frame.x + frame.w * (1 - reveal) - rect.x;
  if (wipe === "up") bottom = rect.y + rect.h - (frame.y + frame.h * reveal);
  if (wipe === "down") top = frame.y + frame.h * (1 - reveal) - rect.y;
  return `inset(${top}px ${right}px ${bottom}px ${left}px)`;
}

/** Animates `elements` as one control whose rectangle is `frame`. */
function play(elements: {element: HTMLElement; rect: Rect}[], frame: Rect, spec: AnimationSpec, phase: "show" | "hide", extraDelay: number) {
  const cx = frame.x + frame.w / 2;
  const cy = frame.y + frame.h / 2;
  for (const {element, rect} of elements) {
    const origin = `${cx - rect.x}px ${cy - rect.y}px`;
    const resting = element.style.opacity || "1";
    const away: Keyframe = {
      opacity: spec.fade ? 0 : resting,
      transform: `translate(${spec.offset[0]}px, ${spec.offset[1]}px) scale(${spec.scale})`,
      transformOrigin: origin,
      ...(spec.wipe === "none" ? {} : {clipPath: wipeClip(rect, frame, spec.wipe, 0)}),
    };
    const here: Keyframe = {
      opacity: resting,
      transform: "translate(0px, 0px) scale(1)",
      transformOrigin: origin,
      ...(spec.wipe === "none" ? {} : {clipPath: wipeClip(rect, frame, spec.wipe, 1)}),
    };
    const timing: KeyframeAnimationOptions = {
      duration: Math.max(1, spec.seconds * 1000),
      delay: (spec.delay + extraDelay) * 1000,
      easing: curves[spec.ease]?.[phase === "show" ? 0 : 1] ?? "ease",
      fill: phase === "show" ? "backwards" : "forwards",
    };
    const animation = element.animate(phase === "show" ? [away, here] : [here, away], timing);
    // A hidden control comes back after a moment so the canvas is not left empty.
    if (phase === "hide") animation.onfinish = () => window.setTimeout(() => animation.cancel(), 500);
  }
}

/** Every element drawn for `id` and its descendants (template copies included). */
function subtree(scene: ResolvedScene, id: string): {element: HTMLElement; rect: Rect}[] {
  const ids = new Set([id]);
  for (const box of scene.boxes) if (box.parentId && ids.has(box.parentId)) ids.add(box.id);
  return [...ids].flatMap((item) => canvasElements(`[data-box-id="${CSS.escape(item)}"]`).map((element) => ({element, rect: rectOf(element)})));
}

/** A node's own show or hide transition (its children ride along), then its children's staggered ones. */
export function previewNode(scene: ResolvedScene, id: string, spec: AnimationSpec, phase: "show" | "hide") {
  const box = scene.byId.get(id);
  if (!box) return;
  play(subtree(scene, id), box.rect, spec, phase, 0);
}

/** The node's children appear one after another, each with its own show transition (or a fade). */
export function previewStagger(scene: ResolvedScene, id: string, stagger: number, linear: boolean) {
  const box = scene.byId.get(id);
  if (!box) return;
  box.node.children.forEach((child, index) => {
    const own = animationSpec(child.props.showTransition, "show", linear) ??
      {seconds: 0.25, delay: 0, offset: [0, 0], ease: "quad", wipe: "none", scale: 1, fade: true} satisfies AnimationSpec;
    const childBox = scene.byId.get(child.id);
    if (childBox) play(subtree(scene, child.id), childBox.rect, own, "show", index * stagger);
  });
}

/** List items: Player-filled cells, or the copies of the item template, each a stagger step after the last. */
export function previewItems(scene: ResolvedScene, id: string, spec: AnimationSpec, stagger: number): number {
  const box = scene.byId.get(id);
  if (!box) return 0;
  const list = canvasElements(`[data-box-id="${CSS.escape(id)}"]`)[0];
  const cells = list ? [...list.querySelectorAll<HTMLElement>("[data-cell]")] : [];
  if (cells.length > 0) {
    const listRect = rectOf(list!);
    cells.forEach((cell, index) => {
      const rect = rectOf(cell, listRect);
      play([{element: cell, rect}], rect, spec, "show", index * stagger);
    });
    return cells.length;
  }
  const template = box.node.children[0];
  if (!template) return 0;
  const copies = canvasElements(`[data-box-id="${CSS.escape(template.id)}"]`).map((element) => ({element, rect: rectOf(element)}));
  const inner = subtree(scene, template.id).filter((item) => !copies.some((copy) => copy.element === item.element));
  copies.forEach((copy, index) => {
    const within = inner.filter(({rect}) => rect.x + rect.w / 2 >= copy.rect.x && rect.x + rect.w / 2 <= copy.rect.x + copy.rect.w &&
      rect.y + rect.h / 2 >= copy.rect.y && rect.y + rect.h / 2 <= copy.rect.y + copy.rect.h);
    play([copy, ...within], copy.rect, spec, "show", index * stagger);
  });
  return copies.length;
}

/** The pointer-over scale, eased in and back out. */
export function previewHover(scene: ResolvedScene, ids: string[], scale: number, seconds: number) {
  for (const id of ids) {
    const box = scene.byId.get(id);
    if (!box) continue;
    const cx = box.rect.x + box.rect.w / 2;
    const cy = box.rect.y + box.rect.h / 2;
    for (const {element, rect} of subtree(scene, id)) {
      const transformOrigin = `${cx - rect.x}px ${cy - rect.y}px`;
      element.animate([
        {transform: "scale(1)", transformOrigin},
        {transform: `scale(${scale})`, transformOrigin, offset: 0.35},
        {transform: `scale(${scale})`, transformOrigin, offset: 0.65},
        {transform: "scale(1)", transformOrigin},
      ], {duration: Math.max(400, seconds * 1000 * 2 + 600), easing: "ease-out"});
    }
  }
}
