// 養成／數值範本: a stat-raising game built only from Story variables and
// screens, the way the Studio builds it without code (the proof game of the
// no-code work): a date on the dialogue screen that the story moves on, two
// stats shown as meters that choices raise and lower with a notice when they
// change, a bag of three catalogued items with an inventory screen, a choice
// only open with an item, and a status page; the inventory and the status
// page open from the quick menu.
//
// It is written after the starter content like the other templates: the
// Story in the game's language, the variables' ranges, notices and item
// catalogue in prismatix.json, the inventory and status screens as Studio
// layouts with their generated TSX, and, when the project's HUD is a Studio
// layout (a library look), the date, the meters and the notice on the HUD and
// two buttons in its quick menu. The pictures are the starter's CC0 art.
//
// No React or app imports: node tests run it.

import type {Locale} from "../i18n/locale.ts";
import type {StarterIo} from "./starter-content.ts";
import {generateTsx} from "../screens/generate.ts";
import {noticePanel} from "../screens/library.ts";
import {addRowButton, findMenuRow, layoutRow, removeRowButton, rowButton} from "../screens/menu-row.ts";
import {emptyDocument, newId, walk, type StudioDocument, type StudioNode} from "../screens/model.ts";
import {backButton, inventoryNode, meterNode, statusPanelNode, variableTextNode} from "../screens/variable-pieces.ts";
import {defaultNotice, readCatalogue, readVariableMeta, type CatalogueItem} from "../variables/meta.ts";
import {declaredVariables, storyDataManifest, storyDataManifestText, storyDataScript, storyDataScriptPath} from "../variables/runtime.ts";

type Column = "zh" | "zhCN" | "ja" | "en";

interface Words {
  locale: Locale;
  study: string;
  stamina: string;
  date: string;
  bag: string;
  items: [string, string, string];
  descriptions: [string, string, string];
  status: string;
  inventory: string;
  story: string[];
}

