import {create} from "zustand";

// Whether a modal dialog is on screen (the trust question, the recovery
// dialog, About, any Radix dialog). First-run prompts wait while one is
// (lib/onboarding.ts), so a coach mark or toast never competes with a
// question the author has to answer.

export const useModalOpen = create<{open: boolean}>(() => ({open: false}));

const modalSelector = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';

let observer: MutationObserver | null = null;

/** Starts watching the document (once). */
export function watchModals(): void {
  if (observer || typeof document === "undefined" || typeof MutationObserver === "undefined") return;
  const check = () => {
    const open = document.querySelector(modalSelector) !== null;
    if (useModalOpen.getState().open !== open) useModalOpen.setState({open});
  };
  observer = new MutationObserver(check);
  observer.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ["data-state", "role"]});
  check();
}
