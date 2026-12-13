import {useState} from "react";
import {ArrowDown, ArrowUp, GripVertical, Plus, Rows3, X} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {screenActions} from "@/lib/i18n/messages/screen-actions";
import {IconButton, Section} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {useScreenEditor} from "@/lib/screens/editor";
import type {StudioDocument} from "@/lib/screens/model";
import {addRowButton, layoutRow, menuRowOf, moveRowButton, removeRowButton, rowButton} from "@/lib/screens/menu-row";
import {actionLabel} from "./fields";

// A row of menu buttons edited as one (C8, lib/screens/menu-row.ts): drag
// or move a button to reorder, add one (it copies the row's look), remove
// one, and the row is spaced evenly again each time so no two overlap. A
// button's action is picked in its own Behaviour section: click it here.

export function MenuRowSection({doc, nodeId, editable}: {doc: StudioDocument; nodeId: string; editable: boolean}) {
  const t = useT(screenActions);
  const locale = useLocale((state) => state.locale);
  const update = useScreenEditor((state) => state.update);
  const select = useScreenEditor((state) => state.select);
  const [dragging, setDragging] = useState<string | null>(null);
  const row = menuRowOf(doc, nodeId);
  if (!row) return null;
  const buttons = row.ids.map((id) => rowButton(doc, row, id)).filter((item): item is NonNullable<typeof item> => !!item);
  const move = (id: string, index: number) => update((current) => {
    const fresh = menuRowOf(current, id);
    return fresh ? moveRowButton(current, fresh, id, index) : current;
  }, {select: [id]});
  return (
    <Section title={t("menu.title")} actions={<span className="text-xs text-faint-foreground">{t("menu.count", {count: buttons.length})}</span>}>
      <div className="space-y-1 px-3 pb-3">
        <ul className="space-y-0.5" data-testid="menu-row">
          {buttons.map((button, index) => (
            <li
              key={button.id}
              draggable={editable}
              onDragStart={() => setDragging(button.id)}
              onDragOver={(event) => dragging && dragging !== button.id && event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging) move(dragging, index);
                setDragging(null);
              }}
              onDragEnd={() => setDragging(null)}
              className={cn("group/menu flex h-8 items-center gap-1 rounded-md px-1 text-sm", button.id === nodeId ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]", dragging === button.id && "opacity-50")}
            >
              <GripVertical className="size-3.5 shrink-0 cursor-grab text-faint-foreground" strokeWidth={1.75} aria-hidden />
              <button type="button" onClick={() => select([button.id])} className="flex min-w-0 flex-1 items-baseline gap-2 text-left">
                {/* A button drawn from the game's own words has no caption of its own: it reads as what it does (C4). */}
                <span className="truncate text-foreground">{button.text || (button.action ? actionLabel(locale, button.action) : button.name)}</span>
                <span className="ml-auto truncate text-xs text-faint-foreground">{button.text ? (button.action ? actionLabel(locale, button.action) : t("menu.noAction")) : ""}</span>
              </button>
              <IconButton icon={ArrowUp} label={t("menu.up")} disabled={!editable || index === 0} onClick={() => move(button.id, index - 1)} className="opacity-0 group-hover/menu:opacity-100 focus-visible:opacity-100" />
              <IconButton icon={ArrowDown} label={t("menu.down")} disabled={!editable || index === buttons.length - 1} onClick={() => move(button.id, index + 1)} className="opacity-0 group-hover/menu:opacity-100 focus-visible:opacity-100" />
              <IconButton icon={X} label={t("menu.remove")} tone="danger" disabled={!editable || buttons.length <= 1}
                onClick={() => update((current) => {
                  const fresh = menuRowOf(current, button.id);
                  return fresh ? removeRowButton(current, fresh, button.id) : current;
                }, {select: [buttons[index === 0 ? 1 : index - 1]!.id]})} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <Button size="sm" variant="secondary" disabled={!editable} onClick={() => {
            let created = "";
            update((current) => {
              const fresh = menuRowOf(current, nodeId);
              if (!fresh) return current;
              const result = addRowButton(current, fresh, t("menu.newButton"), {id: "screen.open", arguments: {}});
              created = result.id;
              return result.document;
            });
            if (created) select([created]);
          }}><Plus className="size-3.5" strokeWidth={1.75} />{t("menu.add")}</Button>
          <Button size="sm" variant="ghost" disabled={!editable} onClick={() => update((current) => {
            const fresh = menuRowOf(current, nodeId);
            return fresh ? layoutRow(current, fresh) : current;
          })}><Rows3 className="size-3.5" strokeWidth={1.75} />{t("menu.space")}</Button>
        </div>
        <p className="text-xs leading-snug text-faint-foreground">{t("menu.hint")}</p>
      </div>
    </Section>
  );
}
