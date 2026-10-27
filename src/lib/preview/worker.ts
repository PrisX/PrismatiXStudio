// The engine host in a Web Worker: the WASM Preview runs and draws here (into
// the page's canvas, transferred as an OffscreenCanvas), so a slow frame or a
// long seek never holds up typing. Messages: {id, request} in, {id, reply} or
// {events, frame} (an animated frame's) out. See client.ts.

import {PreviewCore, type CoreRequest} from "./core.ts";

// Typed by hand: the app is compiled with the DOM library, not the worker one.
const scope = self as unknown as {postMessage(message: unknown): void; onmessage: ((event: MessageEvent) => void) | null};
const core = new PreviewCore((events, frame) => scope.postMessage({events, frame}));

// One request at a time, in order: each changes the engine the next one uses.
let queue: Promise<unknown> = Promise.resolve();

scope.onmessage = (event: MessageEvent<{id: number; request: CoreRequest}>) => {
  const {id, request} = event.data;
  queue = queue.then(async () => {
    const reply = await core.handle(request);
    scope.postMessage({id, reply});
  });
};
