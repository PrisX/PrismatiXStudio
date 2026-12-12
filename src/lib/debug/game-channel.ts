import {debugBridge} from "@/lib/host/bridge";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import {attachChannel, breakpointsPending, debugInUse, detachChannel, poll, receive, resendBreakpoints, sendSetup, stateListsBreakpoints, useStoryDebug, type DebugSend} from "./store";
import {startedWithCurrentSetup} from "./start";

// The game Play runs (`prismatix run --dev`) as a debugger channel: attached
// once its Player is up, detached when it ends. The game was started with the
// author's breakpoints and watches (`--debug`, debug/start.ts); its debugger
// keeps them through every reload and binds them again by itself, saying so
// in a `breakpoints` event. While the author debugs, one `debugEvents`
// request waits in the Player (bridge play.debugEvents), answered as soon as
// the story stops or ends: no polling.
//
// A Player that predates `debugEvents` (it answers PXPLAYER5042) gets what
// the Studio did before: the setup sent again after each reload, breakpoints
// it could not place yet sent again for a few seconds, and `state` asked a
// few times a second while a breakpoint is set.

const legacyPollMs = 300;
const legacySettleMs = 15_000;
/** How long one wait lasts in the Player (it answers at once when something happens). */
const waitMs = 25_000;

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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Settles when the author starts or stops debugging, the story stops or runs, or `ms` pass. */
function nextChange(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    const unsubscribe = useStoryDebug.subscribe((state, previous) => {
      if (debugInUse(state) !== debugInUse(previous) || state.running !== previous.running || state.channels.game !== previous.channels.game) done();
    });
    function done() {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    }
  });
}

/** Follows Play's game; returns a function that stops following. */
export function watchGameChannel(): () => void {
  let attachedTo: string | null = null;
  /** Each attach starts one session of the loop below; a newer one ends the older. */
  let session = 0;
  let legacy = false;

  const run = async (root: string, own: number) => {
    const current = () => own === session && useStoryDebug.getState().channels.game !== undefined;
    // Started with the setup the author has now: the game has it. Otherwise (changed since, or an engine
    // without --debug) it is sent once the game answers; a pending breakpoint binds when the story loads.
    let setUp = startedWithCurrentSetup(root) || !debugInUse();
    let asked = false;
    while (current() && !legacy) {
      if (!setUp) {
        setUp = await sendSetup("game");
        if (!setUp) {
          await sleep(500);
          continue;
        }
      }
      // Nothing to wait for until the author sets a breakpoint or a watch (sent to the game as it is set).
      if (!debugInUse() && useStoryDebug.getState().running !== "game") {
        await nextChange(60_000);
        continue;
      }
      // Once: where its breakpoints stand and a stop the Studio missed. Its `state` lists every breakpoint
      // as bound; a Player before engine 56bab074 only counts them, so they are set again, which answers
      // each one (bound, or pending until the story loads).
      if (!asked) {
        const state = await poll("game");
        asked = state !== null && (stateListsBreakpoints(state) || (await resendBreakpoints("game")) !== null);
        if (!asked) {
          await sleep(500);
          continue;
        }
      }
      let answer: Awaited<ReturnType<typeof debugBridge.events>>;
      try {
        answer = await debugBridge.events(root, waitMs);
      } catch {
        await sleep(1000);
        continue;
      }
      if (!current()) return;
      if (answer.status === "no-game") {
        await sleep(500);
        continue;
      }
      if (answer.status === "failed") {
        // A Player without debugEvents: the old way, below.
        if (answer.code === "PXPLAYER5042") legacy = true;
        else await sleep(1000);
        continue;
      }
      receive("game", answer.events);
      // Another client took the wait over (a second Studio): wait a little before taking it back.
      if (answer.replaced) await sleep(1000);
    }
    // Found out that this Player has no debugEvents: it is set up and asked the old way from now on.
    if (legacy && current()) {
      legacyAttachedAt = Date.now();
      legacySetupPending = true;
    }
  };

  const attach = (root: string) => {
    attachedTo = root;
    const own = ++session;
    if (legacy) {
      legacyAttachedAt = Date.now();
      legacySetupPending = true;
      void attachChannel("game", transport(root)).then((done) => {
        if (done) legacySetupPending = false;
      });
      return;
    }
    // The game was given its setup at start (or gets it in run): attach without sending it again.
    void attachChannel("game", transport(root), {setupSent: true}).then(() => run(root, own));
  };

  const update = (state = usePlay.getState(), previous?: ReturnType<typeof usePlay.getState>) => {
    const root = useProject.getState().root;
    const live = !!root && state.mode === "game" && state.player && (state.status === "running" || state.status === "ready");
    if (!live) {
      if (attachedTo) detachChannel("game");
      attachedTo = null;
      session += 1;
      return;
    }
    const started = attachedTo !== root || !previous?.player;
    // Reloaded in place (it went through "starting" again): the game's debugger keeps its breakpoints;
    // a Player older than that starts a new debugger, which is set up again.
    const reloaded = previous !== undefined && previous.status === "starting" && state.status === "running";
    if (started || (legacy && reloaded)) attach(root);
  };

  // The old way, for a Player without debugEvents.
  let legacyAttachedAt = 0;
  let legacySetupPending = false;
  let polling = false;
  const timer = setInterval(() => {
    const debug = useStoryDebug.getState();
    if (!legacy || polling || !debug.channels.game || debug.stopped || !debugInUse(debug)) return;
    polling = true;
    const asked = legacySetupPending ? sendSetup("game").then((done) => {
      if (done) legacySetupPending = false;
    })
      : Date.now() - legacyAttachedAt < legacySettleMs && breakpointsPending(debug) ? resendBreakpoints("game")
      : debug.breakpoints.length > 0 || debug.running === "game" ? poll("game") : Promise.resolve();
    void asked.finally(() => {
      polling = false;
    });
  }, legacyPollMs);

  const stopPlay = usePlay.subscribe((state, previous) => update(state, previous));
  update();
  return () => {
    stopPlay();
    clearInterval(timer);
    session += 1;
    if (attachedTo) detachChannel("game");
  };
}
