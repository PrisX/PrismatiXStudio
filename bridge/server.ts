// PrismatiX Studio bridge: the one process that touches the disk, the
// Authoring SDK and the CLI. The UI talks to it over HTTP on 127.0.0.1:
//   POST /bridge/rpc        {method, params} -> {result} | {error}
//   GET  /bridge/events     server-sent events (process output, file changes)
//   GET  /bridge/file?path= the bytes of a file, for <img>/<audio>/<video>
//   PUT  /bridge/fs/write   raw bytes into a file (bridge/transfer.ts)
//   /mcp, /mcp/stdio        the AI assistant's MCP endpoint, with its own
//                           token and rules (bridge/mcp-server.ts)
// Every request carries the session token (header or `token` query), is
// addressed to 127.0.0.1/localhost (no DNS rebinding), and a request that
// changes something comes from the Studio's own page or from no page at all
// (bridge/http-guard.ts). /bridge/file serves only the folders in
// bridge/access.ts.
//
// When the shell exits (stdin closes) the bridge stops taking requests and
// exits once the ones in flight (a save, a transfer) have finished.
//
// The Node.js running this file comes first on PATH for everything it starts
// (the prismatix CLI, pnpm/npm, test-play), so they all share one runtime: the
// one bundled with the desktop app, or yours under `pnpm bridge`.
//
// Run: node bridge/server.ts [--port 0] [--token <t>] [--dev]
// With --dev it listens on 47621 with the token "dev" so Vite can proxy to it.

import {createServer, type IncomingMessage, type ServerResponse} from "node:http";
import {randomBytes} from "node:crypto";
import {createReadStream} from "node:fs";
import {stat} from "node:fs/promises";
import {pipeline} from "node:stream/promises";
import path from "node:path";
import {readdirSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {configureOrigins, devOriginsFrom, hostAllowed, originAllowedForChange, parseRange, studioOriginAllowed, tokensEqual} from "./http-guard.ts";
import {servedPorts} from "./served-ports.ts";
import {stopCliWorkers} from "./cli-workers.ts";
import {fileServable, methods, type BridgeContext} from "./methods.ts";
import {mimeType} from "./mime.ts";
import {receiveFile} from "./transfer.ts";
import {configureMcp, handleMcpRequest, stopMcp} from "./mcp-server.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const option = (name: string) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};

const dev = flag("dev");
// Which pages may call: the app's own, PRISMATIX_DEV_ORIGINS, any loopback page for --dev; never a game it serves.
configureOrigins({dev, extra: devOriginsFrom(process.env.PRISMATIX_DEV_ORIGINS), servedPorts: () => servedPorts});
// A restarted bridge is handed its predecessor's token by the shell, so the
// file URLs the page already holds stay valid.
const token = option("token") ?? process.env.PRISMATIX_BRIDGE_TOKEN ?? (dev ? "dev" : randomBytes(24).toString("hex"));
// Not passed on to the CLI and the other programs the bridge starts.
delete process.env.PRISMATIX_BRIDGE_TOKEN;
const requestedPort = Number(option("port") ?? (dev ? process.env.PRISMATIX_BRIDGE_PORT ?? 47621 : 0));

{
  const nodeDirectory = path.dirname(process.execPath);
  const same = (entry: string) => process.platform === "win32" ? entry.toLowerCase() === nodeDirectory.toLowerCase() : entry === nodeDirectory;
  const rest = (process.env.PATH ?? "").split(path.delimiter).filter((entry) => entry && !same(path.resolve(entry)));
  process.env.PATH = [nodeDirectory, ...rest].join(path.delimiter);
  process.stderr.write(`PrismatiX bridge: node ${process.version} (${process.env.PRISMATIX_NODE_SOURCE ?? "dev"}) at ${process.execPath}\n`);
}

/** JSON requests carry text; files go through /fs/write. */
const maxJsonBytes = 64 * 1024 * 1024;

// Workspaces add their own methods in bridge/methods-<area>.ts files that
// export `methods`; they are merged here so no shared file needs editing.
for (const file of readdirSync(import.meta.dirname).filter((name) => /^methods-[\w-]+\.ts$/u.test(name)).sort()) {
  // One broken module must not keep the rest of the Studio from working.
  try {
    const extra = await import(pathToFileURL(path.join(import.meta.dirname, file)).href) as {methods?: typeof methods};
    Object.assign(methods, extra.methods ?? {});
  } catch (error) {
    process.stderr.write(`PrismatiX bridge: skipped ${file}: ${(error as Error).message}\n`);
  }
}

const clients = new Set<ServerResponse>();
const context: BridgeContext = {
  emit(event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of clients) {
      // A stream that has ended (the bridge stopping, the page gone) takes no more.
      if (client.writableEnded || client.destroyed) clients.delete(client);
      else client.write(frame);
    }
  },
};
configureMcp({emitter: context});

