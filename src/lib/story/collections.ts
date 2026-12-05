// A list's or table's starting items as the [var] line writes them
// (`[var 所持品=["薬草", 2]]`, `[var 回数={"会話": 1}]`), read and written
// for the editors that show them as chips and rows (no React: node tests run it).

export type CollectionItem = string | number;

/** The items of a list default, or null when it is not one an editor can show. */
export function listItems(raw: string): CollectionItem[] | null {
  try {
    const value = JSON.parse(raw.trim()) as unknown;
    return Array.isArray(value) && value.every((item) => typeof item === "string" || typeof item === "number") ? value as CollectionItem[] : null;
  } catch {
    return null;
  }
}

/** The entries of a table default, or null. */
export function tableEntries(raw: string): [string, CollectionItem][] | null {
  try {
    const value = JSON.parse(raw.trim()) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.every(([, item]) => typeof item === "string" || typeof item === "number") ? entries as [string, CollectionItem][] : null;
  } catch {
    return null;
  }
}

/** One item as typed: a number stays a number, anything else is text (quoted when written). */
export function itemOf(typed: string): CollectionItem {
  const value = typed.trim();
  return /^-?\d+(?:\.\d+)?$/u.test(value) ? Number(value) : value;
}

export function writeList(items: readonly CollectionItem[]): string {
  return `[${items.map((item) => JSON.stringify(item)).join(", ")}]`;
}

export function writeTable(entries: readonly [string, CollectionItem][]): string {
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}: ${JSON.stringify(item)}`).join(", ")}}`;
}
