import type {EngineView} from "@/lib/preview/engine-view";
import {attachChannel, detachChannel, receive, setupRequests, useStoryDebug} from "./store";

// The engine playing inside the Studio (Play → 即時預覽, the WASM Preview) as
// a debugger channel, when its module has the debugger (preview-contract.json
// lists the `debug` control). The view sends the setup itself after every
// apply, before the story seeks or plays (EngineView.setDebugSetup), so a
// breakpoint on the story's first lines stops it; every answer and event it
// drains comes here.

export function connectPreviewDebugger(view: EngineView): () => void {
  view.setDebugSetup(() => setupRequests());
  const offDebug = view.onDebug((messages) => receive("preview", messages));
  const offStatus = view.onStatus((status) => {
    if (status.kind !== "ready" || !view.debuggable || useStoryDebug.getState().channels.preview) return;
    // Answers arrive through onDebug: the transport only says whether the view answered.
    void attachChannel("preview", async (request) => ((await view.debug(request)) === null ? null : []), {setupSent: setupRequests().length > 0});
  });
  return () => {
    offDebug();
    offStatus();
    view.setDebugSetup(null);
    detachChannel("preview");
  };
}
