import {create} from "zustand";

// Dragging files onto folders, done with pointer events (the desktop shell
// owns native drag and drop for files coming from the OS). Drop targets mark
// themselves with `data-drop-folder="<project-relative folder>"`.

interface DragState {
  active: boolean;
  keys: string[];
  x: number;
  y: number;
  over: string | null;
  label: string;
  set(partial: Partial<Omit<DragState, "set">>): void;
}

export const useDrag = create<DragState>((set) => ({
  active: false,
  keys: [],
  x: 0,
  y: 0,
  over: null,
  label: "",
  set: (partial) => set(partial),
}));

/**
 * Starts tracking a possible drag from a pointerdown. The drag begins after
 * the pointer moves a few pixels; `onDrop` receives the folder under the
 * pointer (or null).
 */
export function beginPointerDrag(event: {clientX: number; clientY: number}, keys: () => string[], label: (count: number) => string, onDrop: (folder: string | null, keys: string[]) => void) {
  const startX = event.clientX;
  const startY = event.clientY;
  let started = false;
  let dragged: string[] = [];
  const move = (moveEvent: PointerEvent) => {
    if (!started) {
      if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) return;
      started = true;
      dragged = keys();
      if (dragged.length === 0) {
        cleanup();
        return;
      }
      document.body.style.cursor = "grabbing";
    }
    const element = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
    const target = element instanceof HTMLElement ? element.closest<HTMLElement>("[data-drop-folder]") : null;
    const over = target?.dataset.dropFolder ?? null;
    useDrag.getState().set({active: true, keys: dragged, x: moveEvent.clientX, y: moveEvent.clientY, over, label: label(dragged.length)});
  };
  const up = () => {
    const {over, active} = useDrag.getState();
    cleanup();
    if (started && active) onDrop(over, dragged);
  };
  const key = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key === "Escape") cleanup();
  };
  const cleanup = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("keydown", key);
    document.body.style.cursor = "";
    useDrag.getState().set({active: false, keys: [], over: null});
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("keydown", key);
}
