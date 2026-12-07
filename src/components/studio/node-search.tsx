import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {Search, type LucideIcon} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {locales, translate, useT, type MessageTable} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {IconTile, ShortcutKeys} from "@/components/studio/primitives";

// The node search of a graph canvas (double-click on the empty canvas, Tab,
// or a connection dropped on the empty canvas): a small popup at the pointer
// listing what can be added there, grouped by kind, filtered by what is
// typed (either language's name, ids and keywords). ↑/↓ move, Enter or Tab
// adds, Esc closes. What the author used last comes first. Each workspace
// supplies the entries; the popup only finds and runs them.

export interface NodeSearchEntry {
  /** Stable across openings (remembered as recently used). */
  id: string;
  group: string;
  icon: LucideIcon;
  /** A CSS colour for the icon tile (a family hue). */
  tint?: string;
  label: string;
  /** Monospace text beside the label: an id, a route. */
  detail?: string;
  hint?: string;
  /** More text to match: the other language's name, synonyms. */
  keywords?: string;
  shortcut?: string;
  /** Kept in the recent list (creating something; going to a node is not remembered). */
  remember?: boolean;
  run(): void;
}

export interface NodeSearchGroup {
  id: string;
  title: string;
}

/** Every interface language's text of a message, for `keywords` (a search matches whichever the author types in). */
export function bothLanguages<K extends string>(table: MessageTable<K>, key: K, values?: Record<string, string | number>): string {
  return locales.map((entry) => translate(table, entry.locale, key, values)).join(" ");
}

const recentLimit = 5;
const width = 340;
const listHeight = 320;

function readRecent(scope: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(`prismatix.nodeSearch.${scope}`) ?? "[]") as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function remember(scope: string, id: string) {
  try {
    const next = [id, ...readRecent(scope).filter((item) => item !== id)].slice(0, recentLimit);
    localStorage.setItem(`prismatix.nodeSearch.${scope}`, JSON.stringify(next));
  } catch {
    // Not remembered; the search still works.
  }
}

interface Row {
  entry: NodeSearchEntry;
  /** Group heading shown above this row. */
  heading?: string;
}

