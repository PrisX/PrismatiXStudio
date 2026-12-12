import {readFile} from "node:fs/promises";
import {connect, type Socket} from "node:net";
import path from "node:path";

// The Story debugger of the game Play runs (`prismatix run --dev`): its
// Player keeps a development session on a loopback port (the engine's
// Applications/Player/DevSession.h), recorded by the CLI in
// <project>/.prismatix/play-session.json with the session's secret. The
// Studio's page asks through here: play.debug sends one debugger request
// (op `debug`, Engine/Session/StoryDebugger.h) and answers the Player's
// {response, events}; play.debugEvents keeps one `debugEvents` waiting, which
// the Player answers as soon as the story stops or ends (a Player older than
// that op has events only in the reply to the next request: the page then
// asks `state` while the story runs).
//
// One connection per project, opened on the first request and kept while the
// record names the same Player; a new Play (another port or secret) opens a
// new one. Nothing is opened when the author never debugs.

interface PlaySessionRecord {
  ownerPid: number;
  playerPid: number;
  port: number;
  token: string;
}

type Reply = {ok: true; result: Record<string, unknown>} | {ok: false; error: {code: string; message: string}};

/** The connection went away (the game closed): never shown, it means "no game". */
const lost = "LOST";

function requireAbsolute(value: unknown, name: string): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
}

/** The record the CLI keeps for the game it started (play-session.ts), when it is well formed. */
export async function readPlaySession(projectRoot: string): Promise<PlaySessionRecord | null> {
  let value: unknown;
  try {
    value = JSON.parse(await readFile(path.join(projectRoot, ".prismatix", "play-session.json"), "utf8"));
  } catch {
    return null;
  }
  const record = value as Partial<PlaySessionRecord> & {format?: unknown; schemaRevision?: unknown};
  if (!record || typeof record !== "object" || record.format !== "PrismatiXPlaySession" || record.schemaRevision !== 1) return null;
  if (!Number.isSafeInteger(record.port) || record.port! <= 0 || record.port! > 65535) return null;
  if (typeof record.token !== "string" || !/^[A-Za-z0-9_-]{32,256}$/u.test(record.token)) return null;
  if (!Number.isSafeInteger(record.playerPid) || !Number.isSafeInteger(record.ownerPid)) return null;
  return {ownerPid: record.ownerPid!, playerPid: record.playerPid!, port: record.port!, token: record.token};
}

/** One connection to a game's development session: newline-delimited JSON, one answer per request, in order. */
export class DevSessionConnection {
  private buffer = "";
  private nextId = 1;
  private readonly waiting = new Map<number, (reply: Reply) => void>();
  closed = false;
  private readonly socket: Socket;
  readonly record: PlaySessionRecord;

  private constructor(socket: Socket, record: PlaySessionRecord) {
    this.socket = socket;
    this.record = record;
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      for (let newline = this.buffer.indexOf("\n"); newline >= 0; newline = this.buffer.indexOf("\n")) {
        const line = this.buffer.slice(0, newline);
        this.buffer = this.buffer.slice(newline + 1);
        let message: {id?: unknown; ok?: unknown; result?: unknown; error?: {code?: unknown; message?: unknown}};
        try {
          message = JSON.parse(line) as typeof message;
        } catch {
          continue;
        }
        const accept = typeof message.id === "number" ? this.waiting.get(message.id) : undefined;
        if (!accept) continue;
        this.waiting.delete(message.id as number);
        accept(message.ok === true
          ? {ok: true, result: (message.result ?? {}) as Record<string, unknown>}
          : {ok: false, error: {code: String(message.error?.code ?? "PXDEBUG1102"), message: String(message.error?.message ?? "no answer")}});
      }
    });
    const gone = () => {
      this.closed = true;
      for (const accept of this.waiting.values()) accept({ok: false, error: {code: lost, message: "the game closed the connection"}});
      this.waiting.clear();
    };
    socket.on("close", gone);
    socket.on("error", gone);
  }

  static open(record: PlaySessionRecord, timeoutMs = 2000): Promise<DevSessionConnection> {
    return new Promise((accept, reject) => {
      const socket = connect({host: "127.0.0.1", port: record.port});
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error("the game does not answer"));
      }, timeoutMs);
      socket.once("connect", () => {
        clearTimeout(timer);
        accept(new DevSessionConnection(socket, record));
      });
      socket.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  request(op: string, body: Record<string, unknown>, timeoutMs = 10_000): Promise<Reply> {
    if (this.closed) return Promise.resolve({ok: false, error: {code: lost, message: "the game closed the connection"}});
    const id = this.nextId++;
    return new Promise((accept) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        accept({ok: false, error: {code: "PXDEBUG1102", message: `the game did not answer ${op} within ${timeoutMs} ms`}});
      }, timeoutMs);
      this.waiting.set(id, (reply) => {
        clearTimeout(timer);
        accept(reply);
      });
      this.socket.write(`${JSON.stringify({...body, id, op, token: this.record.token})}\n`);
    });
  }

  close() {
    this.closed = true;
    this.socket.destroy();
  }
}