const words: Record<Column, Words> = {
  zh: {
    locale: "zh-TW", study: "學力", stamina: "體力", date: "日期", bag: "背包",
    items: ["筆記本", "可樂餅", "幸運符"],
    descriptions: ["圖書館裡整理的重點筆記。", "商店街剛炸好的可樂餅，還熱呼呼的。", "小春送的幸運符，考試時帶著它。"],
    status: "狀態", inventory: "道具",
    story: [
      "*start", "[bg street duration=1s]", "[show shirone normal left]",
      "@shirone 期中考只剩三天了。今天放學要做什麼？",
      "[choice]", "- 去圖書館讀書", "  [set 學力=min(學力+2,10)]", "  [set 體力=max(體力-1,0)]", "  [list.add 背包 \"筆記本\"]",
      "- 去商店街逛逛", "  [set 體力=min(體力+2,10)]", "  [list.add 背包 \"可樂餅\"]", "[endchoice]",
      "[set 日期=\"4月8日（二）\"]", "[show koharu normal right]", "@koharu 白音同學！這個幸運符送你。",
      "[list.add 背包 \"幸運符\"]", "[notice.show text=\"得到了幸運符\"]", "@koharu 明天就考試了，要一起複習嗎？",
      "[choice]", "- 拿出筆記本一起複習 -> review if has(背包, \"筆記本\") else disabled \"需要筆記本\"", "- 先休息一下 -> rest", "[endchoice]",
      "*review", "[set 學力=min(學力+3,10)]", "[jump exam]", "*rest", "[set 體力=min(體力+1,10)]", "*exam",
      "[set 日期=\"4月9日（三）\"]", "[if 學力 >= 6]", "考試成績出來了，白音拿到了很棒的分數。", "[else]", "成績有點不理想，白音決定繼續加油。", "[endif]", "[end]",
    ],
  },
  zhCN: {
    locale: "zh-CN", study: "学力", stamina: "体力", date: "日期", bag: "背包",
    items: ["笔记本", "可乐饼", "幸运符"],
    descriptions: ["图书馆里整理的重点笔记。", "商店街刚炸好的可乐饼，还热乎乎的。", "小春送的幸运符，考试时带着它。"],
    status: "状态", inventory: "道具",
    story: [
      "*start", "[bg street duration=1s]", "[show shirone normal left]",
      "@shirone 期中考只剩三天了。今天放学要做什么？",
      "[choice]", "- 去图书馆读书", "  [set 学力=min(学力+2,10)]", "  [set 体力=max(体力-1,0)]", "  [list.add 背包 \"笔记本\"]",
      "- 去商店街逛逛", "  [set 体力=min(体力+2,10)]", "  [list.add 背包 \"可乐饼\"]", "[endchoice]",
      "[set 日期=\"4月8日（二）\"]", "[show koharu normal right]", "@koharu 白音同学！这个幸运符送你。",
      "[list.add 背包 \"幸运符\"]", "[notice.show text=\"得到了幸运符\"]", "@koharu 明天就考试了，要一起复习吗？",
      "[choice]", "- 拿出笔记本一起复习 -> review if has(背包, \"笔记本\") else disabled \"需要笔记本\"", "- 先休息一下 -> rest", "[endchoice]",
      "*review", "[set 学力=min(学力+3,10)]", "[jump exam]", "*rest", "[set 体力=min(体力+1,10)]", "*exam",
      "[set 日期=\"4月9日（三）\"]", "[if 学力 >= 6]", "考试成绩出来了，白音拿到了很棒的分数。", "[else]", "成绩有点不理想，白音决定继续加油。", "[endif]", "[end]",
    ],
  },
  ja: {
    locale: "ja", study: "学力", stamina: "体力", date: "日付", bag: "持ち物",
    items: ["ノート", "コロッケ", "お守り"],
    descriptions: ["図書館でまとめた要点ノート。", "商店街の揚げたてコロッケ。まだ温かい。", "小春がくれたお守り。試験に持っていこう。"],
    status: "ステータス", inventory: "持ち物",
    story: [
      "*start", "[bg street duration=1s]", "[show shirone normal left]",
      "@shirone 中間試験まであと三日。今日の放課後はどうしよう？",
      "[choice]", "- 図書館で勉強する", "  [set 学力=min(学力+2,10)]", "  [set 体力=max(体力-1,0)]", "  [list.add 持ち物 \"ノート\"]",
      "- 商店街をぶらつく", "  [set 体力=min(体力+2,10)]", "  [list.add 持ち物 \"コロッケ\"]", "[endchoice]",
      "[set 日付=\"4月8日（火）\"]", "[show koharu normal right]", "@koharu 白音さん！このお守り、あげます。",
      "[list.add 持ち物 \"お守り\"]", "[notice.show text=\"お守りをもらった\"]", "@koharu 明日は試験ですね。一緒に復習しませんか？",
      "[choice]", "- ノートを出して一緒に復習する -> review if has(持ち物, \"ノート\") else disabled \"ノートが必要\"", "- 少し休む -> rest", "[endchoice]",
      "*review", "[set 学力=min(学力+3,10)]", "[jump exam]", "*rest", "[set 体力=min(体力+1,10)]", "*exam",
      "[set 日付=\"4月9日（水）\"]", "[if 学力 >= 6]", "試験の結果が出た。白音はとてもいい点を取った。", "[else]", "結果はいまひとつ。白音はもっと頑張ることにした。", "[endif]", "[end]",
    ],
  },
  en: {
    locale: "en", study: "study", stamina: "stamina", date: "date", bag: "bag",
    items: ["Notebook", "Croquette", "Charm"],
    descriptions: ["Notes you made at the library.", "A croquette from the shopping street, still warm.", "A good-luck charm from Koharu. Take it to the exam."],
    status: "Status", inventory: "Items",
    story: [
      "*start", "[bg street duration=1s]", "[show shirone normal left]",
      "@shirone Three days until the midterms. What should we do after school?",
      "[choice]", "- Study at the library", "  [set study=min(study+2,10)]", "  [set stamina=max(stamina-1,0)]", "  [list.add bag \"Notebook\"]",
      "- Walk the shopping street", "  [set stamina=min(stamina+2,10)]", "  [list.add bag \"Croquette\"]", "[endchoice]",
      "[set date=\"Tue, April 8\"]", "[show koharu normal right]", "@koharu Shirone! This charm is for you.",
      "[list.add bag \"Charm\"]", "[notice.show text=\"You got a charm\"]", "@koharu The exam is tomorrow. Shall we review together?",
      "[choice]", "- Review with your notebook -> review if has(bag, \"Notebook\") else disabled \"Needs the notebook\"", "- Take a break -> rest", "[endchoice]",
      "*review", "[set study=min(study+3,10)]", "[jump exam]", "*rest", "[set stamina=min(stamina+1,10)]", "*exam",
      "[set date=\"Wed, April 9\"]", "[if study >= 6]", "The results are in: Shirone did very well.", "[else]", "Not her best. Shirone decides to keep at it.", "[endif]", "[end]",
    ],
  },
};

const firstDate: Record<Column, string> = {zh: "4月7日（一）", zhCN: "4月7日（一）", ja: "4月7日（月）", en: "Mon, April 7"};

