// The Studio as an MCP server, end to end at the bridge (bridge/mcp-server.ts,
// bridge/mcp-launcher.ts, bridge/mcp-clients.ts): the official MCP client SDK
// connects over Streamable HTTP and through the stdio launcher to a real
// bridge; a stand-in page answers the calls the bridge relays (as the
// Studio's page does over its event stream). Checked: off by default; Host,
// Origin and token refusal; the tool list; relaying and timeouts; disconnect
// and turn off; a new token; and client configuration written only where
// each client reads it.
// Run: pnpm test

import assert from "node:assert/strict";
import {spawn, type ChildProcessWithoutNullStreams} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {request as httpRequest} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, before, test} from "node:test";
import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {mcpTools} from "../../bridge/mcp-tools.ts";

const bridgeToken = "bridge-token-0123456789";
const launcher = path.resolve(import.meta.dirname, "../../bridge/mcp-launcher.ts");
let bridge: ChildProcessWithoutNullStreams;
let port = 0;
let scratch = "";
let settings = "";
let project = "";
let home = "";
const pageId = "page-1";

/** What the stand-in page answers: by tool name. */
const answers = new Map<string, (args: Record<string, unknown>) => unknown>();
const seen: {tool: string; args: Record<string, unknown>; client: {key: string; name: string}}[] = [];

function env(): NodeJS.ProcessEnv {
  return {...process.env, PRISMATIX_STUDIO_SETTINGS_DIR: settings, USERPROFILE: home, HOME: home, APPDATA: path.join(home, "AppData", "Roaming"), XDG_CONFIG_HOME: path.join(home, ".config"), PRISMATIX_MCP_SDK: process.env.PRISMATIX_MCP_SDK ?? "package", PRISMATIX_MCP_CALL_TIMEOUT_MS: "1500"};
}

function start(): Promise<void> {
  bridge = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", path.resolve(import.meta.dirname, "../../bridge/server.ts"), "--port", "0", "--token", bridgeToken], {
    stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: env(),
  });
  bridge.stderr.resume();
  return new Promise((resolve, reject) => {
    let out = "";
    bridge.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      out += chunk;
      const match = /PRISMATIX_BRIDGE (\{.*\})/u.exec(out);
      if (match) {
        port = (JSON.parse(match[1]!) as {port: number}).port;
        resolve();
      }
    });
    bridge.on("exit", (code) => reject(new Error(`bridge exited (${code})`)));
  });
}

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function send(options: {method?: string; path: string; headers?: Record<string, string>; body?: string}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({host: "127.0.0.1", port, method: options.method ?? "GET", path: options.path, headers: {host: `127.0.0.1:${port}`, ...options.headers}}, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({status: res.statusCode ?? 0, headers: res.headers, body}));
    });
    req.on("error", reject);
    req.end(options.body);
  });
}

async function rpc<T = unknown>(method: string, params: unknown): Promise<T> {
  const reply = await send({method: "POST", path: "/bridge/rpc", headers: {"content-type": "application/json", "x-bridge-token": bridgeToken}, body: JSON.stringify({method, params})});
  const parsed = JSON.parse(reply.body) as {result?: T; error?: {code: string; message: string}};
  if (parsed.error) throw Object.assign(new Error(parsed.error.message), {code: parsed.error.code});
  return parsed.result as T;
}

/** The stand-in page: reads the bridge's event stream and answers each call meant for it. */
function startPage(): () => void {
  const req = httpRequest({host: "127.0.0.1", port, path: `/bridge/events?token=${bridgeToken}`, headers: {host: `127.0.0.1:${port}`}}, (res) => {
    let buffer = "";
    res.setEncoding("utf8").on("data", (chunk: string) => {
      buffer += chunk;
      let end = buffer.indexOf("\n\n");
      while (end >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        end = buffer.indexOf("\n\n");
        const event = /^event: (.+)$/mu.exec(frame)?.[1];
        const data = /^data: (.+)$/mu.exec(frame)?.[1];
        if (event !== "mcp.call" || !data) continue;
        const call = JSON.parse(data) as {id: string; pageId: string; tool: string; args: Record<string, unknown>; client: {key: string; name: string}};
        if (call.pageId !== pageId) continue;
        seen.push(call);
        const answer = answers.get(call.tool);
        if (!answer) continue; // Never answered: the call times out.
        let reply: unknown;
        try {
          reply = {ok: true, result: answer(call.args)};
        } catch (error) {
          reply = {ok: false, code: (error as {code?: string}).code ?? "failed", message: (error as Error).message};
        }
        void rpc("mcp.reply", {id: call.id, reply});
      }
    });
  });
  req.end();
  return () => req.destroy();
}

