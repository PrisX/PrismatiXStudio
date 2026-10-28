// Whether anyone is looking at the Studio: the page is visible (not minimized),
// its window has focus, and the author did something in the last minute.
// Continuous work that is only there to be seen (the ambient light's drift, a
// ticking clock, an animated preview) waits while the answer is no.

export interface PageActivity {
  visible: boolean;
  focused: boolean;
  /** No pointer, key or wheel input for `idleAfterMs`. */
  idle: boolean;
}

export type ActivityEvent =
  | {type: "visibility"; visible: boolean}
  | {type: "focus"; focused: boolean}
  | {type: "input"}
  | {type: "idle"};

export const idleAfterMs = 60_000;

/** The activity after one event; the same object when nothing changed. */
export function nextActivity(state: PageActivity, event: ActivityEvent): PageActivity {
  switch (event.type) {
    case "visibility":
      return state.visible === event.visible ? state : {...state, visible: event.visible};
    case "focus":
      return state.focused === event.focused ? state : {...state, focused: event.focused};
    case "input":
      return state.idle ? {...state, idle: false} : state;
    case "idle":
      return state.idle ? state : {...state, idle: true};
  }
}

/** Someone is looking at the page and using it. */
export function isAttended(state: PageActivity): boolean {
  return state.visible && state.focused && !state.idle;
}

/**
 * When the last input makes the page idle: `null` while it is idle already or
 * input came too recently to tell, otherwise the time to check again. A
 * pointermove must not reset a timer, so input only stamps the time and one
 * timer looks at the stamp when it fires.
 */
export function idleCheckDelay(now: number, lastInput: number, after = idleAfterMs): number {
  return Math.max(0, lastInput + after - now);
}
