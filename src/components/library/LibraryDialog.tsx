import {useEffect, useMemo, useState} from "react";
import {common as commonMessages} from "@/lib/i18n/messages/common";
import {t as translateNow} from "@/lib/i18n";
import {Dialog as DialogPrimitive} from "radix-ui";
import {
  ArrowRightLeft, BookOpenText, Clapperboard, Component, Film, GalleryHorizontalEnd, History, LayoutTemplate, Library, Loader2, MessageSquareText,
  Plus, Save, ScrollText, Settings2, Sparkles, Undo2, X, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {library as messages} from "@/lib/i18n/messages/library";
import {useProject} from "@/lib/project/store";
import {useScreenEditor} from "@/lib/screens/editor";
import {categories, libraryItems, type Category, type LibraryContext, type LibraryItem} from "@/lib/library/catalog";
import {styleIds, styleInfo, type StyleId} from "@/lib/library/styles";
import {Button} from "@/components/ui/button";
import {Pill, SearchInput, Segmented} from "@/components/studio/primitives";
import {useProjectFont} from "@/workspaces/screens/render";
import {useLibrary} from "./store";
import {addLibraryItem, blocked, currentContext, previewPlan} from "./apply";
import {LibraryThumbnail} from "./LibraryThumbnail";

// 範本庫: everything ready-made, grouped by what it is, searchable in either
// language, each drawn live from the document it adds. Choosing an item
// shows what adding it does to this project; Add does it as one undo step.

const icons: Record<Category, LucideIcon> = {
  sets: Library, title: LayoutTemplate, hud: MessageSquareText, save: Save, settings: Settings2, backlog: History,
  gallery: GalleryHorizontalEnd, credits: ScrollText, chapter: BookOpenText, splash: Sparkles, pieces: Component,
  transitions: ArrowRightLeft, story: Film,
};

const screenCategories: Category[] = ["sets", "title", "hud", "save", "settings", "backlog", "gallery", "credits", "chapter", "splash"];

const swatch: Record<StyleId, string> = Object.fromEntries(styleIds.map((id) => [id, styleInfo[id].swatch])) as Record<StyleId, string>;

function matches(item: LibraryItem, query: string): boolean {
  if (!query) return true;
  const haystack = `${item.name.zh} ${item.name.en} ${item.description.zh} ${item.description.en} ${item.tags.join(" ")} ${item.id}`.toLowerCase();
  return query.toLowerCase().split(/\s+/u).filter(Boolean).every((word) => haystack.includes(word));
}

export default function LibraryDialog() {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const {open, category, style, query, scope, nonce, close, setCategory, setStyle, setQuery} = useLibrary();
  const manifest = useProject((state) => state.manifest);
  const characters = useProject((state) => state.characters);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fontPath = (manifest?.assets ?? []).find((asset) => asset.kind === "font")?.source;
  const themeFont = useProjectFont(fontPath);
  // A fresh context when the project changes shape (resolution, language, name, characters).
  const context = useMemo<LibraryContext | null>(() => currentContext(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [manifest?.resolution?.width, manifest?.resolution?.height, manifest?.defaultLocale, manifest?.name, characters, open]);

  useEffect(() => setSelected(null), [nonce]);

  const visible = useMemo(() => libraryItems.filter((item) => (!style || !item.style || item.style === style) && matches(item, query)), [style, query]);
  const counts = useMemo(() => {
    const map = new Map<Category, number>();
    for (const item of visible) map.set(item.category, (map.get(item.category) ?? 0) + 1);
    return map;
  }, [visible]);
  const shown = useMemo(() => visible.filter((item) => !category || item.category === category), [visible, category]);
  const current = shown.find((item) => item.id === selected) ?? null;
  const name = (item: LibraryItem) => (locale === "en" ? item.name.en : item.name.zh);

  const add = async (item: LibraryItem) => {
    setBusy(item.id);
    const ok = await addLibraryItem(item, {scope});
    setBusy(null);
    if (ok && item.kind !== "screens") close();
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(value) => (value ? undefined : close())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="glass-strong fixed top-1/2 left-1/2 z-50 flex h-[min(51.25rem,92vh)] w-[min(80rem,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-white/[0.08] shadow-float outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.98] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98]"
        >
          <header className="hairline-b flex h-14 shrink-0 items-center gap-3 px-4">
            <Library className="size-4 text-muted-foreground" strokeWidth={1.75} />
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-base leading-5 font-semibold tracking-[-0.02em] text-foreground">{t("title")}</DialogPrimitive.Title>
              <p className="truncate text-xs text-faint-foreground">{t("subtitle")}</p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <SearchInput value={query} onChange={setQuery} placeholder={t("search")} autoFocus className="w-64" />
              <Segmented<StyleId | "all">
                value={style ?? "all"}
                onChange={(value) => setStyle(value === "all" ? null : value)}
                options={[
                  {value: "all", label: t("style.all")},
                  ...styleIds.map((id) => ({value: id, label: (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2.5 rounded-full border border-white/20" style={{background: swatch[id]}} />
                      {locale === "en" ? styleLabel[id].en : styleLabel[id].zh}
                    </span>
                  )})),
                ]}
              />
              <DialogPrimitive.Close aria-label={translateNow(commonMessages, "window.close")} className="ml-1 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
                <X className="size-4" />
              </DialogPrimitive.Close>
            </div>
          </header>

          <div className="flex min-h-0 flex-1">
            <nav className="flex w-52 border-r border-edge shrink-0 flex-col gap-0.5 overflow-y-auto p-2" aria-label={t("title")}>
              <CategoryButton icon={Library} label={t("all")} count={visible.length} active={category === null} onClick={() => setCategory(null)} />
              <GroupLabel>{t("group.screens")}</GroupLabel>
              {screenCategories.map((id) => (
                <CategoryButton key={id} help={`library-${id}`} icon={icons[id]} label={t(`cat.${id}`)} count={counts.get(id) ?? 0} active={category === id} onClick={() => setCategory(id)} />
              ))}
              <GroupLabel>{t("group.parts")}</GroupLabel>
              {categories.filter((id) => !screenCategories.includes(id)).map((id) => (
                <CategoryButton key={id} help={`library-${id}`} icon={icons[id]} label={t(`cat.${id}`)} count={counts.get(id) ?? 0} active={category === id} onClick={() => setCategory(id)} />
              ))}
            </nav>

            <div className="min-w-0 flex-1 overflow-y-auto p-4">
              {!context ? (
                <Empty icon={Library} title={t("noProject")} />
              ) : shown.length === 0 ? (
                <Empty icon={Library} title={t("empty")} hint={t("empty.hint")} />
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(14.5rem,1fr))] gap-3">
                  {shown.map((item) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      context={context}
                      themeFont={themeFont}
                      label={name(item)}
                      kind={t(`kind.${item.kind}`)}
                      selected={item.id === selected}
                      busy={busy === item.id}
                      onSelect={() => setSelected(item.id)}
                      onAdd={() => void add(item)}
                      addLabel={t("add")}
                    />
                  ))}
                </div>
              )}
            </div>

            {current && context && (
              <Detail
                key={current.id}
                item={current}
                context={context}
                themeFont={themeFont}
                busy={busy === current.id}
                onAdd={() => void add(current)}
              />
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

const styleLabel: Record<StyleId, {zh: string; en: string}> = Object.fromEntries(styleIds.map((id) => [id, styleInfo[id].name])) as Record<StyleId, {zh: string; en: string}>;

function GroupLabel({children}: {children: React.ReactNode}) {
  return <div className="mt-3 mb-1 px-2 text-xs font-semibold text-faint-foreground">{children}</div>;
}

function CategoryButton({icon: Icon, label, count, active, onClick, help}: {icon: LucideIcon; label: string; count: number; active: boolean; onClick(): void; help?: string}) {
  return (
    <button
      type="button"
      data-help={help}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-150",
        active ? "bg-white/[0.08] font-medium text-foreground" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
        count === 0 && !active && "opacity-45",
      )}
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="font-mono text-xs tabular-nums text-faint-foreground">{count}</span>
    </button>
  );
}

function Empty({icon: Icon, title, hint}: {icon: LucideIcon; title: string; hint?: string}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
      <Icon className="mb-1 size-6 text-faint-foreground" strokeWidth={1.5} />
      <p className="text-sm text-foreground">{title}</p>
      {hint && <p className="text-xs text-faint-foreground">{hint}</p>}
    </div>
  );
}

