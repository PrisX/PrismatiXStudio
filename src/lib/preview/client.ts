// The page's side of the engine host: requests go to a worker (or to the
// host running on this thread, through the same messages) and come back as
// replies; frames the host animates on its own arrive as events. Pure of
// Vite and React so tests can drive it with a fake worker.

import type {CoreReply, CoreRequest} from "./messages.ts";
import type {PreviewEvent} from "./protocol.ts";

/** A Worker, or anything that answers like one. */
export interface PreviewPort {
  /** `transfer`: Transferables (an OffscreenCanvas). */
  postMessage(message: unknown, transfer?: object[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror?: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

export type EventListener = (events: PreviewEvent[], frame?: CoreReply["frame"]) => void;

export class PreviewClient {
  private next = 1;
  private readonly pending = new Map<number, {resolve: (reply: CoreReply) => void; op: string; at: number}>();
  private readonly listeners = new Set<EventListener>();
  private disposed = false;
  /** Set when the worker itself failed (a script error); every request then fails. */
  failure: string | null = null;

  private readonly port: PreviewPort;

  constructor(port: PreviewPort) {
    this.port = port;
    port.onmessage = (event: MessageEvent) => this.receive(event.data as {id?: number; reply?: CoreReply; events?: PreviewEvent[]; frame?: CoreReply["frame"]});
    port.onerror = (event: ErrorEvent) => {
      this.failure = event.message || "The preview worker stopped";
      this.failAll(this.failure);
    };
  }

  private receive(data: {id?: number; reply?: CoreReply; events?: PreviewEvent[]; frame?: CoreReply["frame"]}) {
    if (typeof data.id === "number") {
      const waiting = this.pending.get(data.id);
      if (!waiting) return;
      this.pending.delete(data.id);
      waiting.resolve(data.reply ?? {ok: false, events: [], diagnostics: [], focus: null, ms: 0, error: "Empty reply"});
      if (data.reply && data.reply.events.length > 0) for (const listener of this.listeners) listener(data.reply.events, data.reply.frame);
      return;
    }
    if (data.events) for (const listener of this.listeners) listener(data.events, data.frame);
  }

  private failAll(error: string) {
    for (const [id, waiting] of this.pending) {
      this.pending.delete(id);
      waiting.resolve({ok: false, events: [], diagnostics: [], focus: null, ms: Date.now() - waiting.at, error});
    }
  }

  request(request: CoreRequest, transfer: object[] = []): Promise<CoreReply> {
    if (this.disposed) return Promise.resolve({ok: false, events: [], diagnostics: [], focus: null, ms: 0, error: "Disposed"});
    if (this.failure) return Promise.resolve({ok: false, events: [], diagnostics: [], focus: null, ms: 0, error: this.failure});
    const id = this.next++;
    return new Promise((resolve) => {
      this.pending.set(id, {resolve, op: request.op, at: Date.now()});
      this.port.postMessage({id, request}, transfer);
    });
  }

  /** Every batch of events the host drains, including those of animated frames. */
  onEvents(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  get busy(): boolean {
    return this.pending.size > 0;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.failAll("Disposed");
    this.listeners.clear();
    // Let the host free the engine before the worker goes.
    try { this.port.postMessage({id: 0, request: {op: "dispose"}}); } catch { /* already gone */ }
    this.port.terminate();
  }
}

/**
 * A port to a host on this thread, for when a worker cannot draw (no
 * OffscreenCanvas). Requests still run one at a time and reply asynchronously.
 */
export function localPort(handle: (request: CoreRequest) => Promise<CoreReply>, attach: (emit: (events: PreviewEvent[], frame?: CoreReply["frame"]) => void) => void): PreviewPort {
  let queue: Promise<unknown> = Promise.resolve();
  let closed = false;
  const port: PreviewPort = {
    onmessage: null,
    postMessage(message: unknown) {
      const {id, request} = message as {id: number; request: CoreRequest};
      queue = queue.then(async () => {
        const reply = await handle(request);
        if (!closed && id !== 0) port.onmessage?.({data: {id, reply}} as MessageEvent);
      });
    },
    terminate() { closed = true; },
  };
  attach((events, frame) => { if (!closed) port.onmessage?.({data: {events, frame}} as MessageEvent); });
  return port;
}
