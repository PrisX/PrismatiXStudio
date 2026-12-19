import {create} from "zustand";

// Which official pack's editor is open (they are dialogs over any
// workspace): the Story inspector, the pack's card and the command palette
// open them here.

export interface PackEditorsState {
  tips: {open: boolean; select?: string};
  phone: {open: boolean};
  psd: {open: boolean};
  /** An extension's data files, from its manifest's `data` (DataEditor.tsx). */
  data: {open: boolean; manifest?: string};
  openTips(select?: string): void;
  openPhone(): void;
  openPsd(): void;
  openData(manifest: string): void;
  close(which: "tips" | "phone" | "psd" | "data"): void;
}

/** An extension's content: the official pack's own editor when it has one, else the form its manifest's `data` describes. */
export function openPackData(manifest: string, packageId?: string | null): void {
  const editors = usePackEditors.getState();
  if (packageId === "prisx/tips") editors.openTips();
  else if (packageId === "prisx/phone") editors.openPhone();
  else editors.openData(manifest);
}

export const usePackEditors = create<PackEditorsState>((set) => ({
  tips: {open: false},
  phone: {open: false},
  psd: {open: false},
  data: {open: false},
  openData: (manifest) => set({data: {open: true, manifest}}),
  openTips: (select) => set({tips: {open: true, ...(select ? {select} : {})}}),
  openPhone: () => set({phone: {open: true}}),
  openPsd: () => set({psd: {open: true}}),
  close: (which) => set({[which]: {open: false}} as Partial<PackEditorsState>),
}));
