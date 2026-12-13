import {create} from "zustand";

// Which official pack's editor is open (they are dialogs over any
// workspace): the Story inspector, the pack's card and the command palette
// open them here.

export interface PackEditorsState {
  tips: {open: boolean; select?: string};
  phone: {open: boolean};
  psd: {open: boolean};
  openTips(select?: string): void;
  openPhone(): void;
  openPsd(): void;
  close(which: "tips" | "phone" | "psd"): void;
}

export const usePackEditors = create<PackEditorsState>((set) => ({
  tips: {open: false},
  phone: {open: false},
  psd: {open: false},
  openTips: (select) => set({tips: {open: true, ...(select ? {select} : {})}}),
  openPhone: () => set({phone: {open: true}}),
  openPsd: () => set({psd: {open: true}}),
  close: (which) => set({[which]: {open: false}} as Partial<PackEditorsState>),
}));
