import {Fragment, useMemo, useState} from "react";
import {Search} from "lucide-react";
import {pick, useLocale, useT, type MessageTable, type Translate} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {help} from "@/lib/i18n/messages/help";
import {shortcutKeys, useCommands} from "@/lib/commands";
import {useHelp} from "@/lib/help";
import {useNav, type WorkspaceId} from "@/lib/nav";
import {workspaces} from "@/workspaces/registry";
import {storyKeymap, type KeyGroup} from "@/workspaces/story/keymap";

type HelpKey = typeof help extends MessageTable<infer K> ? K : never;
import {Dialog, DialogContent, DialogDescription, DialogTitle} from "@/components/ui/dialog";

// Every key the current workspace answers to: its registered commands (the
// same ones the palette runs), the keys its editors handle in place, and the
// global shortcuts. Built from the live command registry so it never drifts.

interface Row {
  label: string;
  keys: string[];
}

interface Section {
  title: string;
  rows: Row[];
}

/** Keys handled inside a workspace's editors rather than as commands. */
function inPlaceKeys(workspace: WorkspaceId, t: Translate<HelpKey>): KeyGroup[] {
  // Already translated by `t`; KeyGroup carries every language for keymaps defined elsewhere.
  const both = (key: HelpKey) => {
    const text = t(key);
    return {zh: text, en: text, ja: text, zhCN: text};
  };
  if (workspace === "story") return storyKeymap;
  if (workspace === "screens") return [{
    title: both("canvas.screens"),
    items: [
      {keys: ["space+drag"], label: both("canvas.screens.pan")},
      {keys: ["wheel"], label: both("canvas.flow.pan")},
      {keys: ["mod+wheel"], label: both("canvas.screens.zoom")},
      {keys: ["drag"], label: both("canvas.screens.marquee")},
      {keys: ["shift+click"], label: both("canvas.screens.add")},
      {keys: ["mod+click"], label: both("canvas.screens.deep")},
      {keys: ["shift+drag"], label: both("canvas.screens.axis")},
      {keys: ["shift+drag"], label: both("canvas.screens.ratio")},
      {keys: ["alt+drag"], label: both("canvas.screens.center")},
      {keys: ["mod+drag"], label: both("canvas.screens.nosnap")},
      {keys: ["alt"], label: both("canvas.screens.measure")},
    ],
  }];
  if (workspace === "flow") return [{
    title: both("canvas.flow"),
    items: [
      {keys: ["drag"], label: both("canvas.flow.pan")},
      {keys: ["wheel"], label: both("canvas.flow.zoom")},
      {keys: ["doubleclick"], label: both("canvas.flow.open")},
      {keys: ["doubleclick"], label: both("canvas.flow.search")},
      {keys: ["drag"], label: both("canvas.flow.dropConnect")},
      {keys: ["shift+click", "mod+click"], label: both("canvas.flow.add")},
      {keys: ["shift+drag"], label: both("canvas.flow.marquee")},
      {keys: ["rightclick"], label: both("canvas.flow.menu")},
    ],
  }];
  if (workspace === "gameflow") return [{
    title: both("canvas.gameflow"),
    items: [
      {keys: ["drag"], label: both("canvas.flow.pan")},
      {keys: ["wheel"], label: both("canvas.flow.zoom")},
      {keys: ["doubleclick"], label: both("canvas.gameflow.open")},
      {keys: ["doubleclick"], label: both("canvas.gameflow.search")},
      {keys: ["drag"], label: both("canvas.gameflow.connect")},
      {keys: ["drag"], label: both("canvas.gameflow.newScreen")},
      {keys: ["rightclick"], label: both("canvas.gameflow.menu")},
    ],
  }];
  return [];
}

