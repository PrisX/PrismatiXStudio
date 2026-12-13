// PrismatiX Studio as an MCP server: an AI assistant the author already uses
// (Claude Desktop, Claude Code, Cursor, VS Code) connects to the running
// Studio and works in the open project alongside the author.
//
// Transport: Streamable HTTP at /mcp on the bridge's own loopback port (the
// SDK's createMcpHandler: the 2026-07-28 revision and stateless 2025-era
// serving), plus /mcp/stdio, one long POST that carries a stdio connection
// for clients that only start programs: bridge/mcp-launcher.ts pipes its
// stdin and stdout through it. The launcher finds the port and token in
// <settings>/mcp-endpoint.json, so a client's configuration never holds the
// token and stays valid across restarts.
//
// Safety: off until the author turns it on for the open project (the page
// calls mcp.enable). Every request must be addressed to 127.0.0.1/localhost
// (server.ts checks Host), come from no web page (any Origin is refused: a
// browser page cannot reach it, the Studio's own included) and carry this
// session's token as `Authorization: Bearer`. The token is not the bridge's:
// it opens these routes only. A client the author disconnects is refused
// until the assistant is turned on again. Tools run in the Studio's page
// (src/lib/mcp), which treats every argument as untrusted, confines paths to
// the open project and asks the author before anything destructive.

import {randomBytes, randomUUID} from "node:crypto";
import {chmod, mkdir, rm} from "node:fs/promises";
import type {IncomingMessage, ServerResponse} from "node:http";
import path from "node:path";
import {Readable} from "node:stream";
import {writeAtomic} from "./atomic.ts";
import {tokensEqual} from "./http-guard.ts";
import {mcpSdk} from "./mcp-sdk.ts";
import {mcpInstructions, mcpTools, type McpToolDefinition} from "./mcp-tools.ts";
import {settingsDirectory} from "./trust.ts";

export interface McpEmitter {
  emit(event: string, data: unknown): void;
}

/** The project the author turned the assistant on for, and the page that runs its tools. */
export interface McpHost {
  root: string;
  name: string;
  pageId: string;
  since: number;
}

export interface McpClient {
  key: string;
  name: string;
  version?: string;
  transport: "http" | "stdio";
  firstSeen: number;
  lastSeen: number;
  calls: number;
  /** Open stdio connections (a launcher each). */
  connections: number;
}

/** What a tool call answers, as the page sends it back (mcp.reply). */
export type McpReply =
  | {ok: true; result: {structured?: unknown; text?: string; image?: {data: string; mimeType: string}}}
  | {ok: false; code: string; message: string; data?: unknown};

interface PendingCall {
  resolve(reply: McpReply): void;
  timer: ReturnType<typeof setTimeout>;
  tool: string;
  client: string;
}

const serverName = "prismatix-studio";
/** How long a call may run in the page; asking the author and the first frame take longest. */
const callTimeoutMs: Record<string, number> = {delete_file: 150_000, remove_pack: 150_000, render_frame: 180_000, start_play: 180_000, check_project: 360_000, walk_story: 180_000};
const defaultTimeoutMs = 120_000;
/** Tests shorten every wait (PRISMATIX_MCP_CALL_TIMEOUT_MS). */
const timeoutOverrideMs = Number(process.env.PRISMATIX_MCP_CALL_TIMEOUT_MS) || 0;
const maxBodyBytes = 4 * 1024 * 1024;

const state = {
  host: null as McpHost | null,
  token: null as string | null,
  port: 0,
  emitter: null as McpEmitter | null,
  clients: new Map<string, McpClient>(),
  /** Clients the author disconnected; refused until the assistant is turned on again. */
  blocked: new Set<string>(),
  pending: new Map<string, PendingCall>(),
  /** Open stdio connections and the client each belongs to. */
  pipes: new Map<ServerResponse, McpClient>(),
  handler: null as null | {fetch(request: Request, options?: {parsedBody?: unknown}): Promise<Response>; close(): Promise<void>},
  /** Per HTTP request, the client it came from (the server factory reads it). */
  requestClients: new WeakMap<Request, McpClient>(),
};

