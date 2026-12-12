import {debugBridge} from "@/lib/host/bridge";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import {attachChannel, breakpointsPending, debugInUse, detachChannel, poll, resendBreakpoints, sendSetup, useStoryDebug, type DebugSend} from "./store";

// The game Play runs (`prismatix run --dev`) as a debugger channel: attached
// once its Player is up, set up again after every reload (a reload starts a
// new debugger in the Player), detached when it ends. Breakpoints sent while
// its story is still loading come back unplaced; they are sent again for a
// few seconds until the game places them. The Player tells of a
// stop only in its answer to the next request, so while the story runs with a
// breakpoint set (or a step pending) the Studio asks `state` a few times a
// second; with nothing set it asks nothing.

const pollMs = 300;
/** How long after the game starts breakpoints it could not place yet are sent again (its story loads in this time). */
const settleMs = 15_000;

function transport(root: string): DebugSend {
  return async (request) => {
    try {
      const answer = await debugBridge.send(root, request);
      // Not open yet (the Player writes its port a moment after it starts) or gone: asked again shortly.
      if (answer.status === "no-game") return null;
      if (answer.status === "failed") return [{ok: false, command: request.command, error: {code: answer.code, message: answer.message, fix: ""}}];
      return [answer.response, ...answer.events];
    } catch {
      return null;
    }
  };
}

/** Follows Play's game; returns a function that stops following. */
export function watchGameChannel(): () => void {
  let attachedTo: string | null = null;
  let polling = false;
  /** The setup found no game answering yet: it is sent again until one does. */
  let setupPending = false;
  let attachedAt = 0;
  const update = (state = usePlay.getState(), previous?: ReturnType<typeof usePlay.getState>) => {
    const root = useProject.getState().root;
    const live = !!root && state.mode === "game" && state.player && (state.status === "running" || state.status === "ready");
    if (!live) {
      if (attachedTo) detachChannel("game");
      attachedTo = null;
      return;
    }
    // Started, or reloaded in place (it went through "starting" again): the Player's debugger is new.
    const reloaded = previous !== undefined && previous.status === "starting" && state.status === "running";
    if (attachedTo !== root || reloaded || !previous?.player) {
      attachedTo = root;
      attachedAt = Date.now();
      setupPending = true;
      void attachChannel("game", transport(root)).then((done) => {
        if (done) setupPending = false;
      });
    }
  };
  const stopPlay = usePlay.subscribe((state, previous) => update(state, previous));
  update();
  const timer = setInterval(() => {
    const debug = useStoryDebug.getState();
    if (polling || !debug.channels.game || debug.stopped || !debugInUse(debug)) return;
    polling = true;
    const asked = setupPending ? sendSetup("game").then((done) => {
      if (done) setupPending = false;
    })
      // Asked before its story had loaded, the game knows no line yet: once more until it does.
      : Date.now() - attachedAt < settleMs && breakpointsPending(debug) ? resendBreakpoints("game")
      : debug.breakpoints.length > 0 || debug.running === "game" ? poll("game") : Promise.resolve();
    void asked.finally(() => {
      polling = false;
    });
  }, pollMs);
  return () => {
    stopPlay();
    clearInterval(timer);
    if (attachedTo) detachChannel("game");
  };
}