let stopPage: () => void = () => undefined;
const mcpUrl = () => new URL(`http://127.0.0.1:${port}/mcp`);

async function httpClient(token: string, name = "test-http-client"): Promise<Client> {
  const client = new Client({name, version: "1.0.0"});
  await client.connect(new StreamableHTTPClientTransport(mcpUrl(), {requestInit: {headers: {Authorization: `Bearer ${token}`}}}));
  return client;
}

async function stdioClient(name = "test-stdio-client"): Promise<Client> {
  const client = new Client({name, version: "2.0.0"});
  const stringEnv = Object.fromEntries(Object.entries(env()).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  await client.connect(new StdioClientTransport({command: process.execPath, args: [launcher], env: stringEnv, stderr: "ignore"}));
  return client;
}

const textOf = (result: {content?: unknown}) => ((result.content as {type: string; text?: string}[] | undefined) ?? []).filter((item) => item.type === "text").map((item) => item.text).join("\n");

before(async () => {
  scratch = await mkdtemp(path.join(tmpdir(), "studio-mcp-"));
  settings = path.join(scratch, "settings");
  home = path.join(scratch, "home");
  project = path.join(scratch, "game");
  await mkdir(settings, {recursive: true});
  await mkdir(home, {recursive: true});
  await mkdir(project, {recursive: true});
  await writeFile(path.join(project, "prismatix.json"), "{}\n");
  await start();
  stopPage = startPage();
  answers.set("get_studio_context", () => ({structured: {project: {name: "Test Game"}}}));
  answers.set("read_story", (args) => ({structured: {scene: args.scene, revision: "r1", blocks: []}}));
  answers.set("render_frame", () => ({image: {data: Buffer.from("png").toString("base64"), mimeType: "image/png"}, structured: {width: 960, height: 540}}));
  answers.set("edit_story", () => {
    throw Object.assign(new Error("The scene changed since you read it"), {code: "conflict"});
  });
});

after(async () => {
  stopPage();
  bridge.stdin.end();
  bridge.kill();
  await rm(scratch, {recursive: true, force: true}).catch(() => undefined);
});

test("off by default: the endpoint refuses every request and writes no endpoint file", async () => {
  const status = await rpc<{enabled: boolean; token: string | null}>("mcp.status", {});
  assert.equal(status.enabled, false);
  assert.equal(status.token, null);
  const reply = await send({method: "POST", path: "/mcp", headers: {"content-type": "application/json", authorization: "Bearer anything"}, body: "{}"});
  assert.equal(reply.status, 401);
  assert.equal(existsSync(path.join(settings, "mcp-endpoint.json")), false);
});

test("turned on for a project: a token, the endpoint file, and the official client sees every tool", async () => {
  const status = await rpc<{enabled: boolean; token: string; url: string}>("mcp.enable", {root: project, name: "Test Game", pageId});
  assert.equal(status.enabled, true);
  assert.ok(status.token.length >= 40, "a long random token");
  assert.notEqual(status.token, bridgeToken);
  const file = JSON.parse(await readFile(path.join(settings, "mcp-endpoint.json"), "utf8")) as {url: string; token: string};
  assert.equal(file.token, status.token);
  assert.equal(file.url, `http://127.0.0.1:${port}/mcp`);
  const client = await httpClient(status.token);
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), mcpTools.map((tool) => tool.name).sort());
  const deleting = tools.tools.find((tool) => tool.name === "delete_file")!;
  assert.equal(deleting.annotations?.destructiveHint, true);
  assert.equal(tools.tools.find((tool) => tool.name === "read_story")!.annotations?.readOnlyHint, true);
  assert.match(client.getInstructions() ?? "", /revision/u);
  await client.close();
});

