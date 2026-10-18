import {create} from "zustand";
import {fileUrl} from "@/lib/host/bridge";
import type {Box, ResolvedScene} from "@/lib/screens/resolve";
import {
  invert, motionDuration, motionFrame, motionSounds, pickSound,
  type Affine, type BoxFrame, type MotionMode, type ShowTimeline, type SoundSpec,
} from "@/lib/screens/motion";

// The canvas animation preview: a clock (play, pause, scrub, loop, slow
// motion) that draws the screen as the Player does at that moment
// (lib/screens/motion.ts) and plays the controls' sounds on time. The canvas
// keeps its React styles; the preview lays a paused Web Animation over each
// element and cancels it when it stops, so nothing it shows is saved.

export type PreviewSpeed = 1 | 0.5 | 0.25;

interface PreviewState {
  mode: MotionMode;
  /** The canvas shows the preview (playing or paused at `time`). */
  active: boolean;
  playing: boolean;
  time: number;
  duration: number;
  loop: boolean;
  speed: PreviewSpeed;
  /** Nodes the preview plays; null for the whole screen. */
  scope: string[] | null;
  timelineOpen: boolean;
  play(mode?: MotionMode, scope?: string[] | null): void;
  /** Play from where it is, or from the start when it ended. */
  resume(): void;
  pause(): void;
  seek(time: number): void;
  stop(): void;
  setMode(mode: MotionMode): void;
  setLoop(loop: boolean): void;
  setSpeed(speed: PreviewSpeed): void;
  setTimelineOpen(open: boolean): void;
}

const timelineKey = "prismatix.screens.timeline";
function storedOpen(): boolean {
  try {
    return localStorage.getItem(timelineKey) !== "closed";
  } catch {
    return true;
  }
}

export const useMotionPreview = create<PreviewState>((set, get) => ({
  mode: "show",
  active: false,
  playing: false,
  time: 0,
  duration: 0,
  loop: false,
  speed: 1,
  scope: null,
  timelineOpen: storedOpen(),
  play: (mode, scope) => set({mode: mode ?? get().mode, scope: scope === undefined ? get().scope : scope, time: 0, active: true, playing: true}),
  resume: () => {
    const {time, duration} = get();
    set({active: true, playing: true, time: time >= duration + endHold ? 0 : time});
  },
  pause: () => set({playing: false}),
  seek: (time) => set({time: Math.max(0, time), active: true, playing: false}),
  // The whole screen again, from the start.
  stop: () => set({active: false, playing: false, time: 0, scope: null}),
  setMode: (mode) => set({mode, scope: null, time: 0, active: false, playing: false}),
  setLoop: (loop) => set({loop}),
  setSpeed: (speed) => set({speed}),
  setTimelineOpen: (timelineOpen) => {
    set({timelineOpen});
    try {
      localStorage.setItem(timelineKey, timelineOpen ? "open" : "closed");
    } catch {
      // A preference only.
    }
  },
}));

/** The end of a preview is held this long before it loops or stops. */
export const endHold = 0.6;

// Drawing a frame onto the canvas -------------------------------------------------

const overlays = new Map<Element, Animation>();

function setOverlay(element: HTMLElement, keyframe: Keyframe) {
  const current = overlays.get(element);
  if (current && element.isConnected) {
    (current.effect as KeyframeEffect).setKeyframes([keyframe, keyframe]);
    return;
  }
  const animation = element.animate([keyframe, keyframe], {duration: 1000, fill: "both"});
  animation.pause();
  animation.currentTime = 0;
  overlays.set(element, animation);
}

function clearOverlay(element: Element) {
  overlays.get(element)?.cancel();
  overlays.delete(element);
}

export function clearPreviewFrame() {
  for (const animation of overlays.values()) animation.cancel();
  overlays.clear();
}

/** CSS for an element at `rect` (its untransformed place) whose game-pixel transform is `m`. */
function cssMatrix(m: Affine, x: number, y: number): string {
  // Local q → m(r + q) - r with transform-origin 0 0.
  const e = m.a * x + m.c * y + m.e - x;
  const f = m.b * x + m.d * y + m.f - y;
  return `matrix(${m.a}, ${m.b}, ${m.c}, ${m.d}, ${e}, ${f})`;
}

