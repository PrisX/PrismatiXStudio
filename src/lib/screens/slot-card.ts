// What the stock Save and Load screens' slot card shows of a save (engine
// bd2abc4d, GalgameUIScreens.cpp SlotCard): the sketch draws it the same way
// (workspaces/screens/render.tsx).

import type {JsonValue} from "./model.ts";

/** Whether text is written in Han, kana or Hangul (its first letter), as the Player's slot card decides. */
export function eastAsian(text: string): boolean {
  for (const character of text) {
    if (/[A-Za-z]/u.test(character)) return false;
    if (/[\u1100-\uFFEF]/u.test(character)) return true;
  }
  return false;
}

/** The line a save card shows: `speaker「line」` in Chinese and Japanese, `speaker: line` otherwise; else the comment. */
export function slotLine(item: Record<string, JsonValue>): string {
  const line = typeof item.line === "string" ? item.line : "";
  const speaker = typeof item.speaker === "string" ? item.speaker : "";
  if (line && speaker) return eastAsian(speaker) && eastAsian(line) ? `${speaker}「${line}」` : `${speaker}${eastAsian(speaker) ? "：" : ": "}${line}`;
  return line || (typeof item.comment === "string" ? item.comment : "");
}
