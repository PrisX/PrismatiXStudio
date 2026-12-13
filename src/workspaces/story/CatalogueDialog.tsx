import {useState} from "react";
import {create} from "zustand";
import {Package, Plus, Trash2} from "lucide-react";
import {localeName, useT} from "@/lib/i18n";
import {variables} from "@/lib/i18n/messages/variables";
import {useProject} from "@/lib/project/store";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {IconButton} from "@/components/studio/primitives";
import {TextInput} from "@/components/studio/fields";
import {cn} from "@/lib/utils";
import {pickText, type CatalogueItem} from "@/lib/variables/meta";
import {saveCatalogue, useStoryData} from "@/lib/variables/store";
import {ImagePathField} from "@/workspaces/screens/fields";

// 道具目錄: the items a list can hold, each with an ID (what the list holds,
// `[list.add 背包 "筆記本"]`), a name and a description in each of the game's
// languages, and a picture. Inventory and collection screens show them
// (lib/variables/runtime.ts joins a list's items with this catalogue).

/** Whether the catalogue is open: it lives at the top of the app, so saving it (the project reloads) never closes it. */
const useCatalogueOpen = create<{open: boolean; set(open: boolean): void}>((set) => ({open: false, set: (open) => set({open})}));

/** Opens the catalogue. */
export function CatalogueButton({className}: {className?: string}) {
  const t = useT(variables);
  return (
    <Button size="sm" variant="secondary" className={className} onClick={() => useCatalogueOpen.getState().set(true)} data-testid="open-catalogue">
      <Package className="size-3.5" strokeWidth={1.75} />{t("catalogue.open")}
    </Button>
  );
}

/** Mounted once by the app (App.tsx). */
export function CatalogueHost() {
  const open = useCatalogueOpen((state) => state.open);
  const root = useProject((state) => state.root);
  return open && root ? <CatalogueDialog onClose={() => useCatalogueOpen.getState().set(false)} /> : null;
}

export function CatalogueDialog({onClose}: {onClose(): void}) {
  const t = useT(variables);
  const {items} = useStoryData();
  const locales = useProject((state) => state.locales);
  const [selected, setSelected] = useState(0);
  const [adding, setAdding] = useState("");
  const item = items[selected];
  // Each change is applied to the catalogue as the project holds it when it is written.
  const update = (change: Partial<CatalogueItem>) => {
    if (!item) return;
    const id = item.id;
    void saveCatalogue((current) => current.map((entry) => (entry.id === id ? {...entry, ...change} : entry)));
  };
  const text = (field: "name" | "description", locale: string, value: string) => {
    if (!item) return;
    const id = item.id;
    void saveCatalogue((all) => all.map((entry) => {
      if (entry.id !== id) return entry;
      const current = {...(entry[field] ?? {})};
      if (value.trim()) current[locale] = value.trim();
      else delete current[locale];
      return {...entry, [field]: Object.keys(current).length > 0 ? current : undefined};
    }));
  };
  const add = () => {
    const id = adding.trim();
    if (!id || items.some((entry) => entry.id === id)) return;
    void saveCatalogue((all) => (all.some((entry) => entry.id === id) ? all : [...all, {id, name: {[locales[0] ?? "zh-TW"]: id}}]));
    setSelected(items.length);
    setAdding("");
  };
  const taken = adding.trim() !== "" && items.some((entry) => entry.id === adding.trim());
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="glass-strong border-white/10 bg-popover sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Package className="size-4 text-muted-foreground" strokeWidth={1.75} />{t("catalogue.title")}</DialogTitle>
          <DialogDescription>{t("catalogue.hint")}</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-80 grid-cols-[14rem_minmax(0,1fr)] gap-3">
          <div className="flex min-h-0 flex-col gap-1.5">
            <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto" data-testid="catalogue-items">
              {items.length === 0 && <li className="px-2 py-3 text-sm text-faint-foreground">{t("catalogue.empty")}</li>}
              {items.map((entry, index) => (
                <li key={entry.id}>
                  <button type="button" onClick={() => setSelected(index)}
                    className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm", index === selected ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05]")}>
                    <span className="min-w-0 flex-1 truncate">{pickText(entry.name, locales[0] ?? "zh-TW", entry.id)}</span>
                    {!entry.picture && <span className="text-xs text-faint-foreground">—</span>}
                  </button>
                </li>
              ))}
            </ul>
            <form className="flex items-center gap-1" onSubmit={(event) => {
              event.preventDefault();
              add();
            }}>
              <TextInput value={adding} live onCommit={setAdding} placeholder={t("catalogue.add")} aria-label={t("catalogue.add")}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  add();
                }} />
              <IconButton icon={Plus} label={t("catalogue.add")} disabled={!adding.trim() || taken} onClick={add} />
            </form>
            {taken && <p className="text-sm text-danger">{t("item.idTaken")}</p>}
          </div>
          {item ? (
            <div className="min-w-0 space-y-3" key={item.id}>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">{t("item.id")}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{item.id}</span>
                <IconButton icon={Trash2} label={t("catalogue.remove")} tone="danger" onClick={() => {
                  const id = item.id;
                  void saveCatalogue((all) => all.filter((entry) => entry.id !== id));
                  setSelected(Math.max(0, selected - 1));
                }} />
              </div>
              <div className="space-y-1">
                <span className="block text-sm text-muted-foreground">{t("item.picture")}</span>
                <ImagePathField value={item.picture} onCommit={(picture) => update({picture: picture || undefined})} />
              </div>
              {locales.map((locale) => (
                <div key={locale} className="space-y-1">
                  <span className="block text-sm text-muted-foreground">{locales.length > 1 ? `${t("item.name")} · ${localeName(locale)}` : t("item.name")}</span>
                  <TextInput value={item.name?.[locale] ?? ""} aria-label={`${t("item.name")} ${locale}`} onCommit={(value) => text("name", locale, value)} />
                  <span className="block pt-1 text-sm text-muted-foreground">{locales.length > 1 ? `${t("item.description")} · ${localeName(locale)}` : t("item.description")}</span>
                  <TextInput value={item.description?.[locale] ?? ""} aria-label={`${t("item.description")} ${locale}`} onCommit={(value) => text("description", locale, value)} />
                </div>
              ))}
            </div>
          ) : <div />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