/** clip-path in the element's own box for a clip given in the frame `m` maps from. */
function cssClip(clip: {x: number; y: number; w: number; h: number} | null, m: Affine, x: number, y: number, w: number, h: number): string | undefined {
  if (!clip) return undefined;
  const inverse = invert(m);
  const corners = [[clip.x, clip.y], [clip.x + clip.w, clip.y + clip.h]].map(([px, py]) => [
    inverse.a * px! + inverse.c * py! + inverse.e - x, inverse.b * px! + inverse.d * py! + inverse.f - y,
  ]);
  const left = Math.min(corners[0]![0]!, corners[1]![0]!);
  const right = Math.max(corners[0]![0]!, corners[1]![0]!);
  const top = Math.min(corners[0]![1]!, corners[1]![1]!);
  const bottom = Math.max(corners[0]![1]!, corners[1]![1]!);
  if (right <= left || bottom <= top) return "inset(50% 50% 50% 50%)";
  return `inset(${Math.max(0, top)}px ${Math.max(0, w - right)}px ${Math.max(0, h - bottom)}px ${Math.max(0, left)}px)`;
}

function restingOpacity(element: HTMLElement): number {
  const value = Number.parseFloat(element.style.opacity);
  return Number.isFinite(value) ? value : 1;
}

function poseKeyframe(element: HTMLElement, frame: BoxFrame, rect: {x: number; y: number; w: number; h: number}, alpha: number, matrix: Affine, clipFrame: Affine): Keyframe {
  if (frame.hidden) return {opacity: "0", visibility: "hidden"};
  return {
    transform: cssMatrix(matrix, rect.x, rect.y),
    transformOrigin: "0 0",
    opacity: String(restingOpacity(element) * alpha),
    clipPath: cssClip(frame.clip, clipFrame, rect.x, rect.y, rect.w, rect.h) ?? "none",
    visibility: "visible",
  };
}

/** Draws `time` of the preview on the canvas. */
export function drawPreviewFrame(scene: ResolvedScene, timeline: ShowTimeline, mode: MotionMode, time: number, scope: string[] | null) {
  const stage = document.querySelector<HTMLElement>("[data-screen-canvas]");
  if (!stage) return;
  const frame = motionFrame(scene, timeline, {mode, time, scope: scope ? new Set(scope) : null});
  const elements = new Map<number, HTMLElement>();
  for (const element of stage.querySelectorAll<HTMLElement>("[data-box-order]")) elements.set(Number(element.dataset.boxOrder), element);
  for (const box of scene.boxes) {
    const element = elements.get(box.order);
    const boxFrame = frame.boxes.get(box);
    if (!element || !boxFrame) continue;
    // Its clip is already the element's own (React draws the static one).
    if (!boxFrame.moving && !boxFrame.hidden) clearOverlay(element);
    else setOverlay(element, poseKeyframe(element, boxFrame, box.rect, boxFrame.alpha, boxFrame.matrix, boxFrame.matrix));
    const cells = frame.cells.get(box);
    if (!cells) continue;
    const cellElements = element.querySelectorAll<HTMLElement>("[data-cell]");
    cells.forEach((cellFrame, index) => {
      const cell = cellElements[index];
      const rect = box.cells?.[index]?.rect;
      if (!cell || !rect) return;
      // A cell is inside its list's element: only its own pose and fade.
      if (!cellFrame.moving && !cellFrame.hidden) clearOverlay(cell);
      else setOverlay(cell, poseKeyframe(cell, cellFrame, rect, cellFrame.ownAlpha, cellFrame.local, cellFrame.local));
    });
  }
}

// Sounds ----------------------------------------------------------------------------

const playingSounds = new Set<HTMLAudioElement>();

export function playPreviewSound(root: string, sound: SoundSpec) {
  const path = pickSound(sound);
  if (!path) return;
  const absolute = /^[A-Za-z]:|^\//u.test(path) ? path : `${root}/${path}`;
  const audio = new Audio(fileUrl(absolute));
  audio.volume = sound.volume;
  playingSounds.add(audio);
  const done = () => playingSounds.delete(audio);
  audio.addEventListener("ended", done);
  audio.addEventListener("error", done);
  void audio.play().catch(done);
}

export function stopPreviewSounds() {
  for (const audio of playingSounds) audio.pause();
  playingSounds.clear();
}

// The clock -------------------------------------------------------------------------

export interface PreviewModel {
  timeline: ShowTimeline;
  duration: number;
  sounds: {at: number; sound: SoundSpec; box: Box}[];
}

export function previewModel(scene: ResolvedScene, timeline: ShowTimeline, mode: MotionMode, scope: string[] | null): PreviewModel {
  const set = scope ? new Set(scope) : null;
  return {timeline, duration: motionDuration(scene, timeline, mode, set), sounds: motionSounds(scene, timeline, mode, set)};
}

