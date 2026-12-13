import * as React from "react";
import {BookOpenText, FileText, Plus, Trash2, UserRound} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {packMessages} from "@/lib/i18n/messages/packs";
import {fileUrl} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {useProjectStories} from "@/lib/extensions/stories";
import {cn} from "@/lib/utils";
import {packDeclaration} from "@/lib/packs/declarations";
import {
  emptyTips, freshId, itemIds, itemsOfCategory, pickText, readTips, tipsFile, unknownNames, unlockPlaces,
  type Profile, type ProfileFact, type TipsDocument, type TipsEntry, type UnlockPlace,
} from "@/lib/packs/tips";
import {usePackDocument} from "@/lib/packs/use-pack-document";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, SwitchInput, TextInput} from "@/components/studio/fields";
import {Segmented} from "@/components/studio/primitives";
import {IssueLine, TextButton} from "@/components/studio/form-bits";
import {ImagePicker} from "@/workspaces/cast/pickers";
import {TipsScreen} from "@/components/preview/TipsScreen";
import {IncludeNote, LocalizedInput, PackDocumentGate, SourceButton, useGameLocales} from "./fields";
import {usePackEditors} from "./state";

// TIPS and character profiles (prisx/tips): the glossary's categories,
// entries and profiles edited as forms, where the Story unlocks each one,
// and the TIPS screen drawn with the project's own entries.

const declaration = packDeclaration("prisx/tips")!;

type Selection = {kind: "entry" | "profile"; id: string} | null;

/** A picture tips.json names: beside it, or a project path (the pack's resolvePicture). */
export function tipsPicture(path: string | undefined): string | undefined {
  if (!path) return undefined;
  return /^(?:Assets|Content|Characters)\//u.test(path) ? path : `Content/Tips/${path}`;
}