function ItemCard({item, context, themeFont, label, kind, selected, busy, onSelect, onAdd, addLabel}: {
  item: LibraryItem; context: LibraryContext; themeFont?: string; label: string; kind: string; selected: boolean; busy: boolean;
  onSelect(): void; onAdd(): void; addLabel: string;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onDoubleClick={onAdd}
      onKeyDown={(event) => {
        if (event.key === "Enter") onAdd();
        else if (event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "group card relative flex cursor-pointer flex-col overflow-hidden rounded-lg text-left outline-none transition-[border-color,box-shadow] duration-150 hover:border-edge-hover focus-visible:border-blue",
        selected && "border-blue! shadow-[0_0_0_1px_var(--blue)]",
      )}
    >
      <LibraryThumbnail item={item} context={context} themeFont={themeFont} />
      <div className="flex min-h-12 items-center gap-2 border-t border-edge px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm leading-5 font-medium tracking-[-0.01em] text-foreground">{label}</div>
          <div className="flex items-center gap-1.5 text-xs text-faint-foreground">
            {item.style && <span className="size-2 shrink-0 rounded-full border border-white/20" style={{background: swatch[item.style]}} />}
            <span className="truncate">{kind}</span>
          </div>
        </div>
        <button
          type="button"
          aria-label={`${addLabel} ${label}`}
          onClick={(event) => {
            event.stopPropagation();
            onAdd();
          }}
          className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-edge-strong bg-surface px-2 text-sm text-muted-foreground opacity-0 transition-[opacity,color,border-color] duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 hover:border-edge-hover hover:text-foreground focus-visible:opacity-100"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" strokeWidth={2} />}
          {addLabel}
        </button>
      </div>
    </div>
  );
}

