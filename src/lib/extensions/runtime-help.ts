// Help for an extension's script: completions of the runtime API (`ctx.`
// members with their signatures and documentation, the engine's events
// after `ctx.events.on("`) and the snippets the script toolbar inserts.
// The API comes from the engine's runtime-sdk (sync:sdk writes
// src/lib/story/sdk/runtime-api.js), so a new engine API needs no Studio
// code to be offered here.

import type {Completion, CompletionContext, CompletionResult, CompletionSource} from "@codemirror/autocomplete";
import {runtimeApi, type RuntimeApiMember} from "../story/sdk/runtime-api.js";

/** A member's own name (`notify` of `ctx.ui.notify`). */
const nameOf = (member: {path: string}) => member.path.slice(member.path.lastIndexOf(".") + 1);

/** The members one level under `prefix` (`ctx` or `ctx.ui`). */
export function apiMembers(prefix: string): RuntimeApiMember[] {
  return runtimeApi.members.filter((member) => member.path.startsWith(`${prefix}.`) && !member.path.slice(prefix.length + 1).includes("."));
}

/** One API member, by its path (`ctx.state.defineGlobal`). */
export function apiMember(path: string): RuntimeApiMember | undefined {
  return runtimeApi.members.find((member) => member.path === path);
}

function info(signature: string, doc: string): () => Node {
  return () => {
    const box = document.createElement("div");
    box.style.maxWidth = "28rem";
    box.style.whiteSpace = "normal";
    if (signature) {
      const code = document.createElement("code");
      code.textContent = signature;
      code.style.display = "block";
      code.style.marginBottom = doc ? "0.35rem" : "0";
      box.append(code);
    }
    if (doc) box.append(document.createTextNode(doc));
    return box;
  };
}

/** Completions of `ctx.`, `ctx.<group>.` and the event names of `ctx.events.on("`. */
export const runtimeCompletions: CompletionSource = (context: CompletionContext): CompletionResult | null => {
  const event = context.matchBefore(/ctx\.events\.(?:on|once|off)\(\s*["'][\w.]*$/u);
  if (event) {
    const quote = Math.max(event.text.lastIndexOf("\""), event.text.lastIndexOf("'"));
    return {
      from: event.from + quote + 1,
      options: runtimeApi.events.map((item): Completion => ({label: item.name, type: "enum", detail: item.payload === "null" ? "" : item.payload,
        info: item.doc ? info("", item.doc) : undefined})),
      validFor: /^[\w.]*$/u,
    };
  }
  const member = context.matchBefore(/\bctx\.(?:\w+\.)?\w*$/u);
  if (!member) return null;
  const parts = member.text.split(".");
  const prefix = parts.slice(0, -1).join(".");
  const options = apiMembers(prefix).map((item): Completion => ({
    label: nameOf(item),
    type: item.kind === "method" ? "method" : item.kind === "group" ? "namespace" : "property",
    detail: item.kind === "method" ? item.signature.slice(nameOf(item).length).replace(/^<[^(]*>/u, "") : item.signature.replace(/^\w+:\s*/u, ""),
    info: item.doc || item.signature ? info(item.kind === "group" ? "" : item.signature, item.doc) : undefined,
  }));
  if (options.length === 0) return null;
  return {from: member.to - (parts.at(-1)?.length ?? 0), options, validFor: /^\w*$/u};
};

/** A snippet the script toolbar inserts, with the API member it shows and the capability it needs. */
export interface ScriptSnippet {
  id: "state" | "global" | "notify" | "overlay" | "restored";
  /** The API member it is about (its documentation is the snippet's help). */
  api: string;
  /** The manifest capability the call needs. */
  capability?: "persistence" | "ui";
  code: string;
}

export const scriptSnippets: readonly ScriptSnippet[] = [
  {id: "state", api: "ctx.state.define", capability: "persistence", code: [
    "// Saved with the game, loaded and rolled back with it.",
    "const progress = ctx.state.define<{count: number}>(\"progress\", {initial: {count: 0}});",
  ].join("\n")},
  {id: "global", api: "ctx.state.defineGlobal", capability: "persistence", code: [
    "// The player's own, like gallery unlocks: shared by every save and new game, never rolled back.",
    "const unlocked = ctx.state.defineGlobal<string[]>(\"unlocked\", {initial: []});",
  ].join("\n")},
  {id: "notify", api: "ctx.ui.notify", capability: "ui", code: "ctx.ui.notify(\"New entry\", {seconds: 3});"},
  {id: "overlay", api: "ctx.ui.defineOverlay", capability: "ui", code: [
    "// While shown with ctx.ui.showModal, this screen takes the HUD's place and the Story goes on beneath it.",
    "ctx.ui.defineOverlay(\"phone\");",
  ].join("\n")},
  {id: "restored", api: "ctx.events.on", code: [
    "// A save was loaded, the player rolled back or a new game started: publish the screen's data again.",
    "ctx.events.on(\"state.restored\", ({reason}) => {",
    "  ctx.log.info(\"restored\", reason);",
    "});",
  ].join("\n")},
];

/** The documentation a snippet shows: its API member's, or the event's for `state.restored`. */
export function snippetDoc(snippet: ScriptSnippet): {signature: string; doc: string} {
  if (snippet.id === "restored") {
    const event = runtimeApi.events.find((item) => item.name === "state.restored");
    return {signature: event ? `"state.restored": ${event.payload}` : "", doc: event?.doc ?? ""};
  }
  const member = apiMember(snippet.api);
  return {signature: member?.signature ?? "", doc: member?.doc ?? ""};
}

/** Snippets whose API the engine the Studio runs has (an older engine lacks defineGlobal, notify, defineOverlay). */
export function availableSnippets(): ScriptSnippet[] {
  return scriptSnippets.filter((snippet) => snippet.id === "restored"
    ? runtimeApi.events.some((item) => item.name === "state.restored")
    : apiMember(snippet.api) !== undefined);
}