// A fault outside any request (a watcher, a timer, a stream nobody listens
// to) must not take the bridge, and every open project with it, down: once it
// listens, the fault is logged, sent to the page as `bridge.fault` {kind,
// message}, and the bridge keeps serving (files are written atomically, so a
// fault cannot leave one half-written). Before it listens there is nothing to
// keep, and the shell learns of the failure from the exit.
// While stopping, or while a fault is being reported, faults are only logged:
// reporting one must never cause the next.
let listening = false;
let reporting = false;

function fault(kind: "exception" | "rejection", error: unknown) {
  const detail = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`PrismatiX bridge: uncaught ${kind}: ${detail}\n`);
  if (!listening) process.exit(1);
  if (stopping || reporting) return;
  reporting = true;
  try {
    context.emit("bridge.fault", {kind, message: error instanceof Error ? error.message : String(error)});
  } catch {
    // The log line above is what is left.
  } finally {
    reporting = false;
  }
}

process.on("uncaughtException", (error) => fault("exception", error));
process.on("unhandledRejection", (reason) => fault("rejection", reason));

function cors(request: IncomingMessage, response: ServerResponse) {
  const origin = request.headers.origin;
  // Always vary: a plain <img> (no Origin) and a crossOrigin one ask for the
  // same immutable file URL, and the cached copy without CORS headers must not
  // answer the second.
  response.setHeader("Vary", "Origin");
  // Tauri serves the UI from tauri://localhost (macOS) or http://tauri.localhost (Windows).
  if (origin && studioOriginAllowed(origin)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Headers", "content-type, x-bridge-token, x-bridge-path");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
  }
}

function authorized(request: IncomingMessage, url: URL) {
  return tokensEqual(request.headers["x-bridge-token"], token) || tokensEqual(url.searchParams.get("token") ?? undefined, token);
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > maxJsonBytes) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function serveFile(url: URL, request: IncomingMessage, response: ServerResponse) {
  const file = url.searchParams.get("path");
  if (!file || !path.isAbsolute(file)) {
    response.writeHead(400).end();
    return;
  }
  if (!(await fileServable(file))) {
    response.writeHead(403).end();
    return;
  }
  let info;
  try {
    info = await stat(file);
  } catch {
    response.writeHead(404).end();
    return;
  }
  if (!info.isFile()) {
    response.writeHead(404).end();
    return;
  }
  const type = mimeType(file);
  const range = request.headers.range;
  // A `v=` version in the URL pins the bytes, so the browser may keep them;
  // otherwise it revalidates with the file's size and modification time.
  const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const headers: Record<string, string | number> = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": url.searchParams.has("v") ? "private, max-age=31536000, immutable" : "private, no-cache",
    "Last-Modified": info.mtime.toUTCString(),
    ETag: etag,
  };
  if (!range && request.headers["if-none-match"] === etag) {
    response.writeHead(304, headers).end();
    return;
  }
  const head = request.method === "HEAD";
  const answer = parseRange(range, info.size);
  if (answer.kind === "unsatisfiable") {
    response.writeHead(416, {...headers, "Content-Range": `bytes */${info.size}`, "Content-Length": 0}).end();
    return;
  }
  if (answer.kind === "partial") {
    const {start, end} = answer;
    response.writeHead(206, {...headers, "Content-Range": `bytes ${start}-${end}/${info.size}`, "Content-Length": end - start + 1});
    if (head) response.end();
    else await sendFile(createReadStream(file, {start, end}), response);
    return;
  }
  response.writeHead(200, {...headers, "Content-Length": info.size});
  if (head) response.end();
  else await sendFile(createReadStream(file), response);
}

/**
 * Streams a file into a response and closes it however the response ends: a
 * request the page abandons (a worker that is stopped mid-load) must not keep
 * the file open, or Windows refuses to move or delete its folder.
 */
async function sendFile(stream: ReturnType<typeof createReadStream>, response: ServerResponse) {
  try {
    await pipeline(stream, response);
  } catch {
    stream.destroy();
  }
}

// Requests that may write (RPC calls, transfers) still running; the bridge
// waits for them before it exits.
let inFlight = 0;
let stopping = false;
const idleWaiters: (() => void)[] = [];

function track(response: ServerResponse) {
  inFlight += 1;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    inFlight -= 1;
    if (inFlight === 0) for (const resolve of idleWaiters.splice(0)) resolve();
  };
  response.on("finish", finish);
  response.on("close", finish);
}

function whenIdle(): Promise<void> {
  return inFlight === 0 ? Promise.resolve() : new Promise((resolve) => idleWaiters.push(resolve));
}

let listeningPort = requestedPort;

