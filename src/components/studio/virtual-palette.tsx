import {useEffect, useId, useMemo, useRef, useState, type ComponentType, type ReactNode} from "react";
import {SearchIcon} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {VirtualList, type VirtualListHandle} from "./virtual-list";

// A searchable command list that draws only the rows on screen, for lists
// that can run to hundreds (every scene and character of a ported game). It
// looks and behaves like the cmdk palettes: groups in the order given, ranked
// by how well they match once something is typed, the arrow keys move (and
// wrap), Enter picks, the pointer highlights.

export interface PaletteItem {
  /** Unique across the list. */
  id: string;
  group: string;
  title: ReactNode;
  /** What typing matches against (title, keywords, ids). */
  search: string;
  icon?: ComponentType<{className?: string; strokeWidth?: number}>;
  /** The icon's colour class, when not the default muted one. */
  iconClassName?: string;
  /** Trailing content: a shortcut, an id. */
  end?: ReactNode;
  /** Shown after the title in a quieter tone. */
  detail?: ReactNode;
  /** Title in the monospaced face (labels, ids). */
  mono?: boolean;
  onSelect(): void;
}

type Row = {kind: "group"; label: string} | {kind: "item"; item: PaletteItem};

const ITEM = 40;
const GROUP = 30;

/** The rows to draw for `query`: every group's items, or the matches ranked best first. */
export function paletteRows(items: readonly PaletteItem[], query: string): Row[] {
  const trimmed = query.trim();
  const groups = new Map<string, {item: PaletteItem; score: number}[]>();
  for (const item of items) {
    const score = trimmed ? fuzzyScore(trimmed, item.search) : 0;
    if (score < 0) continue;
    const list = groups.get(item.group) ?? [];
    list.push({item, score});
    groups.set(item.group, list);
  }
  let entries = [...groups.entries()];
  if (trimmed) {
    for (const [, list] of entries) list.sort((a, b) => b.score - a.score);
    entries = entries.sort(([, a], [, b]) => b[0]!.score - a[0]!.score);
  }
  return entries.flatMap(([label, list]) => [{kind: "group" as const, label}, ...list.map(({item}) => ({kind: "item" as const, item}))]);
}

export function VirtualPalette({items, placeholder, empty, label, className, listClassName = "max-h-[26.25rem]"}: {
  items: readonly PaletteItem[];
  placeholder: string;
  empty: ReactNode;
  /** Accessible name of the list. */
  label: string;
  className?: string;
  /** The list's height limit. */
  listClassName?: string;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => paletteRows(items, query), [items, query]);
  const selectable = useMemo(() => rows.flatMap((row, index) => (row.kind === "item" ? [index] : [])), [rows]);
  const [active, setActive] = useState(0);
  const list = useRef<VirtualListHandle>(null);
  const listId = useId();

  // A new query starts from the best match at the top.
  useEffect(() => {
    setActive(0);
    list.current?.scrollToIndex(0, "start");
  }, [query]);

  const activeRow = selectable[Math.min(active, selectable.length - 1)];
  const optionId = (index: number) => `${listId}-${index}`;

  const move = (to: number) => {
    if (selectable.length === 0) return;
    const next = ((to % selectable.length) + selectable.length) % selectable.length;
    setActive(next);
    // The first item also brings its group heading into view.
    list.current?.scrollToIndex(next === 0 ? 0 : selectable[next]!);
  };

  const pick = (index: number | undefined) => {
    const row = index === undefined ? undefined : rows[index];
    if (row?.kind === "item") row.item.onSelect();
  };

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <SearchIcon className="size-5 shrink-0 opacity-50" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={placeholder}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeRow === undefined ? undefined : optionId(activeRow)}
          onKeyDown={(event) => {
            if (isImeKey(event)) return;
            const page = list.current?.pageSize(ITEM) ?? 8;
            const steps: Record<string, number> = {ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page};
            if (event.key in steps) {
              event.preventDefault();
              const step = steps[event.key]!;
              // Paging stops at the ends; single steps wrap around.
              move(Math.abs(step) > 1 ? Math.max(0, Math.min(selectable.length - 1, active + step)) : active + step);
            } else if ((event.key === "Home" || event.key === "End") && event.ctrlKey) {
              event.preventDefault();
              move(event.key === "Home" ? 0 : selectable.length - 1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              pick(activeRow);
            }
          }}
          className="flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-hidden placeholder:text-muted-foreground"
        />
      </div>
      {selectable.length === 0 ? (
        <p className="py-6 text-center text-sm">{empty}</p>
      ) : (
        <VirtualList
          handle={list}
          className={cn("min-h-0 overflow-x-hidden overflow-y-auto px-2", listClassName)}
          count={rows.length}
          estimateSize={(index) => (rows[index]!.kind === "group" ? GROUP : ITEM)}
          getKey={(index) => {
            const row = rows[index]!;
            return row.kind === "group" ? `group:${row.label}` : row.item.id;
          }}
          paddingStart={4}
          paddingEnd={4}
          listProps={{id: listId, role: "listbox", "aria-label": label}}
          renderRow={(index) => {
            const row = rows[index]!;
            if (row.kind === "group") {
              return <div role="presentation" className="flex items-end px-2 pb-1.5 text-xs font-medium text-muted-foreground" style={{height: GROUP}}>{row.label}</div>;
            }
            const {item} = row;
            const Icon = item.icon;
            const selected = index === activeRow;
            return (
              <div
                id={optionId(index)}
                role="option"
                aria-selected={selected}
                style={{height: ITEM}}
                onPointerMove={() => {
                  if (!selected) setActive(selectable.indexOf(index));
                }}
                // Keep the keyboard in the search field.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(index)}
                className={cn("flex cursor-default items-center gap-2 rounded-md px-2 text-sm select-none", selected && "bg-accent text-accent-foreground")}
              >
                {Icon && <Icon className={cn("size-5 shrink-0", item.iconClassName ?? "text-muted-foreground")} strokeWidth={1.75} />}
                <span className={cn("min-w-0 truncate", item.mono && "font-mono")}>{item.title}</span>
                {item.detail && <span className="min-w-0 truncate text-xs text-faint-foreground">{item.detail}</span>}
                {item.end && <span className="ml-auto flex shrink-0 items-center">{item.end}</span>}
              </div>
            );
          }}
        />
      )}
    </div>
  );
}
