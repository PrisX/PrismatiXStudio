import {useEffect, type ReactNode} from "react";
import {create} from "zustand";

// A workspace can put a short live readout (cursor, selection size, zoom) in
// the status bar while it is on screen.

export const useStatusSlot = create<{content: ReactNode; set(content: ReactNode): void}>((set) => ({
  content: null,
  set: (content) => set({content}),
}));

export function useStatusText(content: ReactNode, deps: unknown[]) {
  useEffect(() => {
    useStatusSlot.getState().set(content);
    return () => useStatusSlot.getState().set(null);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