const server = createServer(async (request, response) => {
  if (!hostAllowed(request.headers.host, listeningPort, dev)) {
    response.writeHead(421, {"Content-Type": "text/plain", Connection: "close"}).end("Misdirected request");
    return;
  }
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  // The AI assistant's endpoint answers MCP clients, never a page: no CORS, its own token (bridge/mcp-server.ts).
  if (url.pathname === "/mcp" || url.pathname === "/mcp/stdio") {
    if (stopping) {
      response.writeHead(503).end();
      return;
    }
    try {
      await handleMcpRequest(request, response, url);
    } catch (error) {
      if (response.headersSent) response.destroy();
      else response.writeHead(500, {"Content-Type": "text/plain"}).end(String((error as Error)?.message ?? error));
    }
    return;
  }
  cors(request, response);
  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }
  if (!authorized(request, url)) {
    response.writeHead(401).end();
    return;
  }
  const changes = request.method !== "GET" && request.method !== "HEAD";
  if (changes && !originAllowedForChange(request.headers.origin)) {
    response.writeHead(403, {"Content-Type": "text/plain"}).end("Origin not allowed");
    return;
  }
  if (changes && stopping) {
    response.writeHead(503, {"Content-Type": "application/json", Connection: "close"});
    response.end(JSON.stringify({error: {code: "stopping", message: "The Studio bridge is shutting down"}}));
    return;
  }
  if (changes) track(response);
  const route = url.pathname.replace(/^\/bridge/u, "");
  try {
    if (route === "/rpc" && request.method === "POST") {
      const body = await readBody(request);
      if (body === null) {
        response.writeHead(413, {"Content-Type": "application/json", Connection: "close"});
        response.end(JSON.stringify({error: {code: "too-large", message: `Bridge requests are limited to ${maxJsonBytes} bytes; send files with PUT /bridge/fs/write`}}));
        return;
      }
      const {method, params} = JSON.parse(body) as {method: string; params?: unknown};
      const handler = methods[method];
      if (!handler) {
        response.writeHead(404, {"Content-Type": "application/json"});
        response.end(JSON.stringify({error: {code: "unknown-method", message: `Unknown bridge method ${method}`}}));
        return;
      }
      let answer: string;
      try {
        const result = await handler((params ?? {}) as never, context);
        // Serialized before anything is sent: a value JSON cannot carry (a
        // BigInt, a cycle) becomes an error answer, not a half-sent one.
        answer = JSON.stringify({result: result ?? null});
      } catch (error) {
        const failure = error as NodeJS.ErrnoException & {data?: unknown};
        // `data`: details a refusal carries for the page to word (names, sizes), when it has any.
        const data = failure?.data && typeof failure.data === "object" ? failure.data : undefined;
        answer = JSON.stringify({error: {code: String(failure?.code ?? "failed"), message: String(failure?.message ?? error), ...(data ? {data} : {})}});
      }
      response.writeHead(200, {"Content-Type": "application/json"});
      response.end(answer);
      return;
    }
    if (route === "/events" && request.method === "GET") {
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      response.write(": connected\n\n");
      clients.add(response);
      const keepAlive = setInterval(() => {
        if (!response.writableEnded && !response.destroyed) response.write(": ping\n\n");
      }, 20_000);
      const gone = () => {
        clearInterval(keepAlive);
        clients.delete(response);
      };
      request.on("close", gone);
      // A write to a stream the page dropped fails here, not as an uncaught error.
      response.on("error", gone);
      return;
    }
    if (route === "/fs/write" && request.method === "PUT") {
      await receiveFile(url, request, response);
      return;
    }
    if (route === "/file" && (request.method === "GET" || request.method === "HEAD")) {
      await serveFile(url, request, response);
      return;
    }
    response.writeHead(404).end();
  } catch (error) {
    // Part of an answer already went out: cut the connection so the page sees a failure instead of waiting.
    if (response.headersSent) response.destroy();
    else response.writeHead(500, {"Content-Type": "text/plain"}).end(String((error as Error)?.message ?? error));
  }
});

// A stdio connection of the AI assistant is one request that lasts as long as the client runs.
server.requestTimeout = 0;

server.listen(requestedPort, "127.0.0.1", () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : requestedPort;
  listeningPort = port;
  configureMcp({port});
  listening = true;
  // The Tauri shell reads this line to learn where the bridge listens.
  process.stdout.write(`PRISMATIX_BRIDGE ${JSON.stringify({port, token})}\n`);
});

/** Longest a save or transfer still running may hold up the exit. */
const exitGraceMs = 3000;

async function stop() {
  if (stopping) return;
  stopping = true;
  await stopMcp();
  server.close();
  server.closeIdleConnections();
  for (const client of clients) client.end();
  clients.clear();
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, exitGraceMs).unref());
  await Promise.race([whenIdle(), timeout]);
  // Commands running in a CLI worker are asked to stop (a pack closes its tools).
  await stopCliWorkers();
  process.exit(0);
}

// When the shell that started us exits (its pipe closes), so do we, after
// the writes in flight have landed.
if (!dev) {
  process.stdin.on("end", () => void stop());
  process.stdin.resume();
}
process.on("SIGTERM", () => void stop());