export const statsName = {zh: "養成／數值", zhCN: "养成／数值", ja: "育成／パラメーター", en: "Stats and items"};
export const statsAbout = {
  zh: "日期、數值條、道具欄和狀態頁，全部用變數和畫面做成。",
  zhCN: "日期、数值条、道具栏和状态页，全部用变量和画面做成。",
  ja: "日付、ゲージ、持ち物、ステータス画面を、変数と画面だけで。",
  en: "A date, meters, an inventory and a status page, made from variables and screens.",
};

/** The template's Story (after the identity marker the caller adds). */
export function statsStory(column: Column): string {
  const w = words[column];
  return [
    `; ${statsAbout[column]}`,
    `[var ${w.study}=3]`, `[var ${w.stamina}=5]`, `[var ${w.date}="${firstDate[column]}"]`, `[var ${w.bag}=[]]`,
    ...w.story,
  ].join("\n") + "\n";
}

const pictures = ["Assets/Characters/shirone/normal.png", "Assets/Backgrounds/street.jpg", "Assets/Characters/koharu/normal.png"];

/** The settings the template adds: ranges, notices and the item catalogue. */
export function statsSettings(column: Column, gameLocale: string): Record<string, unknown> {
  const w = words[column];
  const items: CatalogueItem[] = w.items.map((id, index) => ({id, name: {[gameLocale]: id}, picture: pictures[index], description: {[gameLocale]: w.descriptions[index]!}}));
  return {
    "studio.variables": {[w.study]: {min: 0, max: 10}, [w.stamina]: {min: 0, max: 10}},
    "player.variableNotices": {[w.study]: defaultNotice(w.study, true), [w.stamina]: defaultNotice(w.stamina, true)},
    "studio.items": items,
    "studio.screenNames": {items: w.inventory, status: w.status},
  };
}

/** The inventory and the status page as Studio layouts. */
export function statsScreens(column: Column, width = 1920, height = 1080): {route: string; file: string; doc: StudioDocument}[] {
  const w = words[column];
  const scale = Math.min(width / 1920, height / 1080);
  const inventory = emptyDocument("Items", width, height);
  const heading = (text: string): StudioNode => ({id: newId(), type: "Text", props: {name: "Heading", position: [Math.round(144 * scale), Math.round(72 * scale)], size: [Math.round(1200 * scale), Math.round(96 * scale)], text, fontSize: Math.round(60 * scale), style: {textColor: "#FFFFFFFF"}}, children: []});
  inventory.nodes[0]!.children = [
    {id: newId(), type: "ColorRect", props: {name: "Backdrop", fill: true, color: "#0B0D14F2"}, children: []},
    heading(w.inventory), inventoryNode(w.bag, w.locale, scale, [480, 200]), backButton(w.locale, scale),
  ];
  const status = emptyDocument("Status", width, height);
  status.nodes[0]!.children = [statusPanelNode({numbers: [w.study, w.stamina], texts: [w.date], lists: [], portrait: "Assets/Characters/koharu/normal.png"}, w.locale, scale)];
  walk(status.nodes, (node) => void (node.props.name === "Heading" && (node.props = {...node.props, text: w.status})));
  return [{route: "items", file: "Items", doc: inventory}, {route: "status", file: "Status", doc: status}];
}

/** The HUD with the date, the meters and the notice, and the quick menu opening the two screens (hide left out). */
export function statsHud(doc: StudioDocument, column: Column): StudioDocument {
  const w = words[column];
  const root = doc.nodes.length === 1 ? doc.nodes[0]! : null;
  const named = (node: StudioNode, name: string): StudioNode => ({...node, props: {...node.props, name}});
  const pieces: StudioNode[] = [
    named(variableTextNode(`${w.date === "date" ? "Date" : w.date}：{${w.date}}`, 1, [48, 32], 520), "DateText"),
    named(variableTextNode(`${w.study} {${w.study}}`, 1, [600, 24], 200), "StudyText"),
    named(meterNode(w.study, 1, [800, 40]), "StudyMeter"),
    named(variableTextNode(`${w.stamina} {${w.stamina}}`, 1, [600, 84], 200), "StaminaText"),
    named(meterNode(w.stamina, 1, [800, 100]), "StaminaMeter"),
  ];
  let next: StudioDocument = root ? {...doc, nodes: [{...root, children: [...pieces, ...root.children]}]} : {...doc, nodes: [...pieces, ...doc.nodes]};
  let hasNotice = false;
  walk(next.nodes, (node) => void (node.props.name === "NoticePanel" && (hasNotice = true)));
  if (!hasNotice) {
    const panel = noticePanel(w.locale, 1);
    panel.props = {...panel.props, position: [640, 150]};
    next = root ? {...next, nodes: [{...next.nodes[0]!, children: [...next.nodes[0]!.children, panel]}]} : {...next, nodes: [...next.nodes, panel]};
  }
  const row = findMenuRow(next, "quick");
  if (!row) return next;
  const hide = row.ids.find((id) => rowButton(next, row, id)?.action === "hud.hide");
  if (hide) next = removeRowButton(next, row, hide);
  for (const [text, route] of [[w.inventory, "items"], [w.status, "status"]] as const) {
    const current = findMenuRow(next, "quick");
    if (current) next = addRowButton(next, current, text, {id: "screen.open", arguments: {argument: route}}).document;
  }
  // The status page first in the row.
  const grown = findMenuRow(next, "quick");
  if (grown) {
    const status = grown.ids.at(-1)!;
    next = layoutRow(next, grown, [status, ...grown.ids.filter((id) => id !== status)]);
  }
  return next;
}

