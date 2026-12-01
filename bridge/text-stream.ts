import type {Readable} from "node:stream";
import {StringDecoder} from "node:string_decoder";

/**
 * Reads a child's output as UTF-8 text. Bytes that are not UTF-8 (a program
 * writing its console code page, a binary dump) become U+FFFD and reading
 * goes on; a character split between two chunks arrives whole. A failing pipe
 * ends the reading quietly instead of becoming an uncaught error: the child's
 * exit still reports what happened.
 */
export function readText(stream: Readable | null | undefined, onText: (text: string) => void) {
  if (!stream) return;
  const decoder = new StringDecoder("utf8");
  stream.on("data", (chunk: Buffer | string) => {
    const text = typeof chunk === "string" ? chunk : decoder.write(chunk);
    if (text) onText(text);
  });
  stream.on("end", () => {
    const rest = decoder.end();
    if (rest) onText(rest);
  });
  stream.on("error", () => undefined);
}