test("Host, Origin and token are checked before anything runs", async () => {
  const {token} = await rpc<{token: string}>("mcp.status", {});
  const body = JSON.stringify({jsonrpc: "2.0", id: 1, method: "tools/list", params: {}});
  const headers = {"content-type": "application/json", accept: "application/json, text/event-stream"};
  assert.equal((await send({method: "POST", path: "/mcp", headers: {...headers, host: `evil.example:${port}`, authorization: `Bearer ${token}`}, body})).status, 421);
  assert.equal((await send({method: "POST", path: "/mcp", headers: {...headers, origin: "https://evil.example", authorization: `Bearer ${token}`}, body})).status, 403);
  // Not even the Studio's own page: a page never speaks MCP.
  assert.equal((await send({method: "POST", path: "/mcp", headers: {...headers, origin: "http://tauri.localhost", authorization: `Bearer ${token}`}, body})).status, 403);
  assert.equal((await send({method: "POST", path: "/mcp", headers, body})).status, 401);
  assert.equal((await send({method: "POST", path: "/mcp", headers: {...headers, authorization: `Bearer ${token}x`}, body})).status, 401);
  // The bridge's own token opens nothing here, and the MCP token opens nothing of the bridge.
  assert.equal((await send({method: "POST", path: "/mcp", headers: {...headers, authorization: `Bearer ${bridgeToken}`}, body})).status, 401);
  const bridgeCall = await send({method: "POST", path: "/bridge/rpc", headers: {"content-type": "application/json", "x-bridge-token": token}, body: JSON.stringify({method: "fs.read", params: {path: path.join(project, "prismatix.json")}})});
  assert.equal(bridgeCall.status, 401);
  // The stdio route has the same rules.
  assert.equal((await send({method: "POST", path: "/mcp/stdio", headers: {authorization: "Bearer nope"}, body: ""})).status, 401);
});

test("a tool call is carried to the page and its answer back: text, structured content and images", async () => {
  const {token} = await rpc<{token: string}>("mcp.status", {});
  const client = await httpClient(token);
  const read = await client.callTool({name: "read_story", arguments: {scene: "chapter1"}});
  assert.equal(read.isError, undefined);
  assert.deepEqual(read.structuredContent, {scene: "chapter1", revision: "r1", blocks: []});
  const last = seen.at(-1)!;
  assert.equal(last.tool, "read_story");
  assert.equal(last.client.name, "test-http-client");
  const frame = await client.callTool({name: "render_frame", arguments: {scene: "chapter1", line: 3}});
  const image = (frame.content as {type: string; data?: string; mimeType?: string}[]).find((item) => item.type === "image");
  assert.equal(image?.mimeType, "image/png");
  const refused = await client.callTool({name: "edit_story", arguments: {scene: "chapter1", revision: "r0", operations: [{op: "delete", from: 1}]}});
  assert.equal(refused.isError, true);
  assert.match(textOf(refused), /^conflict: /u);
  // Arguments that break the schema never reach the page.
  const before = seen.length;
  const bad = await client.callTool({name: "read_story", arguments: {scene: 42}}).catch((error: Error) => ({isError: true, content: [{type: "text", text: error.message}]}));
  assert.equal(bad.isError, true);
  assert.equal(seen.length, before);
  await client.close();
});

test("through the stdio launcher: the same tools, the client named in the Studio", async () => {
  const client = await stdioClient();
  const tools = await client.listTools();
  assert.equal(tools.tools.length, mcpTools.length);
  const context = await client.callTool({name: "get_studio_context", arguments: {}});
  assert.deepEqual(context.structuredContent, {project: {name: "Test Game"}});
  assert.equal(seen.at(-1)!.client.name, "test-stdio-client");
  const status = await rpc<{clients: {key: string; name: string; transport: string; connections: number}[]}>("mcp.status", {});
  const stdio = status.clients.find((item) => item.name === "test-stdio-client");
  assert.equal(stdio?.transport, "stdio");
  assert.equal(stdio?.connections, 1);
  await client.close();
});

test("a disconnected client is refused and its connection closed; others go on", async () => {
  const client = await stdioClient("to-disconnect");
  await client.callTool({name: "get_studio_context", arguments: {}});
  const {clients, token} = await rpc<{clients: {key: string; name: string}[]; token: string}>("mcp.status", {});
  const key = clients.find((item) => item.name === "to-disconnect")!.key;
  await rpc("mcp.disconnect", {key});
  const after = await client.callTool({name: "get_studio_context", arguments: {}}).catch((error: Error) => ({isError: true, content: [{type: "text", text: error.message}]}));
  assert.equal(after.isError, true);
  assert.match(textOf(after), /closed the connection|disconnected/u);
  await client.close().catch(() => undefined);
  // Connecting again is refused too.
  const again = await stdioClient("to-disconnect").then((next) => next.callTool({name: "get_studio_context", arguments: {}}))
    .catch((error: Error) => ({isError: true, content: [{type: "text", text: error.message}]}));
  assert.equal(again.isError, true);
  const other = await httpClient(token, "still-welcome");
  assert.equal((await other.callTool({name: "get_studio_context", arguments: {}})).isError, undefined);
  await other.close();
  await rpc("mcp.allow", {key});
});

