import type {EngineView, ViewTarget} from "@/lib/preview/engine-view";
import {useProject} from "@/lib/project/store";
import {useCompiledScreens} from "@/lib/screens/client";
import {listScreens} from "@/lib/screens/files";
import {toolError} from "./errors";
import {resolveScene} from "./story-tools";

// render_frame: the engine draws what the game shows at a Story line, or a
// screen, into an engine view of its own that nobody sees (the same Preview
// the Story inspector and Screens use), and the frame comes back as a PNG.
// The view is kept for the next frame (the first one builds the preview).

let view: {root: string; view: EngineView; canvas: HTMLCanvasElement; size: string} | null = null;

function disposeView() {
  view?.view.dispose();
  view?.canvas.remove();
  view = null;
}

function waitReady(engine: EngineView, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(Object.assign(new Error("The engine took too long to draw."), {code: "preview-unavailable"}));
    }, timeoutMs);
    const off = engine.onStatus((status) => {
      if (status.kind === "loading") return;
      clearTimeout(timer);
      queueMicrotask(() => off());
      if (status.kind === "ready") resolve();
      else if (status.kind === "unavailable") reject(Object.assign(new Error(`The engine cannot draw: ${status.problem}`), {code: "preview-unavailable"}));
      else reject(Object.assign(new Error(status.message === "build" ? "The game does not build; check_project lists why." : status.message), {code: "preview-unavailable"}));
    });
  });
}

const sameBytes = (a: ArrayBuffer | undefined, b: ArrayBuffer | undefined) => {
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
  return true;
};

/**
 * A screen as the player sees it once it has come in: the engine plays its
 * show animations (fades, slides) in real time, so a frame taken at once is
 * their first frame. Runs the screen until two frames in a row are the same
 * (or `limitMs` passes, for a screen that never stops moving).
 */
async function settledCapture(engine: EngineView, limitMs = 6000) {
  engine.animate(true);
  try {
    const until = Date.now() + limitMs;
    let last = await engine.capture();
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const next = await engine.capture();
      if (!next?.ok) return next;
      if (sameBytes(last?.image?.png, next.image?.png)) return next;
      last = next;
    }
    return last;
  } finally {
    engine.animate(false);
  }
}

function base64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let index = 0; index < view.length; index += 0x8000) binary += String.fromCharCode(...view.subarray(index, index + 0x8000));
  return btoa(binary);
}

export async function renderFrame(args: {scene?: unknown; line?: unknown; screen?: unknown; width?: unknown}) {
  const store = useProject.getState();
  const root = store.root;
  if (!root) toolError("no-project", "No project is open.");
  if (typeof document === "undefined") toolError("preview-unavailable", "This Studio has no engine view.");
  const resolution = store.manifest?.resolution ?? {width: 1920, height: 1080};
  const width = Math.max(160, Math.min(1920, Number.isInteger(args.width) ? args.width as number : 960));
  const height = Math.max(90, Math.round(width * (resolution.height / resolution.width)));
  let target: ViewTarget;
  let what: Record<string, unknown>;
  if (typeof args.screen === "string" && args.screen.trim()) {
    const key = args.screen.trim();
    const entry = listScreens(root!, store.manifest, store.files).find((item) => item.key === key || item.route === key);
    if (!entry || !entry.exists) toolError("unknown-screen", `No screen ${key}; read_screen lists them.`);
    // The screen compiles from its file: an edit just made (edit_screen) is saved first and compiled
    // anew (the project's revision moves only when the watcher reports the save, after this).
    await store.saveAll();
    await useCompiledScreens.getState().compile(root!, entry!.path, useProject.getState().revision, true);
    const compiled = useCompiledScreens.getState().entries[entry!.path];
    const screenDocument = compiled?.result?.document;
    if (!screenDocument) toolError("preview-unavailable", `The screen ${key} does not compile; check_project lists why.`);
    target = {screen: {document: screenDocument!, ...(entry!.route ? {uiScreen: entry!.route} : {})}};
    what = {screen: entry!.key};
  } else {
    const scene = resolveScene(args.scene);
    if (!Number.isInteger(args.line) || (args.line as number) < 1) toolError("bad-request", "`line` (1-based) is required with `scene`.");
    target = {story: {sourceUri: scene.rel, line: args.line as number}};
    what = {scene: scene.id ?? scene.rel, line: args.line};
  }
  // The engine builds from the files on disk: save first.
  await store.saveAll();
  const size = `${width}x${height}`;
  if (view && (view.root !== root || view.size !== size)) disposeView();
  try {
    if (!view) {
      // Loaded when first needed: the engine view is page code (a canvas, a worker).
      const {EngineView} = await import("@/lib/preview/engine-view");
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.cssText = `position:fixed;left:-${width + 100}px;top:0;width:${width}px;height:${height}px;pointer-events:none;`;
      document.body.appendChild(canvas);
      const engine = new EngineView(root!, canvas, {width: resolution.width, height: resolution.height});
      engine.resize(width, height, 1);
      view = {root: root!, view: engine, canvas, size};
      const ready = waitReady(engine, 170_000);
      void engine.start(target);
      await ready;
    } else {
      await view.view.refresh();
      if (view.view.current.kind !== "ready") {
        disposeView();
        return renderFrame(args);
      }
    }
    // Shown again with its answer: where the story stopped, or why it could not get there.
    const shown = await view!.view.show(target);
    if (shown && !shown.ok) {
      const reason = shown.error ?? shown.diagnostics[0]?.message ?? "The engine could not go to that line.";
      // The Preview plays the story from its start to the line: a line no route reaches cannot be shown.
      const unreachable = /choice path|unreachable|not reach/iu.test(reason);
      toolError("preview-unavailable", unreachable ? `No route from the start of the game reaches that line (${reason}). Make the scene reachable (a jump to it), or pick a reachable line; walk_story lists what is reached.` : reason);
    }
    const reply = target.screen ? await settledCapture(view!.view) : await view!.view.capture();
    if (!reply?.ok || !reply.image) toolError("preview-unavailable", reply?.error ?? "The engine drew nothing.");
    const focus = view!.view.focus;
    const at = target.story && focus ? {state: focus.vmState ?? null, ...(shown?.startedOver ? {note: "That line comes before the story's first stop: this is the story's start."} : {})} : {};
    return {structured: {...what, ...at, width: reply!.image!.width, height: reply!.image!.height}, image: {data: base64(reply!.image!.png), mimeType: "image/png"}};
  } catch (error) {
    disposeView();
    const code = (error as {code?: string}).code;
    if (code) throw error;
    return toolError("preview-unavailable", (error as Error).message);
  }
}