export function TipsEditorDialog() {
  const t = useT(packMessages);
  const state = usePackEditors((store) => store.tips);
  const close = () => usePackEditors.getState().close("tips");
  return (
    <Dialog open={state.open} onOpenChange={(open) => !open && close()}>
      <DialogContent className="glass-strong flex h-[min(86vh,820px)] max-w-[min(94vw,1180px)] flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-[min(94vw,1180px)]" data-testid="tips-editor">
        <DialogHeader className="sr-only">
          <DialogTitle>{t("tips.title")}</DialogTitle>
          <DialogDescription>{tipsFile}</DialogDescription>
        </DialogHeader>
        {state.open && <TipsEditor initial={state.select} onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

function TipsEditor({initial, onClose}: {initial?: string; onClose(): void}) {
  const t = useT(packMessages);
  const locales = useGameLocales();
  const document = usePackDocument(declaration, readTips);
  const [tab, setTab] = React.useState<"edit" | "preview">("edit");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b flex h-11 shrink-0 items-center gap-3 px-4 pr-12">
        <BookOpenText className="size-4 text-muted-foreground" strokeWidth={1.75} />
        <span className="text-sm font-semibold tracking-[-0.01em]">{t("tips.title")}</span>
        <span className="font-mono text-xs text-faint-foreground">{tipsFile}</span>
        {document.state === "ready" && (
          <>
            <Segmented<"edit" | "preview"> value={tab} onChange={setTab} options={[{value: "edit", label: t("tips.tab.edit")}, {value: "preview", label: t("tips.tab.preview")}]} />
            <span className="ml-auto flex items-center gap-2">
              <IncludeNote document={document} folder={declaration.include} />
              <SourceButton path={document.path} onOpen={onClose} />
            </span>
          </>
        )}
      </div>
      <PackDocumentGate document={document} file={tipsFile} folder={declaration.include} initial={() => emptyTips(locales)} icon={BookOpenText}>
        {document.value && (tab === "edit"
          ? <TipsForms value={document.value} write={document.write} initial={initial} onClose={onClose} />
          : <TipsPreview value={document.value} />)}
      </PackDocumentGate>
    </div>
  );
}

/** Where the Story unlocks, reveals and opens what, over every scene. */
function useUnlockPlaces(): UnlockPlace[] {
  const stories = useProjectStories();
  const root = useProject((state) => state.root) ?? "";
  return React.useMemo(() => stories.flatMap((story) => (story.text === null ? [] : unlockPlaces(story.path, story.text)))
    .map((place) => ({...place, path: place.path.startsWith(root) ? place.path : join(root, place.path)})), [stories, root]);
}

function TipsForms({value, write, initial, onClose}: {value: TipsDocument; write(next: TipsDocument): void; initial?: string; onClose(): void}) {
  const t = useT(packMessages);
  const locale = useLocale((state) => state.locale);
  const locales = useGameLocales();
  const places = useUnlockPlaces();
  const initialItem: Selection = initial
    ? (value.entries ?? []).some((entry) => entry.id === initial) ? {kind: "entry", id: initial}
      : (value.profiles ?? []).some((profile) => profile.id === initial) ? {kind: "profile", id: initial} : null
    : null;
  const initialCategory = initialItem?.kind === "entry" ? value.entries!.find((entry) => entry.id === initialItem.id)!.category
    : initialItem?.kind === "profile" ? value.profiles!.find((profile) => profile.id === initialItem.id)!.category ?? "people"
    : value.categories[0]?.id ?? "";
  const [category, setCategory] = React.useState(initialCategory);
  const [selected, setSelected] = React.useState<Selection>(initialItem);
  const items = itemsOfCategory(value, category);
  const unknown = unknownNames(value, places);
  const shownName = (words: unknown) => pickText(words, locales.includes(locale) ? locale : locales[0]!) || "—";

  const addCategory = () => {
    const id = freshId("category", value.categories.map((item) => item.id));
    write({...value, categories: [...value.categories, {id, name: Object.fromEntries(locales.map((code) => [code, t("tips.newCategory")]))}]});
    setCategory(id);
  };
  const addEntry = () => {
    const id = freshId(t("tips.newEntry"), itemIds(value));
    write({...value, entries: [...value.entries ?? [], {id, category, title: {[locales[0]!]: t("tips.newEntry")}, text: {}}]});
    setSelected({kind: "entry", id});
  };
  // A new profile starts from a character of the project that has none yet: its ID, name and first picture.
  const characters = useProject((state) => state.characters);
  const addProfile = () => {
    const character = characters.find((item) => !(value.profiles ?? []).some((profile) => profile.id === item.alias));
    const id = freshId(character?.alias ?? "character", itemIds(value));
    const picture = character?.doc?.expressions.find((expression) => /\.(?:png|jpe?g|webp)$/iu.test(expression.assetPath ?? ""))?.assetPath;
    write({...value, profiles: [...value.profiles ?? [], {id, name: Object.fromEntries(locales.map((code) => [code, character?.displayName ?? t("tips.newProfile")])),
      ...(picture ? {portrait: picture} : {}), ...(category !== "people" ? {category} : {}), facts: []}]});
    setSelected({kind: "profile", id});
  };

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="hairline-r flex w-72 shrink-0 flex-col">
        <div className="flex items-center gap-1 px-3 pt-3 pb-1">
          <span className="flex-1 text-sm font-semibold">{t("tips.categories")}</span>
          <TextButton icon={Plus} onClick={addCategory}>{t("tips.addCategory")}</TextButton>
        </div>
        <div className="flex flex-wrap gap-1 px-3 pb-2" role="tablist">
          {value.categories.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={item.id === category}
              onClick={() => setCategory(item.id)}
              className={cn("h-7 rounded-md px-2.5 text-sm", item.id === category ? "bg-surface-3 text-foreground ring-1 ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground")}>
              {shownName(item.name)} <span className="font-mono text-xs text-faint-foreground">{itemsOfCategory(value, item.id).length}</span>
            </button>
          ))}
        </div>
        <div className="hairline-t min-h-0 flex-1 overflow-auto p-2">
          {items.length === 0 && <p className="px-2 py-3 text-sm text-faint-foreground">{t("tips.empty")}</p>}
          {items.map((item) => {
            const id = item.kind === "entry" ? item.entry.id : item.profile.id;
            const name = item.kind === "entry" ? item.entry.title : item.profile.name;
            const current = selected?.kind === item.kind && selected.id === id;
            const unlocked = places.some((place) => place.id === id && place.command !== "tips.open");
            return (
              <button key={`${item.kind}:${id}`} type="button" onClick={() => setSelected({kind: item.kind, id})}
                className={cn("flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm", current ? "bg-surface-3 text-foreground ring-1 ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}>
                {item.kind === "profile" ? <UserRound className="size-3.5 shrink-0" strokeWidth={1.75} /> : <FileText className="size-3.5 shrink-0" strokeWidth={1.75} />}
                <span className="min-w-0 flex-1 truncate">{shownName(name)}</span>
                {!unlocked && <span className="size-1.5 shrink-0 rounded-full bg-faint-foreground" title={t("tips.notUnlocked")} />}
              </button>
            );
          })}
        </div>
        <div className="hairline-t flex gap-1 p-2">
          <TextButton icon={Plus} onClick={addEntry}>{t("tips.addEntry")}</TextButton>
          <TextButton icon={Plus} onClick={addProfile}>{t("tips.addProfile")}</TextButton>
        </div>
      </aside>
      <section className="min-w-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-2xl space-y-4 px-6 py-5">
          {unknown.length > 0 && (
            <div className="space-y-1">
              {unknown.map((place, index) => (
                <button key={index} type="button" className="block text-left" onClick={() => {
                  onClose();
                  useNav.getState().show({workspace: "story", path: place.path, line: place.line});
                }}>
                  <IssueLine level="error">{t("tips.unknown", {id: place.fact ? `${place.id}.${place.fact}` : place.id})} · {useProject.getState().rel(place.path)}:{place.line}</IssueLine>
                </button>
              ))}
            </div>
          )}
          <CategoryHeader value={value} write={write} category={category} onDeleted={() => setCategory(value.categories.find((item) => item.id !== category)?.id ?? "")} />
          {selected?.kind === "entry" && value.entries?.some((entry) => entry.id === selected.id) && (
            <EntryForm key={`entry:${selected.id}`} value={value} write={write} id={selected.id} places={places} onRenamed={(id) => setSelected({kind: "entry", id})}
              onDeleted={() => setSelected(null)} onReveal={onClose} />
          )}
          {selected?.kind === "profile" && value.profiles?.some((profile) => profile.id === selected.id) && (
            <ProfileForm key={`profile:${selected.id}`} value={value} write={write} id={selected.id} places={places} onRenamed={(id) => setSelected({kind: "profile", id})}
              onDeleted={() => setSelected(null)} onReveal={onClose} />
          )}
          {!selected && <p className="py-10 text-center text-sm text-faint-foreground">{t("tips.pick")}</p>}
        </div>
      </section>
    </div>
  );
}

function CategoryHeader({value, write, category, onDeleted}: {value: TipsDocument; write(next: TipsDocument): void; category: string; onDeleted(): void}) {
  const t = useT(packMessages);
  const current = value.categories.find((item) => item.id === category);
  if (!current) return null;
  const used = itemsOfCategory(value, category).length > 0;
  return (
    <div className="card space-y-2 rounded-lg p-3">
      <Field label={t("tips.categories")}>
        <LocalizedInput label={t("tips.categories")} value={current.name}
          onCommit={(name) => write({...value, categories: value.categories.map((item) => (item.id === category ? {...item, name} : item))})} />
      </Field>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-faint-foreground">{current.id}</span>
        {!used && value.categories.length > 1 && (
          <TextButton icon={Trash2} tone="danger" className="ml-auto" onClick={() => {
            write({...value, categories: value.categories.filter((item) => item.id !== category)});
            onDeleted();
          }}>{t("tips.deleteCategory")}</TextButton>
        )}
      </div>
    </div>
  );
}

/** The item's ID: renamed only to one not taken; the Story lines that use the old one are counted. */
function IdField({value, id, places, onRename}: {value: TipsDocument; id: string; places: readonly UnlockPlace[]; onRename(next: string): void}) {
  const t = useT(packMessages);
  const [error, setError] = React.useState<string | null>(null);
  const [renamedFrom, setRenamedFrom] = React.useState<string | null>(null);
  const stale = renamedFrom ? places.filter((place) => place.id === renamedFrom).length : 0;
  return (
    <Field label={t("tips.field.id")} hint={t("tips.field.id.hint")}>
      <TextInput mono value={id} onCommit={(next) => {
        const clean = next.trim();
        if (clean === "" || clean === id) return;
        if (itemIds(value).includes(clean) || /[\s[\]=]/u.test(clean)) {
          setError(t("tips.duplicateId"));
          return;
        }
        setError(null);
        setRenamedFrom(id);
        onRename(clean);
      }} />
      {error && <IssueLine level="error">{error}</IssueLine>}
      {stale > 0 && <IssueLine level="warning">{t("tips.idUsed", {count: stale, id: renamedFrom!})}</IssueLine>}
    </Field>
  );
}

function PlacesList({places, onReveal}: {places: readonly UnlockPlace[]; onReveal(): void}) {
  const t = useT(packMessages);
  const rel = useProject((state) => state.rel);
  if (places.length === 0) return <p className="text-sm text-warning">{t("tips.notUnlocked")}</p>;
  return (
    <ul className="space-y-0.5">
      {places.map((place, index) => (
        <li key={index}>
          <button type="button" className="text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => {
            onReveal();
            useNav.getState().show({workspace: "story", path: place.path, line: place.line});
          }}>
            <span className="font-mono text-xs text-faint-foreground">[{place.command}]</span> {t("tips.unlockedAt", {file: rel(place.path), line: place.line})}
          </button>
        </li>
      ))}
    </ul>
  );
}

