// Ready-made pieces that show Story variables (lib/variables): a meter, a
// text with variables in it, an inventory list and a status page. Each comes
// wired to a variable of the right type (the first the project has; the
// Inspector's 變數 section changes it) through the engine's own data
// (vars.<name>…, a label's `template`), and a meter or list keeps the
// variable it shows in its editor flags (model.ts EditorFlags).
//
// No React or app imports: node tests run it.

import type {Locale} from "../i18n/locale.ts";
import {newId, type JsonValue, type Props, type StudioNode} from "./model.ts";
import {variablePath} from "../variables/paths.ts";

export type VariablePieceId = "meter" | "varText" | "inventory" | "statusPanel";
export const variablePieceIds: VariablePieceId[] = ["meter", "varText", "inventory", "statusPanel"];

/** The project's variables by kind, the first of each wired into a new piece. */
export interface PieceVariables {
  numbers: string[];
  texts: string[];
  lists: string[];
  /** Numbers declared with a range (a meter shows where they sit in it). */
  ranged?: string[];
  /** A picture for the status page's portrait (a character's sprite). */
  portrait?: string;
}

const words: Record<Locale, {empty: string; back: string; status: string; date: string}> = {
  "zh-TW": {empty: "什麼都沒有", back: "返回", status: "狀態", date: "日期"},
  "zh-CN": {empty: "什么都没有", back: "返回", status: "状态", date: "日期"},
  ja: {empty: "何もありません", back: "戻る", status: "ステータス", date: "日付"},
  en: {empty: "Nothing here", back: "Back", status: "Status", date: "Date"},
};

const node = (type: StudioNode["type"], props: Props, children: StudioNode[] = [], editor?: StudioNode["editor"]): StudioNode =>
  ({id: newId(), type, props, children, ...(editor ? {editor} : {})});
const glass = {backgroundColor: "#0B0D14B3", cornerRadius: 16, borderWidth: 1, borderColor: "#FFFFFF1F"};

/**
 * What a meter shows: where the variable sits in its range (the engine's
 * vars.<name>.percent, 0 at the minimum and 1 at the maximum) on a bar that
 * spans 0 to 1. A meter needs its variable to have a range; the Studio gives
 * one (0 to 100) to a number that has none when a meter starts showing it.
 * (Not vars.<name> across .minimum and .maximum: the engine at acaab5c8 does
 * not update vars.<name> itself once the Story changes it.)
 */
export function meterProps(variable: string): Props {
  return {bind: {value: variablePath(variable, "percent")}, runtimeProperties: {minimum: 0, maximum: 1}};
}

/** A meter showing a number variable (a ProgressBar across its range). */
export function meterNode(variable: string | undefined, scale = 1, at: [number, number] = [48, 40]): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  return node("Control", {
    name: "Meter", runtimeType: "ProgressBar", position: [s(at[0]), s(at[1])], size: [s(360), s(18)], mouseFilter: "Ignore",
    style: {backgroundColor: "#00000080", focusColor: "#F5C24BFF", cornerRadius: s(9)},
    ...(variable ? meterProps(variable) : {}),
  }, [], variable ? {meter: variable} : undefined);
}

/** A text with variables in it: "日期：{日期}", the label's own template (the engine fills it in). */
export function variableTextNode(template: string, scale = 1, at: [number, number] = [48, 40], width = 520): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  return node("Text", {
    name: "VariableText", position: [s(at[0]), s(at[1])], size: [s(width), s(44)], fontSize: s(28), mouseFilter: "Ignore",
    textShadow: {color: "#000000A6", x: 0, y: 1, blur: 2}, style: {textColor: "#FFFFFFF2"}, template,
  });
}

/** A labelled meter: the variable's name, its value and the bar under them. */
function statRow(variable: string, scale: number, at: [number, number], width: number, number: number): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const label = variableTextNode(`${variable}　{${variable}}`, scale, [0, 0], width);
  label.props.name = `StatText${number}`;
  const meter = meterNode(variable, scale, [0, 48]);
  meter.props.name = `StatMeter${number}`;
  return node("Group", {name: `Stat${number}`, position: [s(at[0]), s(at[1])], size: [s(width), s(64)], mouseFilter: "Ignore"}, [label, meter]);
}

