import {create} from "zustand";
import type {InsertPayload} from "./ScreenCanvas";

// Dragging from the Insert panel onto the canvas. This uses pointer events,
// not HTML drag and drop: the desktop window takes files dropped from the OS
// (Tauri's dragDropEnabled), and on Windows that turns HTML drag and drop off
// inside the page, so draggable elements never start a drag there.

export interface InsertDrag {
  payload: InsertPayload;
  /** Pointer position (client pixels). */
  x: number;
  y: number;
  label: string;
  /** Image URL shown under the pointer. */
  preview?: string;
}

export const useInsertDrag = create<{drag: InsertDrag | null}>(() => ({drag: null}));

type DropHandler = (payload: InsertPayload, clientX: number, clientY: number) => boolean;
const dropHandlers = new Set<DropHandler>();

/** A drop zone: returns true when it took the drop. */
export function registerInsertDrop(handler: DropHandler): () => void {
  dropHandlers.add(handler);
  return () => {
    dropHandlers.delete(handler);
  };
}

/** Offers a drop to the registered zones, as a finished insert drag does. */
export function dropInsert(payload: InsertPayload, clientX: number, clientY: number): boolean {
  for (const handler of dropHandlers) if (handler(payload, clientX, clientY)) return true;
  return false;
}

let clickSuppressedUntil = 0;
/** The click that follows a drag's pointerup is not an insert. */
export const insertDragJustEnded = () => performance.now() < clickSuppressedUntil;

/** Call from onPointerDown; the drag starts once the pointer travels a few pixels. Escape cancels. */
export function startInsertDrag(event: React.PointerEvent, payload: InsertPayload, meta: {label: string; preview?: string}) {
  if (event.button !== 0) return;
  const startX = event.clientX;
  const startY = event.clientY;
  let active = false;
  const move = (moved: PointerEvent) => {
    if (!active && Math.hypot(moved.clientX - startX, moved.clientY - startY) < 4) return;
    active = true;
    moved.preventDefault();
    useInsertDrag.setState({drag: {payload, x: moved.clientX, y: moved.clientY, ...meta}});
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("blur", stop);
    if (active) clickSuppressedUntil = performance.now() + 250;
    useInsertDrag.setState({drag: null});
  };
  const up = (released: PointerEvent) => {
    const dropped = active;
    stop();
    if (!dropped) return;
    for (const handler of dropHandlers) if (handler(payload, released.clientX, released.clientY)) break;
  };
  const key = (pressed: KeyboardEvent) => {
    if (pressed.key !== "Escape" || !active) return;
    pressed.preventDefault();
    pressed.stopPropagation();
    stop();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", stop);
  window.addEventListener("keydown", key, true);
  window.addEventListener("blur", stop);
}