function EntryForm({value, write, id, places, onRenamed, onDeleted, onReveal}: {
  value: TipsDocument; write(next: TipsDocument): void; id: string; places: readonly UnlockPlace[];
  onRenamed(id: string): void; onDeleted(): void; onReveal(): void;
}) {
  const t = useT(packMessages);
  const locale = useLocale((state) => state.locale);
  const locales = useGameLocales();
  const entry = value.entries!.find((item) => item.id === id)!;
  const set = (change: Partial<TipsEntry>) => write({...value, entries: value.entries!.map((item) => (item.id === id ? {...item, ...change} : item))});
  const picture = tipsPicture(entry.picture);
  const root = useProject((state) => state.root) ?? "";
  return (
    <div className="card space-y-3 rounded-lg p-4" data-testid="tips-entry-form">
      <div className="flex items-center gap-2">
        <FileText className="size-4 text-muted-foreground" strokeWidth={1.75} />
        <span className="text-base font-semibold">{pickText(entry.title, locales.includes(locale) ? locale : locales[0]!) || id}</span>
        <span className="text-sm text-faint-foreground">{t("tips.kind.entry")}</span>
        <TextButton icon={Trash2} tone="danger" className="ml-auto" onClick={() => {
          write({...value, entries: value.entries!.filter((item) => item.id !== id)});
          onDeleted();
        }}>{t("tips.delete")}</TextButton>
      </div>
      <IdField value={value} id={id} places={places} onRename={(next) => {
        set({id: next});
        onRenamed(next);
      }} />
      <Field label={t("tips.field.category")}>
        <Picker value={entry.category} onCommit={(category) => category && set({category})}
          options={value.categories.map((item) => ({value: item.id, label: pickText(item.name, locale) || item.id, detail: item.id}))} />
      </Field>
      <Field label={t("tips.field.title")} stacked>
        <LocalizedInput label={t("tips.field.title")} value={entry.title} onCommit={(title) => set({title})} />
      </Field>
      <Field label={t("tips.field.text")} stacked>
        <LocalizedInput label={t("tips.field.text")} multiline value={entry.text} onCommit={(text) => set({text})} />
      </Field>
      <Field label={t("tips.field.picture")} stacked>
        <div className="flex items-start gap-3">
          <ImagePicker value={picture} onCommit={(next) => set({picture: next ? (next.startsWith("Content/Tips/") ? next.slice("Content/Tips/".length) : next) : undefined})} className="flex-1" />
          {picture && <img src={fileUrl(join(root, picture))} alt="" className="h-16 w-28 rounded border border-edge object-cover" />}
        </div>
      </Field>
      <Field label={t("tips.inStory")} stacked>
        <PlacesList places={places.filter((place) => place.id === id && place.command === "tips.unlock")} onReveal={onReveal} />
      </Field>
    </div>
  );
}

