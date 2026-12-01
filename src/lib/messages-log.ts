import {toast} from "sonner";
import {create} from "zustand";

// The toasts shown so far (errors, warnings, confirmations), newest first,
// for the status bar's Recent messages: a toast that went by while the
// author looked elsewhere can still be read. Kept for the session only.

export interface LoggedMessage {
  id: number;
  kind: "error" | "warning" | "success" | "info";
  title: string;
  /** The raw text behind "Details", or a plain description. */
  details?: string;
  at: number;
}

export const maxMessages = 40;

export const useMessagesLog = create<{messages: LoggedMessage[]; unseen: number}>(() => ({messages: [], unseen: 0}));

let counter = 0;
let pendingDetails: string | undefined;

/** The raw text the next toast carries behind "Details" (components/studio/error-toast.tsx). */
export function withDetails(details: string | undefined) {
  pendingDetails = details;
}

export function logMessage(kind: LoggedMessage["kind"], title: unknown, options?: {description?: unknown; id?: unknown}) {
  const details = pendingDetails ?? (typeof options?.description === "string" ? options.description : undefined);
  pendingDetails = undefined;
  if (typeof title !== "string" || title.trim() === "") return;
  useMessagesLog.setState((state) => {
    // A toast updated in place (same id, e.g. "save-error") replaces its earlier entry.
    const previous = state.messages[0];
    if (previous && previous.title === title && previous.kind === kind && Date.now() - previous.at < 2000) return state;
    const entry: LoggedMessage = {id: ++counter, kind, title, ...(details ? {details} : {}), at: Date.now()};
    return {
      messages: [entry, ...state.messages].slice(0, maxMessages),
      unseen: kind === "error" || kind === "warning" ? state.unseen + 1 : state.unseen,
    };
  });
}

let installed = false;

/** Records every error, warning, success and info toast from now on (main.tsx, once). */
export function recordToasts() {
  if (installed) return;
  installed = true;
  const target = toast as unknown as Record<string, (message: unknown, options?: Record<string, unknown>) => unknown>;
  for (const [method, kind] of [["error", "error"], ["warning", "warning"], ["success", "success"], ["info", "info"]] as const) {
    const original = target[method]!;
    target[method] = (message, options) => {
      logMessage(kind, message, options);
      return original(message, options);
    };
  }
}