export function configureMcp(options: {emitter?: McpEmitter; port?: number}) {
  if (options.emitter) state.emitter = options.emitter;
  if (options.port !== undefined) state.port = options.port;
}

export function mcpEndpointFile(): string {
  return path.join(settingsDirectory(), "mcp-endpoint.json");
}

export function mcpUrl(): string {
  return `http://127.0.0.1:${state.port}/mcp`;
}

/** The command a client starts for the stdio connection: this Node.js and the launcher beside this file. */
export function launcherCommand(): {command: string; args: string[]} {
  return {command: process.execPath, args: [path.join(import.meta.dirname, "mcp-launcher.ts")]};
}

export function mcpStatus() {
  return {
    enabled: state.host !== null,
    host: state.host,
    url: mcpUrl(),
    token: state.token,
    launcher: launcherCommand(),
    endpointFile: mcpEndpointFile(),
    clients: [...state.clients.values()].sort((a, b) => b.lastSeen - a.lastSeen),
    blocked: [...state.blocked],
  };
}

function emit(event: string, data: unknown) {
  try {
    state.emitter?.emit(event, data);
  } catch {
    // The page learns of it with the next status.
  }
}

function statusChanged() {
  emit("mcp.status", mcpStatus());
}

async function writeEndpointFile() {
  if (!state.host || !state.token) return;
  const file = mcpEndpointFile();
  await mkdir(path.dirname(file), {recursive: true});
  await writeAtomic(file, `${JSON.stringify({url: mcpUrl(), stdio: `${mcpUrl()}/stdio`, token: state.token, pid: process.pid, project: state.host.name}, null, 2)}\n`);
  // Readable by this user only where the system has such modes (on Windows the profile folder is already private).
  await chmod(file, 0o600).catch(() => undefined);
}

async function removeEndpointFile() {
  await rm(mcpEndpointFile(), {force: true}).catch(() => undefined);
}

/** Turns the assistant on for a project; the page `pageId` runs the tools. */
export async function enableMcp(host: {root: string; name: string; pageId: string}) {
  if (typeof host.root !== "string" || !path.isAbsolute(host.root) || typeof host.pageId !== "string" || !host.pageId)
    throw Object.assign(new Error("mcp.enable needs the project root and the page id"), {code: "bad-request"});
  const changedProject = state.host !== null && state.host.root !== host.root;
  if (changedProject || state.host === null) state.blocked.clear();
  if (changedProject) closePipes();
  state.token ??= randomBytes(32).toString("base64url");
  state.host = {root: host.root, name: String(host.name ?? "").slice(0, 200), pageId: host.pageId, since: state.host?.root === host.root ? state.host.since : Date.now()};
  await writeEndpointFile();
  statusChanged();
  return mcpStatus();
}

/** Turns it off: every connection is closed, every call waiting is answered, the endpoint file goes. */
export async function disableMcp(pageId?: string) {
  if (pageId && state.host && state.host.pageId !== pageId) return mcpStatus();
  state.host = null;
  closePipes();
  failPending("off", "The author turned the AI assistant off in PrismatiX Studio.");
  await state.handler?.close().catch(() => undefined);
  state.handler = null;
  await removeEndpointFile();
  statusChanged();
  return mcpStatus();
}

/** A new token: every client must connect again (the launcher reads the new one by itself). */
export async function rotateMcpToken() {
  state.token = randomBytes(32).toString("base64url");
  closePipes();
  await writeEndpointFile();
  statusChanged();
  return mcpStatus();
}

/** Disconnects a client and refuses it until the assistant is turned on again. */
export function disconnectClient(key: string) {
  state.blocked.add(key);
  for (const [pipe, client] of state.pipes) if (client.key === key) pipe.destroy();
  for (const [id, call] of state.pending) {
    if (call.client !== key) continue;
    clearTimeout(call.timer);
    state.pending.delete(id);
    call.resolve({ok: false, code: "disconnected", message: "The author disconnected this assistant in PrismatiX Studio."});
  }
  statusChanged();
  return mcpStatus();
}

export function allowClient(key: string) {
  state.blocked.delete(key);
  statusChanged();
  return mcpStatus();
}