function ProfileForm({value, write, id, places, onRenamed, onDeleted, onReveal}: {
  value: TipsDocument; write(next: TipsDocument): void; id: string; places: readonly UnlockPlace[];
  onRenamed(id: string): void; onDeleted(): void; onReveal(): void;
}) {
  const t = useT(packMessages);
  const locale = useLocale((state) => state.locale);
  const locales = useGameLocales();
  const rel = useProject((state) => state.rel);
  const profile = value.profiles!.find((item) => item.id === id)!;
  const set = (change: Partial<Profile>) => write({...value, profiles: value.profiles!.map((item) => (item.id === id ? {...item, ...change} : item))});
  const setFact = (index: number, change: Partial<ProfileFact>) => set({facts: profile.facts.map((fact, at) => (at === index ? {...fact, ...change} : fact))});
  const reveals = places.filter((place) => place.command === "profile.reveal" && place.id === id);
  const root = useProject((state) => state.root) ?? "";
  const portrait = tipsPicture(profile.portrait);
  return (
    <div className="card space-y-3 rounded-lg p-4" data-testid="tips-profile-form">
      <div className="flex items-center gap-2">
        <UserRound className="size-4 text-muted-foreground" strokeWidth={1.75} />
        <span className="text-base font-semibold">{pickText(profile.name, locales.includes(locale) ? locale : locales[0]!) || id}</span>
        <span className="text-sm text-faint-foreground">{t("tips.kind.profile")}</span>
        <TextButton icon={Trash2} tone="danger" className="ml-auto" onClick={() => {
          write({...value, profiles: value.profiles!.filter((item) => item.id !== id)});
          onDeleted();
        }}>{t("tips.delete")}</TextButton>
      </div>
      <IdField value={value} id={id} places={places} onRename={(next) => {
        set({id: next});
        onRenamed(next);
      }} />
      <Field label={t("tips.field.category")}>
        <Picker value={profile.category ?? "people"} onCommit={(category) => category && set({category: category === "people" ? undefined : category})}
          options={value.categories.map((item) => ({value: item.id, label: pickText(item.name, locale) || item.id, detail: item.id}))} />
      </Field>
      <Field label={t("tips.field.name")} stacked>
        <LocalizedInput label={t("tips.field.name")} value={profile.name} onCommit={(name) => set({name})} />
      </Field>
      <Field label={t("tips.field.caption")} stacked>
        <LocalizedInput label={t("tips.field.caption")} value={profile.caption} onCommit={(caption) => set({caption})} />
      </Field>
      <Field label={t("tips.field.portrait")} stacked>
        <div className="flex items-start gap-3">
          <ImagePicker value={portrait} onCommit={(next) => set({portrait: next ? (next.startsWith("Content/Tips/") ? next.slice("Content/Tips/".length) : next) : undefined})} className="flex-1" />
          {portrait && <img src={fileUrl(join(root, portrait))} alt="" className="h-24 w-16 rounded border border-edge object-contain" />}
        </div>
      </Field>
      <Field label={t("tips.inStory")} stacked>
        <PlacesList places={reveals.filter((place) => place.fact === undefined)} onReveal={onReveal} />
      </Field>
      <div className="space-y-2">
        <div className="flex items-center">
          <span className="flex-1 text-sm font-semibold">{t("tips.facts")}</span>
          <TextButton icon={Plus} onClick={() => set({facts: [...profile.facts, {id: freshId("fact", profile.facts.map((fact) => fact.id)), label: {}, text: {}}]})}>{t("tips.addFact")}</TextButton>
        </div>
        {profile.facts.map((fact, index) => {
          const at = reveals.filter((place) => place.fact === fact.id);
          return (
            <div key={index} className="rounded-md border border-edge p-3 space-y-2" data-testid="tips-fact">
              <div className="flex items-center gap-2">
                <TextInput mono className="w-40" value={fact.id} aria-label={t("tips.field.id")}
                  onCommit={(next) => next.trim() && !profile.facts.some((other, at2) => at2 !== index && other.id === next.trim()) && setFact(index, {id: next.trim()})} />
                <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                  {fact.open ? t("tips.factOpen") : at.length > 0 ? t("tips.factAt", {file: rel(at[0]!.path), line: at[0]!.line}) : <span className="text-warning">{t("tips.factNever")}</span>}
                </span>
                <TextButton icon={Trash2} tone="danger" aria-label={t("tips.delete")} title={t("tips.delete")}
                  onClick={() => set({facts: profile.facts.filter((_, at2) => at2 !== index)})} />
              </div>
              <Field label={t("tips.fact.label")}>
                <LocalizedInput label={t("tips.fact.label")} value={fact.label} onCommit={(label) => setFact(index, {label})} />
              </Field>
              <Field label={t("tips.fact.text")}>
                <LocalizedInput label={t("tips.fact.text")} multiline value={fact.text} onCommit={(text) => setFact(index, {text})} />
              </Field>
              <Field label={t("tips.fact.open")} hint={t("tips.fact.open.hint")}>
                <SwitchInput value={fact.open === true} onCommit={(open) => setFact(index, {open: open ? true : undefined})} />
              </Field>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TipsPreview({value}: {value: TipsDocument}) {
  const t = useT(packMessages);
  const locales = useGameLocales();
  const [language, setLanguage] = React.useState(locales[0]!);
  const root = useProject((state) => state.root) ?? "";
  // The game behind the screen: its first background picture, as the Player shows the screen over the scene.
  const background = useProject((state) => state.files.find((file) => file.kind === "file" && file.path.startsWith(`${root}/Assets/Backgrounds/`) && /\.(?:png|jpe?g|webp)$/iu.test(file.path))?.path);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground">{t("lang.label")}</span>
        <Segmented value={language} onChange={setLanguage} options={locales.map((code) => ({value: code, label: code}))} />
        <span className="ml-auto text-sm text-faint-foreground">{t("tips.preview.locked")}</span>
      </div>
      <TipsScreen value={value} language={language} pictureUrl={(path) => fileUrl(join(root, tipsPicture(path)!))} emptyText={t("tips.empty")}
        {...(background ? {background: fileUrl(background)} : {})} />
    </div>
  );
}
