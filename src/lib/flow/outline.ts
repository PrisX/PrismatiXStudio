// The chapter/scene outline as a flat list (chapter headers followed by their
// scenes), and what a drag in it means for the story index.

export type OutlineRow =
  | {kind: "chapter"; id: string; unlisted?: boolean}
  | {kind: "scene"; id: string; chapter: string | null};

export interface OutlineChapter {
  id: string;
  scenes: string[];
}

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/**
 * The chapters after dragging row `activeId` onto row `overId` in `rows` (the
 * visible rows; scenes of collapsed chapters are not in it). Scenes that end
 * up under the "not in a chapter" header leave every chapter.
 */
export function outlineAfterMove(
  rows: readonly OutlineRow[],
  chapters: readonly OutlineChapter[],
  collapsed: ReadonlySet<string>,
  activeId: string,
  overId: string,
): OutlineChapter[] | null {
  const key = (row: OutlineRow) => `${row.kind === "chapter" ? "c" : "s"}:${row.id}`;
  const from = rows.findIndex((row) => key(row) === activeId);
  const to = rows.findIndex((row) => key(row) === overId);
  if (from < 0 || to < 0 || from === to) return null;
  const active = rows[from]!;

  if (active.kind === "chapter") {
    if (active.unlisted) return null;
    const over = rows[to]!;
    const overChapter = over.kind === "chapter" ? (over.unlisted ? null : over.id) : over.chapter;
    const ids = chapters.map((chapter) => chapter.id);
    const fromIndex = ids.indexOf(active.id);
    const toIndex = overChapter === null ? ids.length - 1 : ids.indexOf(overChapter);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return null;
    return move(chapters, fromIndex, toIndex).map((chapter) => ({id: chapter.id, scenes: [...chapter.scenes]}));
  }

  const moved = move(rows, from, to);
  const assigned = new Map<string | null, string[]>();
  let current: string | null = chapters[0]?.id ?? null;
  for (const row of moved) {
    if (row.kind === "chapter") {
      current = row.unlisted ? null : row.id;
      continue;
    }
    const list = assigned.get(current) ?? [];
    list.push(row.id);
    assigned.set(current, list);
  }
  const result = chapters.map((chapter) => {
    const visible = assigned.get(chapter.id) ?? [];
    if (!collapsed.has(chapter.id)) return {id: chapter.id, scenes: visible};
    // A collapsed chapter keeps its hidden scenes; a scene dropped on it goes at the end.
    return {id: chapter.id, scenes: [...chapter.scenes.filter((id) => id !== active.id), ...visible.filter((id) => !chapter.scenes.includes(id) || id === active.id)]};
  });
  return result;
}
