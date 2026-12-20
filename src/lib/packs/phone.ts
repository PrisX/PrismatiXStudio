// Phone messages (prisx/phone): Content/Phone/phone.json as the Studio edits
// it, and a phone conversation read from the Story the way the pack reads
// it (PrisX/prismatix-extensions phone/main.ts): after [phone.open thread=…], a
// line by one of the thread's contacts is a received message, a line by
// the player (me.speakers) a sent one, any other line is shown beside the
// phone, a choice is offered as replies, until [phone.close].

import type {Localized} from "./declarations.ts";
import type {StoryBlock} from "../story/model.ts";

export interface Contact {
  id: string;
  name: Localized;
  speakers?: string[];
  status?: Localized;
}

export interface Group {
  id: string;
  name: Localized;
  members: string[];
}

export interface PhoneDocument {
  format: "PrismatiXPhone";
  me: {speakers: string[]};
  contacts: Contact[];
  groups?: Group[];
  [key: string]: unknown;
}

export const phoneFile = "Content/Phone/phone.json";

const meWords: Record<string, string> = {"zh-TW": "我", "zh-CN": "我", ja: "僕", en: "Me"};

export function emptyPhone(locales: readonly string[]): PhoneDocument {
  return {format: "PrismatiXPhone", me: {speakers: [...new Set(locales.map((locale) => meWords[locale] ?? meWords[locale.split("-")[0] ?? ""] ?? "Me"))]}, contacts: [], groups: []};
}

export function readPhone(text: string | undefined): PhoneDocument | null {
  if (text === undefined) return null;
  try {
    const value = JSON.parse(text) as Partial<PhoneDocument>;
    if (value?.format !== "PrismatiXPhone" || !Array.isArray(value.contacts) || !Array.isArray(value.me?.speakers)) return null;
    return {...value, groups: Array.isArray(value.groups) ? value.groups : []} as PhoneDocument;
  } catch {
    return null;
  }
}

/** The speaker names whose lines are a contact's messages: its own list, else its name in every language. */
export function speakersOf(contact: Contact): string[] {
  if (contact.speakers !== undefined) return contact.speakers;
  return typeof contact.name === "string" ? [contact.name] : [...new Set(Object.values(contact.name))];
}

/** The contacts of a thread: the contact, or the group's members. */
export function membersOf(document: PhoneDocument, thread: string): Contact[] {
  const contact = document.contacts.find((item) => item.id === thread);
  if (contact) return [contact];
  const group = document.groups?.find((item) => item.id === thread);
  return group ? group.members.flatMap((id) => document.contacts.filter((item) => item.id === id)) : [];
}

// A conversation in the Story -----------------------------------------------------------

export type ChatItem =
  | {kind: "in"; index: number; contact: string; speaker: string; text: string; time: string}
  | {kind: "out"; index: number; speaker: string; text: string; time: string}
  | {kind: "aside"; index: number; speaker: string | null; text: string}
  | {kind: "time"; index: number; time: string}
  | {kind: "replies"; index: number; head: number; options: {index: number; text: string}[]; variable: string | null; time: string}
  | {kind: "other"; index: number; line: string};

export interface Conversation {
  /** The [phone.open] row. */
  open: number;
  thread: string;
  /** The first row after the conversation: its [phone.close] (or the next [phone.open]), or where the scene's lines stop. */
  end: number;
  /** Whether a [phone.close] ends it. */
  closed: boolean;
  /**
   * Where a new message (and, while the phone is never put away, its
   * [phone.close]) goes: before the [phone.close]; else after the messages
   * that directly follow [phone.open], before the first line that is no
   * message (a [show], a label, the scene's end).
   */
  insertAt: number;
  items: ChatItem[];
}

function argOf(block: StoryBlock, name: string): string | undefined {
  if (block.kind !== "command") return undefined;
  const value = block.args.find((arg) => arg.name === name)?.raw;
  return value?.replace(/^"(.*)"$/u, "$1");
}

const isCommand = (block: StoryBlock | undefined, name: string) => block?.kind === "command" && block.name === name;

/**
 * The conversation a [phone.open] row starts: its lines up to [phone.close],
 * the next [phone.open], a label or the end, read as messages.
 */
export function conversationAt(blocks: readonly StoryBlock[], open: number, document: PhoneDocument | null): Conversation | null {
  const head = blocks[open];
  if (!isCommand(head, "phone.open")) return null;
  const thread = argOf(head!, "thread") ?? "";
  const members = document ? membersOf(document, thread) : [];
  const contactOf = (speaker: string) => members.find((contact) => speakersOf(contact).includes(speaker));
  const me = new Set(document?.me.speakers ?? []);
  let time = argOf(head!, "time") ?? "";
  let pendingVar: string | null = null;
  const items: ChatItem[] = [];
  let index = open + 1;
  let closed = false;
  for (; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    if (isCommand(block, "phone.close")) {
      closed = true;
      break;
    }
    if (isCommand(block, "phone.open") || block.kind === "label") break;
    if (block.kind === "blank" || block.kind === "comment") continue;
    if (isCommand(block, "phone.time")) {
      time = argOf(block, "time") ?? time;
      items.push({kind: "time", index, time});
      continue;
    }
    if (isCommand(block, "phone.reply")) {
      pendingVar = argOf(block, "var") ?? null;
      continue;
    }
    if (block.kind === "choiceHead") {
      const options: {index: number; text: string}[] = [];
      let at = index + 1;
      for (; at < blocks.length && blocks[at]!.kind !== "choiceEnd"; at += 1) {
        const row = blocks[at]!;
        if (row.kind === "option" && row.option) options.push({index: at, text: row.option.text});
      }
      items.push({kind: "replies", index: at < blocks.length ? at : index, head: index, options, variable: pendingVar, time});
      pendingVar = null;
      index = at;
      continue;
    }
    const lines: {speaker: string | null; text: string}[] = block.kind === "dialogue" ? [{speaker: block.speaker, text: block.text}]
      : block.kind === "speaker" ? block.texts.map((text) => ({speaker: block.speaker, text}))
      : block.kind === "narration" ? [{speaker: null, text: block.text}] : [];
    if (lines.length === 0) {
      items.push({kind: "other", index, line: block.lines[0]?.trim() ?? ""});
      continue;
    }
    for (const line of lines) {
      const contact = line.speaker ? contactOf(line.speaker) : undefined;
      if (contact) items.push({kind: "in", index, contact: contact.id, speaker: line.speaker!, text: line.text, time});
      else if (line.speaker && me.has(line.speaker)) items.push({kind: "out", index, speaker: line.speaker, text: line.text, time});
      else items.push({kind: "aside", index, speaker: line.speaker, text: line.text});
    }
  }
  let insertAt = open + 1;
  if (closed) insertAt = index;
  else {
    for (const item of items) {
      if (item.kind === "other") break;
      insertAt = item.index + 1;
    }
  }
  return {open, thread, end: index, closed, insertAt, items};
}

/** The Story lines of one message (a speaker's line, or narration without one). */
export function messageLine(speaker: string | null, text: string): string {
  const clean = text.replace(/\r?\n/gu, " ").trim();
  return speaker ? `@${speaker} ${clean}` : clean;
}

/** A reply choice: [phone.reply var=…] (when a variable is named), then the choice with one option per reply. */
export function replyLines(variable: string | null, replies: readonly string[]): string[] {
  return [...(variable ? [`[phone.reply var=${variable}]`] : []), "[choice]", ...replies.map((reply) => `- ${reply.replace(/^-+\s*/u, "")}`), "[endchoice]"];
}