export function NodeSearch({at, bounds, scope, groups, entries, extra, context, placeholder, onClose}: {
  /** Where it opens, relative to the canvas. */
  at: {x: number; y: number};
  bounds: {width: number; height: number};
  /** Which graph's recent list to use. */
  scope: string;
  groups: readonly NodeSearchGroup[];
  entries: readonly NodeSearchEntry[];
  /** Entries made from what is typed ("New scene “…”"), listed after the matches. */
  extra?: (query: string) => NodeSearchEntry[];
  /** A line above the field (what a dropped connection comes from). */
  context?: ReactNode;
  placeholder?: string;
  onClose(): void;
}) {
  const t = useT(common);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const recent = useMemo(() => readRecent(scope), [scope]);

  const rows = useMemo((): Row[] => {
    const trimmed = query.trim();
    const titles = new Map(groups.map((group) => [group.id, group.title]));
    const order = new Map(groups.map((group, index) => [group.id, index]));
    if (!trimmed) {
      const byId = new Map(entries.map((entry) => [entry.id, entry]));
      const recents = recent.map((id) => byId.get(id)).filter((entry): entry is NodeSearchEntry => entry?.remember === true);
      const shown = new Set(recents.map((entry) => entry.id));
      const result: Row[] = recents.map((entry, index) => ({entry, heading: index === 0 ? t("nodeSearch.recent") : undefined}));
      for (const group of groups) {
        entries.filter((entry) => entry.group === group.id && !shown.has(entry.id))
          .forEach((entry, index) => result.push({entry, heading: index === 0 ? group.title : undefined}));
      }
      return result;
    }
    // Groups in the order of their best match, so the first row is the best one.
    // Every typed word has to match: the name counts most, then the id or
    // route, then a keyword (-1: no match there).
    const tokens = trimmed.split(/\s+/u);
    const match = (token: string, text: string | undefined, bonus: number) => {
      const score = text ? fuzzyScore(token, text) : -1;
      return score < 0 ? -1 : score + bonus;
    };
    const scoreOf = (entry: NodeSearchEntry) => {
      const words = entry.keywords?.split(/\s+/u) ?? [];
      let total = 0;
      for (const token of tokens) {
        const best = Math.max(match(token, entry.label, 20), match(token, entry.detail, 10), ...words.map((word) => match(token, word, 0)));
        if (best < 0) return -1;
        total += best;
      }
      return total;
    };
    const scored = entries.map((entry) => ({entry, score: scoreOf(entry)})).filter((item) => item.score > 0);
    for (const entry of extra?.(trimmed) ?? []) scored.push({entry, score: 1});
    const best = new Map<string, number>();
    for (const item of scored) best.set(item.entry.group, Math.max(best.get(item.entry.group) ?? 0, item.score));
    const groupIds = [...best.keys()].sort((a, b) => best.get(b)! - best.get(a)! || (order.get(a) ?? 99) - (order.get(b) ?? 99));
    const result: Row[] = [];
    for (const group of groupIds) {
      scored.filter((item) => item.entry.group === group).sort((a, b) => b.score - a.score)
        .forEach((item, index) => result.push({entry: item.entry, heading: index === 0 ? titles.get(group) ?? group : undefined}));
    }
    return result;
  }, [query, entries, extra, groups, recent, t]);

  useEffect(() => setActive(0), [query]);
  useLayoutEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({block: "nearest"});
  }, [active, rows]);

  // A press anywhere else closes it (the canvas, a panel, the title bar).
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [onClose]);

  const run = (entry: NodeSearchEntry | undefined) => {
    if (!entry) return;
    if (entry.remember) remember(scope, entry.id);
    onClose();
    entry.run();
  };

  // Below the pointer, or above it (growing upwards) when the full list would not fit below.
  const tallest = listHeight + 84 + (context ? 28 : 0);
  const left = Math.max(8, Math.min(at.x, bounds.width - width - 8));
  const place = at.y + tallest <= bounds.height - 8 ? {top: at.y}
    : at.y - tallest >= 8 ? {bottom: bounds.height - at.y}
    : {top: Math.max(8, Math.min(at.y, bounds.height - tallest - 8))};

  return (
    <div
      ref={root}
      role="dialog"
      aria-label={t("nodeSearch.title")}
      className="glass-strong absolute z-30 flex flex-col overflow-hidden rounded-xl outline-none animate-in fade-in-0 zoom-in-95 duration-100"
      style={{left, width, ...place}}
      onKeyDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {context && <div className="hairline-b flex min-w-0 items-center gap-1.5 px-3 py-1.5 text-sm text-muted-foreground">{context}</div>}
      <div className="hairline-b flex h-9 items-center gap-2 px-3">
        <Search className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
        <input
          autoFocus
          value={query}
          spellCheck={false}
          placeholder={placeholder ?? t("nodeSearch.placeholder")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (isImeKey(event)) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (rows.length > 0) setActive((active + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
            } else if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
              event.preventDefault();
              run(rows[active]?.entry);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-faint-foreground"
        />
      </div>
      <div ref={list} role="listbox" className="overflow-y-auto overscroll-contain p-1" style={{maxHeight: listHeight}}>
        {rows.length === 0 && <p className="px-3 py-6 text-center text-xs text-faint-foreground">{t("nodeSearch.empty")}</p>}
        {rows.map(({entry, heading}, index) => (
          <div key={`${heading ?? ""}${entry.id}`}>
            {heading && <p className="px-2 pt-2 pb-1 text-xs font-medium text-faint-foreground">{heading}</p>}
            <button
              type="button"
              role="option"
              aria-selected={index === active}
              data-index={index}
              tabIndex={-1}
              onMouseMove={() => index !== active && setActive(index)}
              onClick={() => run(entry)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-100",
                index === active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]",
              )}
            >
              <IconTile icon={entry.icon} tint={entry.tint} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate text-sm text-foreground">{entry.label}</span>
                  {entry.detail && <span className="truncate font-mono text-xs text-faint-foreground">{entry.detail}</span>}
                </span>
                {entry.hint && <span className="block truncate text-sm text-muted-foreground">{entry.hint}</span>}
              </span>
              {entry.shortcut && <ShortcutKeys shortcut={entry.shortcut} className="shrink-0" />}
            </button>
          </div>
        ))}
      </div>
      <p className="hairline-t flex items-center gap-3 px-3 py-1.5 text-xs text-faint-foreground">
        <span className="flex items-center gap-1"><ShortcutKeys shortcut="arrowup" /><ShortcutKeys shortcut="arrowdown" />{t("nodeSearch.move")}</span>
        <span className="flex items-center gap-1"><ShortcutKeys shortcut="enter" />{t("nodeSearch.add")}</span>
        <span className="flex items-center gap-1"><ShortcutKeys shortcut="escape" />{t("nodeSearch.close")}</span>
      </p>
    </div>
  );
}