/**
 * The HUD's date, meters, notice and quick-menu buttons, when the HUD is a
 * Studio layout (a library look; Home applies a look after the template, and
 * calls this again then). Done once: a HUD that has the date already is left.
 */
export async function applyStatsHud(root: string, column: Column, io: Pick<StarterIo, "read" | "write">, hud?: string): Promise<StudioDocument | null> {
  let route = hud;
  if (!route) {
    const manifestText = await io.read(`${root}/prismatix.json`);
    route = manifestText ? (JSON.parse(manifestText) as {uiEntryPoints?: Record<string, string>}).uiEntryPoints?.hud : undefined;
  }
  if (!route) return null;
  const studioPath = `${root}/${route.replace(/\.tsx$/u, ".studio.json")}`;
  const text = await io.read(studioPath);
  if (!text || text.includes("\"DateText\"")) return null;
  const doc = statsHud(JSON.parse(text) as StudioDocument, column);
  await io.write(studioPath, `${JSON.stringify(doc, null, 2)}\n`);
  await io.write(`${root}/${route}`, generateTsx(doc, studioPath.split("/").pop()!).text);
  return doc;
}

/**
 * Writes the template's screens, settings and HUD changes into a project the
 * starter content and the template's Story were just written to.
 */
export async function applyStatsTemplate(root: string, column: Column, io: Pick<StarterIo, "read" | "write">): Promise<void> {
  const manifestText = await io.read(`${root}/prismatix.json`);
  if (!manifestText) return;
  const manifest = JSON.parse(manifestText) as {defaultLocale?: string; resolution?: {width?: number; height?: number}; uiEntryPoints?: Record<string, string>; settings?: Record<string, unknown>};
  const width = manifest.resolution?.width ?? 1920;
  const height = manifest.resolution?.height ?? 1080;
  const entries = {...(manifest.uiEntryPoints ?? {})};
  const templates: string[] = [];
  const collect = (doc: StudioDocument) => walk(doc.nodes, (node) => void (node.editor?.template && templates.push(node.editor.template)));
  for (const screen of statsScreens(column, width, height)) {
    collect(screen.doc);
    await io.write(`${root}/Content/UI/${screen.file}.studio.json`, `${JSON.stringify(screen.doc, null, 2)}\n`);
    await io.write(`${root}/Content/UI/${screen.file}.tsx`, generateTsx(screen.doc, `${screen.file}.studio.json`).text);
    entries[screen.route] = `Content/UI/${screen.file}.tsx`;
  }
  const hud = await applyStatsHud(root, column, io, entries.hud);
  if (hud) collect(hud);
  const settings = statsSettings(column, manifest.defaultLocale ?? words[column].locale);
  // The story-data runtime the Studio would write before the first check (bridge/story-data.ts): the meters, the
  // inventory's catalogue items, the texts with variables, and 顯示提示.
  await io.write(`${root}/${storyDataManifest}`, storyDataManifestText());
  await io.write(`${root}/${storyDataScriptPath}`, storyDataScript({
    variables: declaredVariables([statsStory(column)]), meta: readVariableMeta(settings), items: readCatalogue(settings), templates,
  }));
  const extensions = [...new Set([...((manifest as {extensions?: string[]}).extensions ?? []), storyDataManifest])];
  const next = {...manifest, extensions, uiEntryPoints: entries, settings: {...(manifest.settings ?? {}), ...settings}};
  await io.write(`${root}/prismatix.json`, `${JSON.stringify(next, null, 2)}\n`);
}