function closePipes() {
  for (const pipe of state.pipes.keys()) pipe.destroy();
  state.pipes.clear();
  for (const client of state.clients.values()) client.connections = 0;
}

function failPending(code: string, message: string) {
  for (const [id, call] of state.pending) {
    clearTimeout(call.timer);
    state.pending.delete(id);
    call.resolve({ok: false, code, message});
  }
}

/** The page's answer to a call it was sent (mcp.reply). */
export function receiveReply(id: string, reply: McpReply): boolean {
  const call = state.pending.get(id);
  if (!call) return false;
  clearTimeout(call.timer);
  state.pending.delete(id);
  call.resolve(reply);
  return true;
}

export async function stopMcp() {
  closePipes();
  failPending("off", "PrismatiX Studio is closing.");
  await removeEndpointFile();
}

// Clients ---------------------------------------------------------------------------

function clientNamed(key: string, name: string, version: string | undefined, transport: McpClient["transport"]): McpClient {
  let client = state.clients.get(key);
  if (!client) {
    client = {key, name, version, transport, firstSeen: Date.now(), lastSeen: Date.now(), calls: 0, connections: 0};
    state.clients.set(key, client);
    statusChanged();
  }
  return client;
}

/** The client a body names (2026 `_meta`, or a 2025 `initialize`), else null. */
function clientInfoOf(message: unknown): {name: string; version?: string} | null {
  const list = Array.isArray(message) ? message : [message];
  for (const item of list) {
    const params = (item as {params?: Record<string, unknown>} | null)?.params;
    if (!params || typeof params !== "object") continue;
    const info = (params.clientInfo ?? (params._meta as Record<string, unknown> | undefined)?.["io.modelcontextprotocol/clientInfo"]) as {name?: unknown; version?: unknown} | undefined;
    if (info && typeof info.name === "string" && info.name.trim()) return {name: info.name.trim().slice(0, 120), ...(typeof info.version === "string" ? {version: info.version.slice(0, 60)} : {})};
  }
  return null;
}

/** HTTP requests of one client share its User-Agent; the name comes from the first request that says it. */
const namesByAgent = new Map<string, {name: string; version?: string}>();

function httpClient(request: IncomingMessage, body: unknown): McpClient {
  const agent = String(request.headers["user-agent"] ?? "unknown").slice(0, 200);
  const said = clientInfoOf(body);
  if (said) namesByAgent.set(agent, said);
  const info = said ?? namesByAgent.get(agent) ?? {name: agent};
  const key = `http:${info.name}`;
  const client = clientNamed(key, info.name, info.version, "http");
  if (said && client.version !== said.version) client.version = said.version;
  return client;
}

// Tools -------------------------------------------------------------------------------

function errorResult(code: string, message: string, data?: unknown) {
  return {
    isError: true,
    content: [{type: "text" as const, text: `${code}: ${message}`}],
    structuredContent: {error: {code, message, ...(data === undefined ? {} : {data})}},
  };
}

/** Carries a call to the page and waits for its answer. */
async function relay(tool: McpToolDefinition, args: unknown, client: McpClient) {
  const host = state.host;
  if (!host) return errorResult("no-project", "No project is open in PrismatiX Studio with the AI assistant on.");
  if (state.blocked.has(client.key)) return errorResult("disconnected", "The author disconnected this assistant in PrismatiX Studio.");
  client.calls += 1;
  client.lastSeen = Date.now();
  const id = randomUUID();
  const reply = await new Promise<McpReply>((resolve) => {
    const timeout = timeoutOverrideMs || (callTimeoutMs[tool.name] ?? defaultTimeoutMs);
    const timer = setTimeout(() => {
      state.pending.delete(id);
      resolve({ok: false, code: "timeout", message: `PrismatiX Studio did not answer within ${Math.round(timeout / 1000)} seconds.`});
    }, timeout);
    state.pending.set(id, {resolve, timer, tool: tool.name, client: client.key});
    emit("mcp.call", {id, pageId: host.pageId, tool: tool.name, args: args ?? {}, client: {key: client.key, name: client.name}});
  });
  client.lastSeen = Date.now();
  statusChanged();
  if (!reply.ok) return errorResult(reply.code, reply.message, reply.data);
  const content: ({type: "text"; text: string} | {type: "image"; data: string; mimeType: string})[] = [];
  const {structured, text, image} = reply.result ?? {};
  if (text) content.push({type: "text", text});
  if (structured !== undefined) content.push({type: "text", text: JSON.stringify(structured, null, 1)});
  if (image && typeof image.data === "string" && /^image\/(png|jpeg)$/u.test(image.mimeType)) content.push({type: "image", data: image.data, mimeType: image.mimeType});
  if (content.length === 0) content.push({type: "text", text: "Done."});
  return {content, ...(structured && typeof structured === "object" && !Array.isArray(structured) ? {structuredContent: structured as Record<string, unknown>} : {})};
}