function Detail({item, context, themeFont, busy, onAdd}: {item: LibraryItem; context: LibraryContext; themeFont?: string; busy: boolean; onAdd(): void}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const revision = useProject((state) => state.revision);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => previewPlan(item), [item, revision]);
  const reason = blocked(item);
  const steps: string[] = [];
  if (plan) {
    for (const screen of plan.screens) {
      const file = screen.tsxPath.replace(/^Content\/UI\//u, "");
      steps.push(!screen.route ? t("plan.screen", {file})
        : screen.replaced ? t("plan.route", {route: screen.route, file, before: screen.replaced.replace(/^Content\/UI\//u, "")})
          : t("plan.routeNew", {route: screen.route, file}));
    }
    if (item.id.startsWith("splash-")) steps.push(t("plan.splash"));
    if (plan.assets.length > 0) steps.push(t("plan.assets", {n: plan.assets.length}));
    const plain = item.plan(context);
    const keys = Object.keys(plain.settings?.set ?? {});
    if (keys.length > 0) steps.push(t("plan.settings", {keys: keys.join(", ")}));
    if (plan.screens.some((screen) => JSON.stringify(screen.doc).includes("\"ConfirmDialog\""))) steps.push(t("plan.confirmations"));
    if (plan.snippet) steps.push(t("plan.snippet", {n: plan.snippet(() => "").lines.length}));
    if (plan.piece) {
      const open = useScreenEditor.getState().path;
      if (open) steps.push(t("plan.piece", {screen: open.split("/").pop()!.replace(/\.(studio\.json|tsx)$/u, "")}));
    }
  }
  return (
    <aside className="flex w-[22.5rem] border-l border-edge shrink-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="p-4 pb-0">
        <div className="overflow-hidden rounded-lg border border-edge">
          <LibraryThumbnail item={item} context={context} themeFont={themeFont} />
        </div>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div>
          <h3 className="text-base leading-5 font-semibold tracking-[-0.02em] text-foreground">{locale === "en" ? item.name.en : item.name.zh}</h3>
          <div className="mt-1.5 flex flex-wrap gap-1">
            <Pill>{t(`cat.${item.category}`)}</Pill>
            {item.style && (
              <Pill>
                <span className="size-2 rounded-full border border-white/20" style={{background: swatch[item.style]}} />
                {locale === "en" ? styleLabel[item.style].en : styleLabel[item.style].zh}
              </Pill>
            )}
          </div>
        </div>
        <p className="text-sm leading-5 text-muted-foreground">{locale === "en" ? item.description.en : item.description.zh}</p>
        {steps.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-semibold text-faint-foreground">{t("plan.title")}</div>
            <ul className="space-y-1">
              {steps.map((step, index) => (
                <li key={index} className="flex gap-2 text-sm leading-[1.125rem] text-muted-foreground">
                  <span className="mt-[0.4375rem] size-1 shrink-0 rounded-full bg-faint-foreground" />
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-faint-foreground"><Undo2 className="size-3" />{t("plan.undo")}</p>
          </div>
        )}
      </div>
      </div>
      <div className="hairline-t flex shrink-0 flex-col gap-2 p-4">
        {reason && <p className="rounded-md border border-warning/25 bg-warning/10 px-2.5 py-2 text-sm text-warning">{reason}</p>}
        <Button onClick={onAdd} disabled={busy || reason !== null} className="w-full">
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : item.kind === "snippet" ? <Clapperboard className="size-3.5" /> : item.kind === "piece" ? <Component className="size-3.5" /> : <Plus className="size-3.5" />}
          {busy ? t("adding") : `${t(`kind.${item.kind}`)}`}
        </Button>
        <p className="text-center font-mono text-xs text-faint-foreground">{item.id}</p>
      </div>
    </aside>
  );
}