test("a call the page never answers times out as a tool error, not a hang", async () => {
  const {token} = await rpc<{token: string}>("mcp.status", {});
  const client = await httpClient(token);
  const result = await client.callTool({name: "localization_status", arguments: {}});
  assert.equal(result.isError, true);
  assert.match(textOf(result), /^timeout: /u);
  await client.close();
});

test("client configuration: snippets for each client, written only to the file that client reads", async () => {
  const setups = await rpc<{id: string; path: string | null; snippet: string; httpSnippet: string | null; configured: boolean}[]>("mcp.setup", {});
  assert.deepEqual(setups.map((item) => item.id), ["claude-desktop", "claude-code", "cursor", "vscode"]);
  const desktop = setups.find((item) => item.id === "claude-desktop")!;
  assert.ok(desktop.path!.startsWith(home), "under the user's profile");
  assert.equal(desktop.httpSnippet, null);
  const entry = (JSON.parse(desktop.snippet) as {mcpServers: Record<string, {command: string; args: string[]}>}).mcpServers["prismatix-studio"]!;
  assert.equal(entry.args[0], launcher);
  assert.doesNotMatch(desktop.snippet, /Bearer/u, "the stdio entry holds no token");
  const code = setups.find((item) => item.id === "claude-code")!;
  assert.equal(code.path, path.join(project, ".mcp.json"));
  assert.match(code.snippet, /^claude mcp add --scope user prismatix-studio -- /u);
  const vscode = setups.find((item) => item.id === "vscode")!;
  assert.match(vscode.snippet, /"servers"/u);
  assert.match(vscode.httpSnippet!, /"type": "http"/u);

  // Cursor's file keeps what it had.
  const cursor = path.join(home, ".cursor", "mcp.json");
  await mkdir(path.dirname(cursor), {recursive: true});
  await writeFile(cursor, JSON.stringify({mcpServers: {other: {command: "x"}}, keep: true}));
  const written = await rpc<{path: string}>("mcp.writeClientConfig", {client: "cursor"});
  assert.equal(written.path, cursor);
  const merged = JSON.parse(await readFile(cursor, "utf8")) as {mcpServers: Record<string, unknown>; keep: boolean};
  assert.equal(merged.keep, true);
  assert.deepEqual(Object.keys(merged.mcpServers).sort(), ["other", "prismatix-studio"]);
  assert.equal((await rpc<{configured: boolean; id: string}[]>("mcp.setup", {})).find((item) => item.id === "cursor")!.configured, true);

  // A file with comments is left alone; an unknown client names no file.
  const vscodeFile = vscode.path!;
  await mkdir(path.dirname(vscodeFile), {recursive: true});
  await writeFile(vscodeFile, "{\n  // mine\n  \"servers\": {}\n}\n");
  await assert.rejects(rpc("mcp.writeClientConfig", {client: "vscode"}), (error: {code?: string}) => error.code === "not-json");
  assert.equal(await readFile(vscodeFile, "utf8"), "{\n  // mine\n  \"servers\": {}\n}\n");
  await assert.rejects(rpc("mcp.writeClientConfig", {client: "../../evil"}), (error: {code?: string}) => error.code === "bad-request");
});

test("a new token locks out the old one; the launcher picks up the new one by itself", async () => {
  const {token: old} = await rpc<{token: string}>("mcp.status", {});
  const {token} = await rpc<{token: string}>("mcp.rotateToken", {});
  assert.notEqual(token, old);
  await assert.rejects(httpClient(old));
  const client = await stdioClient("after-rotate");
  assert.equal((await client.callTool({name: "get_studio_context", arguments: {}})).isError, undefined);
  await client.close();
});

test("turned off: connections close, the endpoint file goes, and the launcher says why", async () => {
  const client = await stdioClient("while-off");
  const {token} = await rpc<{token: string}>("mcp.status", {});
  await rpc("mcp.disable", {pageId});
  assert.equal(existsSync(path.join(settings, "mcp-endpoint.json")), false);
  const reply = await send({method: "POST", path: "/mcp", headers: {"content-type": "application/json", authorization: `Bearer ${token}`}, body: "{}"});
  assert.equal(reply.status, 503);
  await client.close().catch(() => undefined);
  const late = await stdioClient("after-off").then(() => "connected").catch((error: Error) => error.message);
  assert.match(late, /not running, or its AI assistant is off/u);
});