const connections = new Map<string, Promise<DevSessionConnection>>();

async function connectionFor(projectRoot: string): Promise<DevSessionConnection | null> {
  const record = await readPlaySession(projectRoot);
  const key = process.platform === "win32" ? projectRoot.toLowerCase() : projectRoot;
  const existing = connections.get(key);
  if (existing) {
    const open = await existing.catch(() => null);
    if (open && !open.closed && record && open.record.port === record.port && open.record.token === record.token) return open;
    open?.close();
    connections.delete(key);
  }
  if (!record) return null;
  const pending = DevSessionConnection.open(record);
  connections.set(key, pending);
  try {
    return await pending;
  } catch {
    connections.delete(key);
    return null;
  }
}

/** Closes every connection (tests; the bridge exiting). */
export async function closeDebugConnections() {
  const all = [...connections.values()];
  connections.clear();
  for (const pending of all) (await pending.catch(() => null))?.close();
}

export const methods = {
  /**
   * One Story debugger request to the game Play started for this project:
   * {status: "ok", response, events} (events since the last request), or
   * {status: "no-game"} when no game of this project is open, or
   * {status: "failed", code, message} when it did not answer.
   */
  "play.debug": async (params: {projectRoot?: unknown; request?: unknown}) => {
    const root = requireAbsolute(params.projectRoot, "projectRoot");
    const request = params.request;
    if (!request || typeof request !== "object" || Array.isArray(request) || typeof (request as {command?: unknown}).command !== "string")
      throw Object.assign(new Error("request must be a Story debugger request"), {code: "bad-params"});
    const connection = await connectionFor(root);
    if (!connection) return {status: "no-game" as const};
    const reply = await connection.request("debug", {request});
    if (!reply.ok) {
      if (reply.error.code === lost) return {status: "no-game" as const};
      return {status: "failed" as const, code: reply.error.code, message: reply.error.message};
    }
    return {
      status: "ok" as const,
      response: reply.result.response ?? null,
      events: Array.isArray(reply.result.events) ? reply.result.events : [],
    };
  },

  /**
   * Waits for the game's next debugger events (DevSession op `debugEvents`,
   * engine 73d0f237): answered as soon as the story stops or ends, else
   * after `timeoutMs` (default 25 s, at most 60 s) with none. {status: "ok",
   * events, timedOut?, replaced?}; "no-game" when no game of this project is
   * open; "failed" with the Player's code (PXPLAYER5042 from a Player that
   * predates the op).
   */
  "play.debugEvents": async (params: {projectRoot?: unknown; timeoutMs?: unknown}) => {
    const root = requireAbsolute(params.projectRoot, "projectRoot");
    const timeoutMs = typeof params.timeoutMs === "number" && Number.isInteger(params.timeoutMs)
      ? Math.min(60_000, Math.max(1000, params.timeoutMs)) : 25_000;
    const connection = await connectionFor(root);
    if (!connection) return {status: "no-game" as const};
    // The Player answers by the deadline; a little more for the way back.
    const reply = await connection.request("debugEvents", {timeoutMs}, timeoutMs + 5000);
    if (!reply.ok) {
      if (reply.error.code === lost) return {status: "no-game" as const};
      return {status: "failed" as const, code: reply.error.code, message: reply.error.message};
    }
    return {
      status: "ok" as const,
      events: Array.isArray(reply.result.events) ? reply.result.events : [],
      ...(reply.result.timedOut === true ? {timedOut: true} : {}),
      ...(reply.result.replaced === true ? {replaced: true} : {}),
    };
  },
};
