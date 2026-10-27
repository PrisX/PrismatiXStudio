// Raw file bytes over the bridge's HTTP server, never as base64 in JSON.
//
//   PUT /bridge/fs/write[?mode=unique]
//     x-bridge-path: <encodeURIComponent(absolute path)>
//     content-type: application/octet-stream
//     body: the bytes
//   -> {result: {path, size, mtime}} | {error: {code, message}}
//
// The body streams into a temporary file beside the target, which is renamed
// over it once complete (the same atomic write as fs.write, bridge/atomic.ts), so memory stays
// flat however large the file. `mode=unique` never overwrites: a taken name
// becomes name-2. Reading is GET /bridge/file (server.ts), also streamed.

import {createWriteStream} from "node:fs";
import {mkdir, rm, stat} from "node:fs/promises";
import type {IncomingMessage, ServerResponse} from "node:http";
import path from "node:path";
import {Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
import {renameWithRetry, temporaryPathFor} from "./atomic.ts";
import {toPosix, uniqueDestination} from "./methods.ts";

/** Largest file one PUT may write (PRISMATIX_BRIDGE_MAX_UPLOAD_BYTES overrides). */
export const maxUploadBytes = Number(process.env.PRISMATIX_BRIDGE_MAX_UPLOAD_BYTES) || 4 * 1024 ** 3;

function fail(status: number, code: string, message: string) {
  return Object.assign(new Error(message), {code, status});
}

function reply(response: ServerResponse, status: number, body: unknown) {
  if (response.headersSent) return;
  response.writeHead(status, {"Content-Type": "application/json"});
  response.end(JSON.stringify(body));
}

function targetOf(request: IncomingMessage): string {
  const header = request.headers["x-bridge-path"];
  let target = "";
  try {
    target = typeof header === "string" ? decodeURIComponent(header) : "";
  } catch {
    // Malformed escapes are a bad path like any other.
  }
  if (!target || !path.isAbsolute(target)) throw fail(400, "bad-path", "x-bridge-path must be an absolute path");
  return path.normalize(target);
}

export async function receiveFile(url: URL, request: IncomingMessage, response: ServerResponse) {
  let temporary: string | null = null;
  try {
    const target = targetOf(request);
    if (request.headers["content-type"] !== "application/octet-stream") throw fail(415, "bad-type", "The body must be application/octet-stream");
    const declared = Number(request.headers["content-length"] ?? Number.NaN);
    if (declared > maxUploadBytes) throw fail(413, "too-large", `${target} is larger than ${maxUploadBytes} bytes`);

    await mkdir(path.dirname(target), {recursive: true});
    temporary = temporaryPathFor(target);
    let received = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        if (received > maxUploadBytes) done(fail(413, "too-large", `${target} is larger than ${maxUploadBytes} bytes`));
        else done(null, chunk);
      },
    });
    await pipeline(request, limit, createWriteStream(temporary, {flags: "wx"}));
    if (Number.isFinite(declared) && received !== declared) throw fail(400, "incomplete", `Received ${received} of ${declared} bytes`);

    const destination = url.searchParams.get("mode") === "unique" ? await uniqueDestination(target) : target;
    await renameWithRetry(temporary, destination);
    temporary = null;
    const info = await stat(destination);
    reply(response, 200, {result: {path: toPosix(destination), size: info.size, mtime: info.mtimeMs}});
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & {status?: number};
    // Stop reading a body we will not use; the client sees the answer below.
    if (!request.complete) response.setHeader("Connection", "close");
    reply(response, failure.status ?? 200, {error: {code: failure.code ?? "failed", message: failure.message}});
    if (!request.complete) request.resume();
  } finally {
    if (temporary) await rm(temporary, {force: true}).catch(() => undefined);
  }
}