async function buildServer(client: McpClient) {
  const sdk = await mcpSdk();
  const server = new sdk.McpServer({name: serverName, title: "PrismatiX Studio", version: "0.1.0"}, {instructions: mcpInstructions});
  for (const tool of mcpTools) {
    server.registerTool(tool.name, {
      title: tool.title,
      description: tool.description,
      inputSchema: sdk.fromJsonSchema(tool.inputSchema as never),
      annotations: {title: tool.title, ...tool.annotations},
    }, ((args: unknown) => relay(tool, args, client)) as never);
  }
  return server;
}

async function handler() {
  if (state.handler) return state.handler;
  const sdk = await mcpSdk();
  state.handler = sdk.createMcpHandler(async (context) => {
    const client = (context.requestInfo && state.requestClients.get(context.requestInfo)) ?? clientNamed("http:unknown", "unknown", undefined, "http");
    return buildServer(client);
  }, {legacy: "stateless", responseMode: "auto", maxRequestBodySize: maxBodyBytes, onerror: (error) => process.stderr.write(`PrismatiX bridge: MCP: ${error.message}\n`), logger: quietLogger});
  return state.handler;
}

const quietLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: (...parts: unknown[]) => process.stderr.write(`PrismatiX bridge: MCP: ${parts.map(String).join(" ")}\n`),
  error: (...parts: unknown[]) => process.stderr.write(`PrismatiX bridge: MCP: ${parts.map(String).join(" ")}\n`),
} as never;

// HTTP -----------------------------------------------------------------------------------

function refuse(response: ServerResponse, status: number, code: string, message: string, headers: Record<string, string> = {}) {
  response.writeHead(status, {"Content-Type": "application/json", "Cache-Control": "no-store", ...headers});
  // A JSON-RPC error without an id, as the transport rules have it for a refused request.
  response.end(JSON.stringify({jsonrpc: "2.0", id: null, error: {code: -32001, message, data: {code}}}));
}

/** The bearer token of a request, if any. */
function bearer(request: IncomingMessage): string | undefined {
  const header = request.headers.authorization;
  const match = typeof header === "string" ? /^Bearer\s+(\S+)\s*$/iu.exec(header) : null;
  return match?.[1];
}

/** Checks every MCP request passes before a tool can run; null when it may go on. */
export function mcpRefusal(request: Pick<IncomingMessage, "headers">): {status: number; code: string; message: string} | null {
  // No web page may call: a browser always sends Origin on these requests, an MCP client never does.
  if (request.headers.origin !== undefined) return {status: 403, code: "origin", message: "Requests from web pages are not accepted."};
  if (!state.token || !tokensEqual(bearer(request as IncomingMessage), state.token)) return {status: 401, code: "token", message: "A valid PrismatiX Studio token is required (Authorization: Bearer)."};
  if (!state.host) return {status: 503, code: "off", message: "The AI assistant is off in PrismatiX Studio, or no project is open."};
  return null;
}

