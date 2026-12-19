import {create} from "zustand";

// Zoom and pan of the screen canvas. Kept outside the canvas so the toolbar
// and keyboard commands can fit, zoom and centre it.

export interface CanvasView {
  zoom: number;
  x: number;
  y: number;
  viewport: {w: number; h: number};
  scene: {w: number; h: number};
  /** Where the framed area starts, in screen coordinates: a place's host behind it starts left of and above the place's own screen. */
  origin: {x: number; y: number};
  /** Pointer is over the canvas (Ctrl+1 means 100% there, a workspace elsewhere). */
  pointerInside: boolean;
  setViewport(w: number, h: number): void;
  setScene(w: number, h: number, origin?: {x: number; y: number}): void;
  set(view: Partial<Pick<CanvasView, "zoom" | "x" | "y">>): void;
  fit(): void;
  actual(): void;
  zoomAt(factor: number, screenX?: number, screenY?: number): void;
  centerOn(rect: {x: number; y: number; w: number; h: number}): void;
}

const ruler = 20;
export const minZoom = 0.05;
export const maxZoom = 8;

export const useCanvasView = create<CanvasView>((set, get) => ({
  zoom: 0.5,
  x: 40,
  y: 40,
  viewport: {w: 800, h: 600},
  scene: {w: 1920, h: 1080},
  origin: {x: 0, y: 0},
  pointerInside: false,
  setViewport: (w, h) => {
    const current = get().viewport;
    if (current.w !== w || current.h !== h) set({viewport: {w, h}});
  },
  setScene: (w, h, origin = {x: 0, y: 0}) => {
    const current = get();
    if (current.scene.w !== w || current.scene.h !== h) set({scene: {w, h}});
    if (current.origin.x !== origin.x || current.origin.y !== origin.y) set({origin});
  },
  set: (view) => set(view),
  fit() {
    const {viewport, scene, origin} = get();
    const padding = 48;
    const zoom = Math.max(minZoom, Math.min(maxZoom, Math.min((viewport.w - ruler - padding * 2) / scene.w, (viewport.h - ruler - padding * 2) / scene.h)));
    set({zoom, x: ruler + (viewport.w - ruler - scene.w * zoom) / 2 - origin.x * zoom, y: ruler + (viewport.h - ruler - scene.h * zoom) / 2 - origin.y * zoom});
  },
  actual() {
    const {viewport, scene, origin} = get();
    set({zoom: 1, x: ruler + (viewport.w - ruler - scene.w) / 2 - origin.x, y: ruler + (viewport.h - ruler - scene.h) / 2 - origin.y});
  },
  zoomAt(factor, screenX, screenY) {
    const {zoom, x, y, viewport} = get();
    const next = Math.max(minZoom, Math.min(maxZoom, zoom * factor));
    const cx = screenX ?? viewport.w / 2;
    const cy = screenY ?? viewport.h / 2;
    set({zoom: next, x: cx - ((cx - x) / zoom) * next, y: cy - ((cy - y) / zoom) * next});
  },
  centerOn(rect) {
    const {viewport, zoom} = get();
    set({x: (viewport.w + ruler) / 2 - (rect.x + rect.w / 2) * zoom, y: (viewport.h + ruler) / 2 - (rect.y + rect.h / 2) * zoom});
  },
}));

export const rulerSize = ruler;
