// The Story fixtures under tests/story/fixtures, shared by the parser tests.
//
//   engine/       the engine's own samples, templates, test fixtures and golden files
//   reference/    every ```pxstory block of the engine's docs
//   edge/         hand-written edge cases (line endings, BOM, continuations, unicode, ...)
//   known-gaps/   inputs the Studio does not yet write back byte for byte
//   drift/        inputs where the Studio reads another command sequence than the SDK
//   sdk-test-snippets.json   the sources the SDK's own tests parse, by test file
//
// Fixtures are read as UTF-8 text with the bytes untouched (tests/story/fixtures/.gitattributes).

import {readdirSync, readFileSync} from "node:fs";
import path from "node:path";

export interface Fixture {
  /** `folder/file` or `test-file#index`, for messages. */
  name: string;
  source: string;
}

const root = path.join(import.meta.dirname, "fixtures");

export function folder(name: string): Fixture[] {
  return readdirSync(path.join(root, name))
    .filter((file) => file.endsWith(".pxstory"))
    .sort()
    .map((file) => ({name: `${name}/${file}`, source: readFileSync(path.join(root, name, file), "utf8")}));
}

export function snippets(): Fixture[] {
  const byFile = JSON.parse(readFileSync(path.join(root, "sdk-test-snippets.json"), "utf8")) as Record<string, string[]>;
  return Object.entries(byFile).flatMap(([file, sources]) => sources.map((source, index) => ({name: `${file}#${index}`, source})));
}

/** Everything that must read and write cleanly. */
export function corpus(): Fixture[] {
  return [...folder("engine"), ...folder("reference"), ...folder("edge"), ...snippets()];
}

export const withCrlf = (source: string): string => (source.includes("\r") ? source : source.replace(/\n/gu, "\r\n"));
export const withBom = (source: string): string => (source.startsWith("﻿") ? source : `﻿${source}`);
export const withoutFinalNewline = (source: string): string => source.replace(/\r?\n$/u, "");

/** The same file with other line endings, a BOM, or its final line break removed. */
export function variants(fixture: Fixture): Fixture[] {
  const list: Fixture[] = [];
  const add = (label: string, source: string): void => {
    if (source !== fixture.source) list.push({name: `${fixture.name} (${label})`, source});
  };
  add("crlf", withCrlf(fixture.source));
  add("bom", withBom(fixture.source));
  add("no final newline", withoutFinalNewline(fixture.source));
  add("crlf, bom, no final newline", withoutFinalNewline(withBom(withCrlf(fixture.source))));
  return list;
}