async function readBody(request: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > maxBodyBytes) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Serves /mcp and /mcp/stdio; false for any other route. Host was checked by the caller. */
export async function handleMcpRequest(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> {
  const route = url.pathname;
  if (route !== "/mcp" && route !== "/mcp/stdio") return false;
  const refusal = mcpRefusal(request);
  if (refusal) {
    // Drain what was sent, so the client reads the answer instead of a reset.
    request.resume();
    refuse(response, refusal.status, refusal.code, refusal.message, refusal.status === 401 ? {"WWW-Authenticate": "Bearer realm=\"prismatix-studio\""} : {});
    return true;
  }
  if (route === "/mcp/stdio") {
    if (request.method !== "POST") {
      refuse(response, 405, "method", "POST only.", {Allow: "POST"});
      return true;
    }
    await serveStdioPipe(request, response);
    return true;
  }
  if (request.method !== "POST" && request.method !== "GET" && request.method !== "DELETE") {
    refuse(response, 405, "method", "Method not allowed.", {Allow: "POST, GET, DELETE"});
    return true;
  }
  const body = request.method === "POST" ? await readBody(request) : Buffer.alloc(0);
  if (body === null) {
    refuse(response, 413, "too-large", `Requests are limited to ${maxBodyBytes} bytes.`);
    return true;
  }
  let parsed: unknown;
  try {
    parsed = body.length > 0 ? JSON.parse(body.toString("utf8")) : undefined;
  } catch {
    parsed = undefined;
  }
  const client = httpClient(request, parsed);
  if (state.blocked.has(client.key)) {
    refuse(response, 403, "disconnected", "The author disconnected this assistant in PrismatiX Studio.");
    return true;
  }
  client.lastSeen = Date.now();
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const webRequest = new Request(`http://127.0.0.1:${state.port}/mcp`, {method: request.method, headers, ...(request.method === "POST" ? {body} : {})});
  state.requestClients.set(webRequest, client);
  const abort = new AbortController();
  response.on("close", () => abort.abort());
  const answer = await (await handler()).fetch(webRequest, parsed === undefined ? {} : {parsedBody: parsed});
  const out: Record<string, string> = {};
  answer.headers.forEach((value, name) => (out[name] = value));
  response.writeHead(answer.status, out);
  if (!answer.body) {
    response.end();
    return true;
  }
  const stream = Readable.fromWeb(answer.body as never, {signal: abort.signal});
  stream.on("error", () => response.destroy());
  stream.pipe(response);
  return true;
}

/** One stdio connection, carried by a launcher: the request body is the client's stdin, the response its stdout. */
async function serveStdioPipe(request: IncomingMessage, response: ServerResponse) {
  const sdk = await mcpSdk();
  const agent = String(request.headers["user-agent"] ?? "launcher").slice(0, 200);
  const client = clientNamed(`stdio:${agent}:${randomUUID()}`, "stdio client", undefined, "stdio");
  // Learn the client's name from its opening message, and key it by that name.
  let pending = "";
  const sniff = (chunk: Buffer) => {
    pending += chunk.toString("utf8");
    let newline = pending.indexOf("\n");
    while (newline >= 0) {
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      newline = pending.indexOf("\n");
      try {
        const info = clientInfoOf(JSON.parse(line));
        if (info) {
          request.off("data", sniff);
          const named = `stdio:${info.name}`;
          state.clients.delete(client.key);
          const existing = state.clients.get(named);
          const record = existing ?? client;
          record.key = named;
          record.name = info.name;
          record.version = info.version;
          record.lastSeen = Date.now();
          record.connections = (existing ? existing.connections : 0) + 1;
          state.clients.set(named, record);
          state.pipes.set(response, record);
          if (state.blocked.has(named)) response.destroy();
          statusChanged();
          return;
        }
      } catch {
        // Not a JSON line: the transport answers it.
      }
    }
    if (pending.length > 1_000_000) request.off("data", sniff);
  };
  request.on("data", sniff);
  state.pipes.set(response, client);
  client.connections += 1;
  response.writeHead(200, {"Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no"});
  response.flushHeaders();
  const transport = new sdk.StdioServerTransport(request as unknown as Readable, response);
  const record = () => state.pipes.get(response) ?? client;
  const handle = sdk.serveStdio(() => buildServer(record()), {transport, onerror: () => undefined});
  const done = () => {
    const owner = state.pipes.get(response);
    state.pipes.delete(response);
    if (owner) owner.connections = Math.max(0, owner.connections - 1);
    void handle.close().catch(() => undefined);
    statusChanged();
  };
  response.on("close", done);
  request.on("error", () => response.destroy());
}
