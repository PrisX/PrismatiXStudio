import {useState} from "react";
import {Plus, X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {withChanges} from "@/lib/story/parse";
import type {CommandBlock} from "@/lib/story/model";
import {itemOf, listItems, tableEntries, writeList, writeTable} from "@/lib/story/collections";
import {Field, TextInput} from "@/components/studio/fields";
import {commitBlock} from "./controller";
import {rowOf, variablesAt} from "./reach";
import {useProjectScan} from "./scan";

// Lists and tables without typing their syntax: a list's starting items as
// chips, a table's as name/value rows, and a "for each" as a name for the
// item and the list it walks. Text is quoted for the author.

/** A list's or table's starting items in the [var] Inspector. */
export function CollectionDefault({raw, onChange}: {raw: string; onChange(raw: string): void}) {
  const t = useT(story);
  const [adding, setAdding] = useState("");
  const [value, setValue] = useState("");
  const list = raw.trim().startsWith("[") ? listItems(raw) : null;
  const table = raw.trim().startsWith("{") ? tableEntries(raw) : null;
  if (list) {
    return (
      <Field label={t("list.items")} stacked>
        <div className="flex flex-wrap items-center gap-1">
          {list.map((item, at) => (
            <span key={`${at}:${item}`} className="inline-flex h-7 items-center gap-1 rounded-md border border-edge-strong pr-0.5 pl-2 text-sm">
              {String(item)}
              <button type="button" aria-label={t("list.remove")} title={t("list.remove")} onClick={() => onChange(writeList(list.filter((_, index) => index !== at)))}
                className="flex size-6 items-center justify-center rounded text-muted-foreground hover:text-foreground">
                <X className="size-3" strokeWidth={1.75} />
              </button>
            </span>
          ))}
          <form className="flex min-w-32 flex-1 items-center gap-1" onSubmit={(event) => {
            event.preventDefault();
            if (!adding.trim()) return;
            onChange(writeList([...list, itemOf(adding)]));
            setAdding("");
          }}>
            <TextInput value={adding} live onCommit={setAdding} placeholder={t("list.add")} aria-label={t("list.add")} />
            <button type="submit" aria-label={t("list.add")} title={t("list.add")} className="flex size-7 shrink-0 items-center justify-center rounded-md border border-edge-strong text-muted-foreground hover:text-foreground">
              <Plus className="size-3.5" strokeWidth={1.75} />
            </button>
          </form>
        </div>
        {list.length === 0 && <p className="mt-1 text-sm text-faint-foreground">{t("list.empty")}</p>}
      </Field>
    );
  }
  if (table) {
    return (
      <Field label={t("table.items")} stacked>
        <div className="space-y-1">
          {table.map(([key, item], at) => (
            <div key={`${at}:${key}`} className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-sm">{key}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{String(item)}</span>
              <button type="button" aria-label={t("list.remove")} title={t("list.remove")} onClick={() => onChange(writeTable(table.filter((_, index) => index !== at)))}
                className="flex size-7 items-center justify-center rounded text-muted-foreground hover:text-foreground">
                <X className="size-3" strokeWidth={1.75} />
              </button>
            </div>
          ))}
          <form className="flex items-center gap-1" onSubmit={(event) => {
            event.preventDefault();
            if (!adding.trim()) return;
            onChange(writeTable([...table.filter(([key]) => key !== adding.trim()), [adding.trim(), itemOf(value || "0")]]));
            setAdding("");
            setValue("");
          }}>
            <TextInput value={adding} live onCommit={setAdding} placeholder={t("table.key")} aria-label={t("table.key")} />
            <TextInput value={value} live onCommit={setValue} placeholder="0" aria-label={t("table.value")} />
            <button type="submit" aria-label={t("list.add")} title={t("list.add")} className="flex size-7 shrink-0 items-center justify-center rounded-md border border-edge-strong text-muted-foreground hover:text-foreground">
              <Plus className="size-3.5" strokeWidth={1.75} />
            </button>
          </form>
          {table.length === 0 && <p className="text-sm text-faint-foreground">{t("table.empty")}</p>}
        </div>
      </Field>
    );
  }
  return null;
}

/** `[for 項目 in 清單]`: the name each item gets, and the list it walks. */
export function ForFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(story);
  const scan = useProjectScan(true);
  const words = block.args.filter((arg) => !arg.name).map((arg) => arg.raw);
  const at = words.indexOf("in");
  const item = at > 0 ? words[at - 1]! : words[0] ?? "";
  const list = at > 0 ? words.slice(at + 1).join(" ") : "";
  const reach = variablesAt(scan, rowOf(block.id));
  const lists = reach.filter((variable) => variable.type === "list" || variable.type === "table");
  // A loop's own name may not be a variable, a parameter or another loop's (PXSTORY1312).
  const taken = new Set(reach.map((variable) => variable.name));
  const write = (name: string, of: string) => commitBlock(index, withChanges(block, {args: [{raw: name}, {raw: "in"}, ...(of ? [{raw: of}] : [])]}));
  return (
    <div className="space-y-2.5 px-3 py-3">
      <Field label={t("for.item")} hint={taken.has(item) ? <span className="text-warning">{t("for.taken")}</span> : undefined}>
        <TextInput value={item} onCommit={(name) => {
          const next = name.trim();
          if (/^[\p{ID_Start}_][\p{ID_Continue}]*$/u.test(next)) write(next, list);
        }} />
      </Field>
      <Field label={t("for.list")} stacked>
        {lists.length === 0 ? <p className="text-sm text-faint-foreground">{t("markup.value.noLists")}</p> : (
          <div className="flex flex-wrap gap-1">
            {lists.map((variable) => (
              <button key={variable.name} type="button" onClick={() => write(item || t("for.defaultItem"), variable.name)}
                className={variable.name === list ? "h-7 rounded-md border border-blue/50 bg-blue/15 px-2 text-sm text-blue" : "h-7 rounded-md border border-edge-strong px-2 text-sm text-muted-foreground hover:text-foreground"}>
                {variable.name}
              </button>
            ))}
          </div>
        )}
      </Field>
    </div>
  );
}
