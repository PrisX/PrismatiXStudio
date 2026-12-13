import {useEffect, useLayoutEffect, useMemo, useRef} from "react";
import {AlignLeft, Asterisk, BellRing, Braces, GitBranch, Hash, List, MessageSquare, MessagesSquare, Minus, MousePointerClick, ScrollText, Smile, Split, Table2, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {translate, useLocale, useT, type Locale} from "@/lib/i18n";
import {storyEditing, type StoryEditingKey} from "@/lib/i18n/messages/story-editing";
import {commandHint, commandLabel, story, type StoryKey} from "@/lib/i18n/messages/story";
import type {Translate} from "@/lib/i18n";
import {allCommandSpecs, categoryOrder, categoryTone, directionCommands, useCommandCatalogVersion, type CommandCategory} from "@/lib/story/catalog";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {insertEntry, leaveDraft, useEditor, type InsertEntry} from "./controller";
import {bareTrigger} from "@/lib/story/line-triggers";
import {tutorialEvent} from "@/lib/story/tutorial/events";
import {FloatingPanel} from "./floating";
import {variables} from "@/lib/i18n/messages/variables";
import {noticeCommand} from "@/lib/variables/runtime";

// The "/" menu: every command and block grouped by family, filtered by what is
// typed after the slash. Arrow keys move, Enter inserts.

interface MenuItem {
  id: string;
  entry: InsertEntry;
  label: string;
  hint?: string;
  icon: LucideIcon;
  group: "write" | "structure" | "custom" | "direction" | CommandCategory;
  name: string;
  keywords: string;
}

export function menuItems(t: Translate<StoryKey>, locale: Locale = useLocale.getState().locale): MenuItem[] {
  const items: MenuItem[] = [
    {id: "narration", entry: {type: "narration"}, label: t("insert.narration"), hint: t("insert.narration.hint"), icon: AlignLeft, group: "write", name: "text", keywords: "narration narrate prose 旁白 文字"},
    {id: "dialogue", entry: {type: "dialogue"}, label: t("insert.dialogue"), hint: t("insert.dialogue.hint"), icon: MessageSquare, group: "write", name: "@", keywords: "dialogue say speaker 對話 台詞 說"},
    {id: "speaker", entry: {type: "speaker"}, label: t("insert.speaker"), hint: t("insert.speaker.hint"), icon: MessagesSquare, group: "write", name: "@block", keywords: "speaker block 說話 區塊 多行"},
    {id: "label", entry: {type: "label", name: t("insert.newLabel")}, label: t("insert.label"), hint: t("insert.label.hint"), icon: Asterisk, group: "structure", name: "*label", keywords: "label anchor 標籤 錨點"},
    {id: "choiceBlock", entry: {type: "choice", option: t("insert.newOption")}, label: t("insert.choiceBlock"), hint: t("insert.choiceBlock.hint"), icon: Split, group: "structure", name: "choice", keywords: "choice option branch menu 選項 分歧 選擇"},
    {id: "ifBlock", entry: {type: "if"}, label: t("insert.ifBlock"), hint: t("insert.ifBlock.hint"), icon: GitBranch, group: "structure", name: "if", keywords: "if condition endif 條件 如果"},
    {id: "comment", entry: {type: "comment"}, label: t("insert.comment"), hint: t("insert.comment.hint"), icon: Hash, group: "structure", name: ";", keywords: "comment note 註解 備註"},
    {id: "blank", entry: {type: "blank"}, label: t("insert.blank"), hint: t("insert.blank.hint"), icon: Minus, group: "structure", name: "blank", keywords: "blank empty line 空行"},
    {id: "macroBlock", entry: {type: "macro"}, label: t("insert.macroBlock"), hint: t("insert.macroBlock.hint"), icon: Braces, group: "structure", name: "macro", keywords: "macro define 巨集"},
    {id: "waitClick", entry: {type: "waitClick"}, label: t("c.waitClick"), hint: t("h.waitClick"), icon: MousePointerClick, group: "flow", name: "wait", keywords: "wait click pause 等待 點擊 停"},
    {id: "notice", entry: {type: "notice"}, label: translate(variables, useLocale.getState().locale, "notice.insert"), hint: translate(variables, useLocale.getState().locale, "notice.example"), icon: BellRing, group: "system", name: "notice", keywords: "notice toast notify popup 提示 通知 顯示提示"},
    {id: "newList", entry: {type: "collection", kind: "list", name: t("insert.listName")}, label: t("insert.newList"), hint: t("insert.newList.hint"), icon: List, group: "system", name: "list", keywords: "list array var 清單 列表 陣列"},
    {id: "newTable", entry: {type: "collection", kind: "table", name: t("insert.tableName")}, label: t("insert.newTable"), hint: t("insert.newTable.hint"), icon: Table2, group: "system", name: "table", keywords: "table dict map var 表格 對照"},
    {id: "creditsBlock", entry: {type: "credits"}, label: t("insert.creditsBlock"), hint: t("insert.creditsBlock.hint"), icon: ScrollText, group: "text", name: "credits", keywords: "credits staff roll 工作人員 名單"},
  ];
  // The project's own commands (typed macros), by their description, first among the commands.
  for (const spec of allCommandSpecs()) {
    if (!spec.macro) continue;
    items.push({
      id: `cmd:${spec.name}`, entry: {type: "command", name: spec.name}, label: commandLabel(t, spec.name),
      hint: spec.label ? spec.name : t("macro.kind"), icon: spec.icon, group: "custom", name: spec.name, keywords: `${spec.name} ${spec.label ?? ""} macro 自訂指令`,
    });
  }
  // 演出: automatic direction and the stage dressing, together, before the families.
  for (const name of directionCommands) {
    const spec = allCommandSpecs().find((item) => item.name === name);
    if (!spec) continue;
    items.push({
      id: `cmd:${spec.name}`, entry: {type: "command", name: spec.name}, label: commandLabel(t, spec.name),
      hint: commandHint(t, spec.name), icon: spec.icon, group: "direction", name: spec.name, keywords: `${spec.name} ${t("insert.group.direction")} direction`,
    });
  }
  for (const category of categoryOrder) {
    for (const spec of allCommandSpecs()) {
      if (spec.category !== category || spec.hidden || spec.block || spec.name === "if" || spec.macro || directionCommands.includes(spec.name) || spec.name === noticeCommand) continue;
      items.push({
        id: `cmd:${spec.name}`, entry: {type: "command", name: spec.name}, label: commandLabel(t, spec.name),
        hint: commandHint(t, spec.name), icon: spec.icon, group: category, name: spec.name, keywords: `${spec.name} ${spec.label ?? ""}`,
      });
      // 換表情 right after 顯示角色: the same [show], asking only who and which face (lib/story/expression-change.ts).
      if (spec.name === "show") {
        const label = (key: StoryEditingKey) => translate(storyEditing, locale, key);
        items.push({
          id: "expression", entry: {type: "expression"}, label: label("expression.title"), hint: label("expression.hint"), icon: Smile, group: category,
          name: "show", keywords: `expression face change ${[storyEditing.zh, storyEditing.en, storyEditing.ja, storyEditing.zhCN].map((column) => column["expression.title"]).join(" ")} 表情 換臉`,
        });
      }
    }
  }
  return items;
}

const groupOrder: MenuItem["group"][] = ["write", "structure", "custom", "direction", ...categoryOrder];

function groupTitle(t: Translate<StoryKey>, group: MenuItem["group"]): string {
  if (group === "write") return t("insert.group.write");
  if (group === "structure") return t("insert.group.structure");
  if (group === "custom") return t("macro.group");
  if (group === "direction") return t("insert.group.direction");
  return t(`family.${group}`);
}

function toneOf(group: MenuItem["group"]) {
  if (group === "custom") return categoryTone.system;
  if (group === "direction") return categoryTone.effect;
  return group === "write" || group === "structure" ? (group === "write" ? categoryTone.text : categoryTone.flow) : categoryTone[group];
}

export function filterItems(items: MenuItem[], query: string): MenuItem[] {
  const trimmed = query.trim();
  if (!trimmed) return groupOrder.flatMap((group) => items.filter((item) => item.group === group));
  return items
    .map((item) => ({item, score: Math.max(fuzzyScore(trimmed, item.name) + 20, fuzzyScore(trimmed, item.label) + 10, fuzzyScore(trimmed, item.keywords))}))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

// The draft's key handler drives the open menu through these.
let visible: MenuItem[] = [];

export function menuKey(key: string): boolean {
  const {menuActive} = useEditor.getState();
  if (key === "ArrowDown" || key === "ArrowUp") {
    if (visible.length === 0) return true;
    const delta = key === "ArrowDown" ? 1 : -1;
    useEditor.setState({menuActive: (menuActive + delta + visible.length) % visible.length});
    return true;
  }
  if (key === "Enter" || key === "Tab") {
    const item = visible[menuActive] ?? visible[0];
    // Nothing matches: stay (the menu says so) rather than writing "/query" as a line.
    if (!item) return true;
    insertEntry(item.entry);
    tutorialEvent({type: "suggestion", what: "insert"});
    return true;
  }
  if (key === "Escape") {
    // Nothing typed after the "/": the line was only the list, and goes with it.
    const draft = useEditor.getState().draft;
    if (draft && bareTrigger(draft.text)) leaveDraft(true);
    else useEditor.setState({menuOpen: false});
    return true;
  }
  return false;
}

export function InsertMenu({anchor, query}: {anchor: HTMLElement | null; query: string}) {
  const t = useT(story);
  const active = useEditor((state) => state.menuActive);
  const catalogVersion = useCommandCatalogVersion();
  const locale = useLocale((state) => state.locale);
  const all = useMemo(() => menuItems(t, locale), [t, locale, catalogVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => filterItems(all, query), [all, query]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({block: "nearest"});
  }, [active, items]);
  // Published from an effect, not during render: StrictMode's mount-unmount-mount would
  // otherwise leave the list empty until the next render, and the keys would find nothing.
  useLayoutEffect(() => {
    visible = items;
    return () => {
      if (visible === items) visible = [];
    };
  }, [items]);

  let lastGroup: string | null = null;
  return (
    <FloatingPanel anchor={anchor} width={320} className="overflow-hidden p-1" tour="story-insert-menu">
      <div ref={list} className="max-h-[21.25rem] overflow-y-auto overscroll-contain" role="listbox">
        {items.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint-foreground">{t("insert.empty")}</p>}
        {items.map((item, index) => {
          const showGroup = !query.trim() && item.group !== lastGroup;
          lastGroup = item.group;
          const tone = toneOf(item.group);
          const Icon = item.icon;
          return (
            <div key={item.id}>
              {showGroup && (
                <p className="px-2 pt-2 pb-1 text-sm font-medium text-muted-foreground">{groupTitle(t, item.group)}</p>
              )}
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                data-index={index}
                onMouseEnter={() => useEditor.setState({menuActive: index})}
                onClick={() => {
                  insertEntry(item.entry);
                  tutorialEvent({type: "suggestion", what: "insert"});
                }}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-100",
                  index === active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]",
                )}
              >
                <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md", tone.soft, tone.text)}>
                  <Icon className="size-3.5" strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-sm text-foreground">{item.label}</span>
                    <span className="truncate font-mono text-xs text-faint-foreground">{item.name}</span>
                  </span>
                  {item.hint && <span className="block truncate text-sm text-muted-foreground">{item.hint}</span>}
                </span>
              </button>
            </div>
          );
        })}
      </div>
      <p className="hairline-t px-2 pt-1.5 pb-1 text-xs text-faint-foreground">{t("insert.navigate")}</p>
    </FloatingPanel>
  );
}