/** An inventory: one row per item of a list variable, its picture, name and description, and a line when it is empty. */
export function inventoryNode(list: string | undefined, locale: Locale, scale = 1, at: [number, number] = [480, 200]): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const w = words[locale];
  const rowHeight = 132;
  return node("Group", {name: "Inventory", position: [s(at[0]), s(at[1])], size: [s(960), s(680)], style: {...glass, cornerRadius: s(24)}}, [
    node("ItemsList", {
      name: "InventoryItems", position: [s(32), s(32)], size: [s(896), s(616)],
      items: {path: list ? variablePath(list, "items") : "", key: "key"}, itemExtent: [s(896), s(rowHeight)], gap: [0, s(12)],
    }, [
      node("Group", {name: "InventoryItem", size: [s(896), s(rowHeight)], style: {backgroundColor: "#FFFFFF0D", cornerRadius: s(14)}}, [
        node("Image", {name: "ItemPicture", position: [s(16), s(16)], size: [s(100), s(100)], scaleMode: "Fit", bind: {path: "item.picture"}, visibleWhen: "item.hasPicture"}),
        node("Text", {name: "ItemName", position: [s(136), s(18)], size: [s(740), s(40)], fontSize: s(28), style: {textColor: "#FFFFFFFF"}, bind: {text: "item.name"}}),
        node("Text", {name: "ItemDescription", position: [s(136), s(62)], size: [s(740), s(56)], fontSize: s(22), wrap: true, style: {textColor: "#FFFFFFB3"}, bind: {text: "item.description"}}),
      ]),
    ], list ? {list} : undefined),
    node("Text", {
      name: "InventoryEmpty", position: [s(32), s(300)], size: [s(896), s(48)], text: w.empty, fontSize: s(26), horizontalAlignment: "Center",
      style: {textColor: "#FFFFFF80"}, ...(list ? {visibleWhen: variablePath(list, "empty")} : {}),
    }),
  ]);
}

/** A status page: a portrait on the left, a heading, a meter per number variable and a line per text variable. */
export function statusPanelNode(variables: PieceVariables, locale: Locale, scale = 1): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const w = words[locale];
  const children: StudioNode[] = [
    node("ColorRect", {name: "Backdrop", fill: true, color: "#0B0D14E6"}),
    ...(variables.portrait ? [node("Image", {name: "Portrait", position: [s(120), s(80)], size: [s(560), s(1000)], path: variables.portrait, scaleMode: "Fit"})] : []),
    node("Text", {name: "Heading", position: [s(760), s(120)], size: [s(900), s(80)], text: w.status, fontSize: s(56), style: {textColor: "#FFFFFFFF"}}),
  ];
  let y = 260;
  variables.numbers.slice(0, 4).forEach((name, index) => {
    children.push(statRow(name, scale, [760, y], 720, index + 1));
    y += 104;
  });
  variables.texts.slice(0, 3).forEach((name, index) => {
    const line = variableTextNode(`${name}：{${name}}`, scale, [760, y], 900);
    line.props.name = `InfoText${index + 1}`;
    children.push(line);
    y += 64;
  });
  children.push(node("Button", {
    name: "Back", position: [s(1560), s(960)], size: [s(240), s(64)], text: w.back, fontSize: s(26), focusMode: "All",
    style: {backgroundColor: "#FFFFFF14", hoverBackgroundColor: "#FFFFFF29", cornerRadius: s(10), borderWidth: 1, borderColor: "#FFFFFF33", textColor: "#FFFFFFE6"},
    action: {id: "overlay.close", arguments: {}} as JsonValue,
  }));
  return node("Group", {name: "StatusPage", fill: true}, children);
}

