import {useSyncExternalStore} from "react";
import {idleAfterMs, idleCheckDelay, nextActivity, type ActivityEvent, type PageActivity} from "./page-activity";

// The page's own activity (lib/page-activity.ts has the rules): one set of
// listeners while anything subscribes, none otherwise.

const hasDocument = typeof document !== "undefined";
let state: PageActivity = {
  visible: hasDocument ? document.visibilityState === "visible" : true,
  focused: hasDocument ? document.hasFocus() : true,
  idle: false,
};
const listeners = new Set<() => void>();
let lastInput = Date.now();
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let detach: (() => void) | null = null;

function dispatch(event: ActivityEvent) {
  const next = nextActivity(state, event);
  if (next === state) return;
  state = next;
  for (const listener of listeners) listener();
}

function scheduleIdleCheck() {
  if (idleTimer !== null) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    const wait = idleCheckDelay(Date.now(), lastInput);
    if (wait > 0) scheduleIdleCheck();
    else dispatch({type: "idle"});
  }, idleCheckDelay(Date.now(), lastInput));
}

function attach(): () => void {
  const onVisibility = () => dispatch({type: "visibility", visible: document.visibilityState === "visible"});
  const onFocus = () => dispatch({type: "focus", focused: true});
  const onBlur = () => dispatch({type: "focus", focused: false});
  const onInput = () => {
    lastInput = Date.now();
    dispatch({type: "input"});
    scheduleIdleCheck();
  };
  const inputs = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("focus", onFocus);
  window.addEventListener("blur", onBlur);
  for (const name of inputs) window.addEventListener(name, onInput, {capture: true, passive: true});
  // State may have moved on while nobody listened.
  state = {visible: document.visibilityState === "visible", focused: document.hasFocus(), idle: Date.now() - lastInput >= idleAfterMs};
  scheduleIdleCheck();
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("blur", onBlur);
    for (const name of inputs) window.removeEventListener(name, onInput, {capture: true});
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
  };
}

export function subscribePageActivity(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && hasDocument) detach = attach();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detach?.();
      detach = null;
    }
  };
}

export function pageActivity(): PageActivity {
  return state;
}

/** One field of the page's activity (re-renders only when it changes). */
export function usePageActivity<T>(select: (state: PageActivity) => T): T {
  return useSyncExternalStore(subscribePageActivity, () => select(state), () => select(state));
}