function KeyCombo({shortcut}: {shortcut: string}) {
  const t = useT(help);
  const gestures: Record<string, string> = {drag: t("key.drag"), click: t("key.click"), wheel: t("key.wheel"), doubleclick: t("key.doubleclick"), rightclick: t("key.rightclick")};
  // "?" is already a shifted key; showing Shift in front of it misleads.
  const parts = shortcut.replace(/^shift\+\?$/u, "?").split("+");
  const keys = parts.flatMap((part) => (part in gestures ? [gestures[part]!] : shortcutKeys(part)));
  return (
    <span className="inline-flex items-center gap-0.5">
      {keys.map((key, index) => (
        <kbd
          key={index}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-edge-strong bg-surface-3 px-1.5 font-mono text-xs leading-none text-muted-foreground"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}

export function Cheatsheet() {
  const t = useT(help);
  const tc = useT(common);
  const locale = useLocale((state) => state.locale);
  const open = useHelp((state) => state.cheatsheetOpen);
  const setOpen = useHelp((state) => state.setCheatsheetOpen);
  const workspace = useNav((state) => state.workspace);
  const commands = useCommands((state) => state.commands);
  const [query, setQuery] = useState("");

  const sections = useMemo(() => {
    const general = new Set([tc("palette.group.project"), tc("palette.group.general")]);
    const byGroup = new Map<string, Map<string, Row>>();
    for (const command of commands.values()) {
      if (!command.shortcut || command.id.startsWith("workspace.")) continue;
      const group = command.group ?? t("sheet.general");
      const rows = byGroup.get(group) ?? new Map<string, Row>();
      // Alternates (Ctrl+Y beside Ctrl+Shift+Z) share a title: one row, several keys.
      const row = rows.get(command.title) ?? {label: command.title, keys: []};
      if (!row.keys.includes(command.shortcut)) row.keys.push(command.shortcut);
      rows.set(command.title, row);
      byGroup.set(group, rows);
    }
    const here: Section[] = [];
    const global: Section[] = [];
    for (const [title, rows] of byGroup) (general.has(title) || title === t("sheet.general") ? global : here).push({title, rows: [...rows.values()]});
    const inPlace: Section[] = inPlaceKeys(workspace, t).map((group) => ({
      title: pick(group.title, locale),
      rows: group.items.map((item) => ({label: pick(item.label, locale), keys: item.keys})),
    }));
    const switching: Section = {
      title: t("sheet.workspaces"),
      rows: workspaces.map((entry) => ({label: tc(`ws.${entry.id}` as const), keys: [entry.shortcut]})),
    };
    return [...here, ...inPlace, ...global, switching];
  }, [commands, workspace, locale, t, tc]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return sections;
    return sections
      .map((section) => ({
        ...section,
        rows: section.rows.filter((row) => row.label.toLowerCase().includes(needle) ||
          row.keys.some((key) => key.includes(needle) || shortcutKeys(key).join(" ").toLowerCase().includes(needle))),
      }))
      .filter((section) => section.rows.length > 0);
  }, [sections, query]);

  return (
    <Dialog open={open} onOpenChange={(next) => {
      setOpen(next);
      if (!next) setQuery("");
    }}>
      <DialogContent className="glass-strong flex h-[min(45rem,86vh)] max-w-3xl flex-col gap-0 border-white/10 bg-popover p-0 sm:max-w-3xl">
        <div className="hairline-b flex shrink-0 flex-col gap-3 px-5 pt-5 pb-4">
          <div>
            <DialogTitle>{t("sheet.title")}</DialogTitle>
            <DialogDescription className="mt-1.5 text-sm">
              {t("sheet.here", {workspace: tc(`ws.${workspace}` as const)})} · {t("sheet.description")}
            </DialogDescription>
          </div>
          <label className="field flex h-8 items-center gap-2 rounded-md px-2.5">
            <Search className="size-3.5 text-faint-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("sheet.search")}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint-foreground"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-faint-foreground">{t("sheet.empty")}</p>
          ) : (
            <div className="columns-1 gap-8 sm:columns-2">
              {filtered.map((section) => (
                <section key={section.title} className="mb-5 break-inside-avoid">
                  <h3 className="mb-1.5 text-sm font-medium text-muted-foreground">{section.title}</h3>
                  <ul>
                    {section.rows.map((row, index) => (
                      <li key={`${row.label}-${index}`} className="flex min-h-8 items-center gap-3 border-b border-edge py-1 last:border-b-0">
                        <span className="min-w-0 flex-1 text-sm text-foreground">{row.label}</span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {row.keys.map((key, at) => (
                            <Fragment key={key}>
                              {at > 0 && <span className="text-xs text-faint-foreground">{t("sheet.or")}</span>}
                              <KeyCombo shortcut={key} />
                            </Fragment>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
        <p className="hairline-t flex shrink-0 items-center gap-1.5 px-5 py-3 text-xs text-faint-foreground">
          {t("sheet.tip", {palette: "{palette}"}).split("{palette}").map((part, index) => (
            <Fragment key={index}>
              {index > 0 && <KeyCombo shortcut="mod+k" />}
              {part}
            </Fragment>
          ))}
        </p>
      </DialogContent>
    </Dialog>
  );
}
