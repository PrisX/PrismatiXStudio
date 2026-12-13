// Connects an MCP client that only starts programs (Claude Desktop, and any
// client configured with a command) to the running PrismatiX Studio: stdin
// and stdout are carried to the Studio's bridge over one loopback HTTP
// request (POST /mcp/stdio, bridge/mcp-server.ts). The address and this
// session's token come from <settings>/mcp-endpoint.json, which the Studio
// writes while the AI assistant is on, so a client's configuration holds no
// token. Without a Studio to reach, every request is answered with an error
// that says so. No dependencies, and only type annotations Node strips itself.
//
// Run by a client: node <studio>/bridge/mcp-launcher.ts

import {readFileSync} from "node:fs";
import {request, type ClientRequest} from "node:http";
import {homedir} from "node:os";
import path from "node:path";

const settings = process.env.PRISMATIX_STUDIO_SETTINGS_DIR || path.join(homedir(), ".prismatix-studio");
const endpointFile = path.join(settings, "mcp-endpoint.json");

/** Requests sent and not yet answered, so a lost connection can answer them. */
type Id = string | number;
const waiting = new Set<Id>();
let connection: ClientRequest | null = null;
let closed = false;
let reason = "";

function answerWithError(id: Id, message: string) {
  process.stdout.write(`${JSON.stringify({jsonrpc: "2.0", id, error: {code: -32000, message}})}\n`);
}

function readEndpoint(): {url: URL; token: string} | null {
  try {
    const value = JSON.parse(readFileSync(endpointFile, "utf8"));
    const url = new URL(value.stdio);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || typeof value.token !== "string") return null;
    return {url, token: value.token};
  } catch {
    return null;
  }
}

function idsOf(line: string): Id[] {
  try {
    const message = JSON.parse(line);
    const list = Array.isArray(message) ? message : [message];
    return list.filter((item: {method?: unknown; id?: Id | null} | null) => item && item.method && item.id !== undefined && item.id !== null).map((item: {id: Id}) => item.id);
  } catch {
    return [];
  }
}

function lost(why: string) {
  if (closed) return;
  closed = true;
  reason = why;
  for (const id of waiting) answerWithError(id, why);
  waiting.clear();
}

const notRunning = "PrismatiX Studio is not running, or its AI assistant is off for the open project. Open the project and turn the AI assistant on (Project > AI assistant).";

function connect() {
  const endpoint = readEndpoint();
  if (!endpoint) {
    lost(notRunning);
    return;
  }
  const outgoing = request(endpoint.url, {
    method: "POST",
    headers: {"Content-Type": "application/x-ndjson", Authorization: `Bearer ${endpoint.token}`, "User-Agent": "prismatix-mcp-launcher"},
  });
  outgoing.on("response", (incoming) => {
    if (incoming.statusCode !== 200) {
      let body = "";
      incoming.setEncoding("utf8");
      incoming.on("data", (chunk: string) => (body += chunk));
      incoming.on("end", () => {
        let message = notRunning;
        try {
          message = JSON.parse(body).error.message || message;
        } catch {
          // The plain explanation stands.
        }
        lost(message);
      });
      return;
    }
    let pending = "";
    incoming.setEncoding("utf8");
    incoming.on("data", (chunk: string) => {
      process.stdout.write(chunk);
      pending += chunk;
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        try {
          const message = JSON.parse(pending.slice(0, newline));
          for (const item of Array.isArray(message) ? message : [message]) if (item && item.id !== undefined && !item.method) waiting.delete(item.id);
        } catch {
          // Only whole JSON lines come back.
        }
        pending = pending.slice(newline + 1);
        newline = pending.indexOf("\n");
      }
    });
    const ended = () => lost("PrismatiX Studio closed the connection (the AI assistant was turned off, the author disconnected this assistant, or the Studio closed).");
    incoming.on("end", ended);
    incoming.on("close", ended);
    incoming.on("error", ended);
  });
  outgoing.on("error", () => lost(closed ? reason : notRunning));
  connection = outgoing;
}

connect();

let buffered = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buffered += chunk;
  let newline = buffered.indexOf("\n");
  while (newline >= 0) {
    const line = buffered.slice(0, newline + 1);
    buffered = buffered.slice(newline + 1);
    newline = buffered.indexOf("\n");
    if (line.trim() === "") continue;
    const ids = idsOf(line);
    if (closed) {
      for (const id of ids) answerWithError(id, reason);
      continue;
    }
    for (const id of ids) waiting.add(id);
    connection?.write(line);
  }
});
process.stdin.on("end", () => {
  if (connection && !closed) connection.end();
  setTimeout(() => process.exit(0), 200).unref();
});