/** A new piece wired to the first variable of the kind it shows. */
export function createVariablePiece(id: VariablePieceId, variables: PieceVariables, locale: Locale, scale = 1): StudioNode {
  switch (id) {
    case "meter": return meterNode(variables.numbers[0], scale);
    case "varText": {
      const name = variables.texts[0] ?? variables.numbers[0];
      return variableTextNode(name ? `${name}：{${name}}` : `${words[locale].date}：`, scale);
    }
    case "inventory": return inventoryNode(variables.lists[0], locale, scale);
    case "statusPanel": return statusPanelNode(variables, locale, scale);
  }
}

interface SpotRect {x: number; y: number; w: number; h: number}

/**
 * Where a new piece of `size` fits inside `frame` without covering a control
 * already there (C8): the first free place scanning rows from the top left,
 * then the top right. Layers that cover most of the frame (a backdrop, the
 * HUD's root, a full-screen list) do not count as taken.
 */
export function freeSpot(taken: readonly SpotRect[], size: {w: number; h: number}, frame: SpotRect, margin = 24): {x: number; y: number} | null {
  const blocking = taken.filter((rect) => rect.w * rect.h < frame.w * frame.h * 0.5 && rect.w > 0 && rect.h > 0);
  const overlaps = (x: number, y: number) => blocking.some((rect) =>
    x < rect.x + rect.w + margin / 2 && x + size.w + margin / 2 > rect.x && y < rect.y + rect.h + margin / 2 && y + size.h + margin / 2 > rect.y);
  const step = Math.max(8, Math.round(margin / 2));
  for (const fromRight of [false, true]) {
    for (let y = frame.y + margin; y + size.h <= frame.y + frame.h - margin; y += step) {
      for (let offset = 0; offset <= Math.min(frame.w * 0.4, frame.w - size.w - margin * 2); offset += step) {
        const x = fromRight ? frame.x + frame.w - margin - size.w - offset : frame.x + margin + offset;
        if (!overlaps(x, y)) return {x: Math.round(x), y: Math.round(y)};
      }
    }
  }
  return null;
}

/** A 返回 button at the bottom right: closes the screen. */
export function backButton(locale: Locale, scale = 1): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  return node("Button", {
    name: "Back", position: [s(1560), s(960)], size: [s(240), s(64)], text: words[locale].back, fontSize: s(26), focusMode: "All",
    style: {backgroundColor: "#FFFFFF14", hoverBackgroundColor: "#FFFFFF29", cornerRadius: s(10), borderWidth: 1, borderColor: "#FFFFFF33", textColor: "#FFFFFFE6"},
    action: {id: "overlay.close", arguments: {}} as JsonValue,
  });
}

/** A 圖鑑 (collection) grid: a card per item of a list variable, its picture over its name. */
export function collectionNode(list: string | undefined, locale: Locale, scale = 1): StudioNode {
  const s = (value: number) => Math.round(value * scale);
  const w = words[locale];
  return node("Group", {name: "Collection", position: [s(144), s(200)], size: [s(1632), s(720)]}, [
    node("ItemsGrid", {
      name: "CollectionItems", fill: true, items: {path: list ? variablePath(list, "items") : "", key: "key"},
      columns: 5, itemExtent: [s(304), s(340)], gap: [s(28), s(28)],
    }, [
      node("Group", {name: "CollectionCard", size: [s(304), s(340)], style: {backgroundColor: "#FFFFFF0D", cornerRadius: s(16), borderWidth: 1, borderColor: "#FFFFFF1F"}}, [
        node("Image", {name: "CardPicture", position: [s(24), s(24)], size: [s(256), s(220)], scaleMode: "Fit", bind: {path: "item.picture"}, visibleWhen: "item.hasPicture"}),
        node("Text", {name: "CardName", position: [s(16), s(260)], size: [s(272), s(56)], fontSize: s(26), horizontalAlignment: "Center", style: {textColor: "#FFFFFFFF"}, bind: {text: "item.name"}}),
      ]),
    ], list ? {list} : undefined),
    node("Text", {
      name: "CollectionEmpty", position: [0, s(320)], size: [s(1632), s(48)], text: w.empty, fontSize: s(26), horizontalAlignment: "Center",
      style: {textColor: "#FFFFFF80"}, ...(list ? {visibleWhen: variablePath(list, "empty")} : {}),
    }),
  ]);
}
