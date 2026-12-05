import {useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {
  BookMarked, ClipboardCopy, Copy, Expand, FileText, FolderInput, FolderSearch, Grid2x2, Hash, MessageSquareText, Minimize2, Pause, Pencil, Play,
  Plus, Repeat, RotateCcw, Settings2, Shrink, Trash2, UserRound, X,
} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {fileUrl} from "@/lib/host/bridge";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import type {AssetCategory} from "@/lib/story/catalog";
import {catalogKinds, categoriesForKind, isStoryCategory, libraryCategories, storyCategories, type LibraryCategory} from "@/lib/assets/classify";
import {cachedPeaks, loadPeaks, usePreviewPlayer} from "@/lib/assets/audio";
import {aspectLabel, formatBytes, formatClock, formatDate, formatSeconds} from "@/lib/assets/format";
import {includedBy, type FolderNode, type LibraryEntry} from "@/lib/assets/library";
import {useMediaMeta} from "@/lib/assets/meta";
import {storySnippet} from "@/lib/assets/names";
import {useAssetTags} from "@/lib/assets/tags";
import type {Usage} from "@/lib/assets/usage";
import {OpenExternalButton} from "@/components/studio/open-external";
import {Field, Picker, TextInput} from "@/components/studio/fields";
import {EmptyState, IconButton, PanelBody, PanelHeader, Pill, Section} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {CategoryGlyph, FolderGlyph, PortraitPicture, specimenText, Thumb, useProjectFont, WaveBars} from "./bits";
import {
  addStoryRoot, addToCatalog, addTag, categoryFolder, changeCategory, copyText, moveKeys, removeFromCatalog, requestDelete, resetCategory, revealKey,
  snippetFor, toggleInclude, updateCatalogEntry, useAssetDialogs,
} from "./actions";
import {useAssetsModel, type AssetsModel} from "./data";
import {ExtensionInspectors} from "./ExtensionInspectors";
import {LoopEditor} from "@/components/studio/LoopEditor";
import {folderKey, folderOfKey, isFolderKey, useAssetsUi} from "./state";

// Previews ---------------------------------------------------------------------

function ImagePreview({entry}: {entry: LibraryEntry}) {
  const t = useT(messages);
  const meta = useMediaMeta(entry.path, entry.mtime);
  const [actual, setActual] = useState(false);
  const [checker, setChecker] = useState(true);
  useEffect(() => setActual(false), [entry.path]);
  return (
    <div className="space-y-1.5">
      <div className={cn("well relative h-56 overflow-auto rounded-md", checker && "checker")}>
        <div className={cn("flex min-h-full min-w-full items-center justify-center", actual ? "w-max p-2" : "h-full p-2")}>
          <img
            src={fileUrl(entry.path, entry.mtime)}
            alt={entry.name}
            decoding="async"
            draggable={false}
            onClick={() => setActual((value) => !value)}
            className={cn(actual ? "max-w-none cursor-zoom-out" : "max-h-full max-w-full cursor-zoom-in object-contain")}
            style={{imageRendering: actual ? "pixelated" : undefined}}
          />
        </div>
      </div>
      <div className="flex items-center gap-1">
        <span className="flex-1 font-mono text-xs text-faint-foreground tabular-nums">
          {meta?.width && meta.height ? `${meta.width} × ${meta.height} · ${aspectLabel(meta.width, meta.height)}` : ""}
        </span>
        <IconButton icon={Grid2x2} label={t("preview.checker")} active={checker} onClick={() => setChecker(!checker)} />
        <IconButton icon={actual ? Shrink : Expand} label={actual ? t("preview.fit") : t("preview.actual")} onClick={() => setActual(!actual)} />
      </div>
    </div>
  );
}

function AudioPreview({entry}: {entry: LibraryEntry}) {
  const t = useT(messages);
  const meta = useMediaMeta(entry.path, entry.mtime);
  const [peaks, setPeaks] = useState<Float32Array | null>(() => cachedPeaks(entry.path, entry.mtime) ?? null);
  const [failed, setFailed] = useState(false);
  const player = usePreviewPlayer();
  const current = player.path === entry.path;
  useEffect(() => {
    let alive = true;
    setFailed(false);
    setPeaks(cachedPeaks(entry.path, entry.mtime) ?? null);
    void loadPeaks(entry.path, entry.mtime).then((value) => {
      if (!alive) return;
      if (value) setPeaks(value);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [entry.path, entry.mtime]);
  const duration = (current && player.duration) || meta?.duration || 0;
  const progress = current && duration > 0 ? player.time / duration : 0;
  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    if (!current) player.play(entry.path, entry.mtime);
    const target = fraction * (duration || 0);
    // The element needs its metadata before it can seek.
    setTimeout(() => usePreviewPlayer.getState().seek(target), current ? 0 : 120);
  };
  return (
    <div className="space-y-2">
      <div className="well relative h-28 cursor-pointer overflow-hidden rounded-md px-2 py-3" onClick={seek} role="slider" aria-label={t("preview.seek")} aria-valuenow={Math.round(progress * 100)}>
        {peaks ? <WaveBars peaks={peaks} bars={96} progress={current ? progress : undefined} /> : (
          <div className="flex h-full items-center justify-center text-xs text-faint-foreground">{failed ? t("preview.audioFailed") : t("preview.decoding")}</div>
        )}
        {current && duration > 0 && <span className="pointer-events-none absolute inset-y-0 w-px bg-foreground/70" style={{left: `${progress * 100}%`}} />}
      </div>
      <div className="flex items-center gap-1.5">
        <Button size="icon-sm" className="size-8 rounded-full" onClick={() => player.toggle(entry.path, entry.mtime)} aria-label={current && player.playing ? t("preview.pause") : t("action.play")}>
          {current && player.playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </Button>
        <IconButton icon={Repeat} label={t("preview.loop")} active={player.loop} onClick={() => player.setLoop(!player.loop)} />
        <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">
          {current ? formatClock(player.time) : "0:00"} / {formatSeconds(duration || undefined)}
        </span>
      </div>
    </div>
  );
}

function VideoPreview({entry}: {entry: LibraryEntry}) {
  const t = useT(messages);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [entry.path]);
  if (failed || /\.(wmv|avi|mpg|mpeg|mkv)$/iu.test(entry.name)) {
    return (
      <div className="well flex h-40 flex-col items-center justify-center gap-2 rounded-md px-4 text-center">
        <p className="text-sm leading-relaxed text-muted-foreground">{t("preview.videoUnsupported")}</p>
        <OpenExternalButton path={entry.path} />
      </div>
    );
  }
  return <video key={entry.path} src={fileUrl(entry.path, entry.mtime)} controls playsInline onError={() => setFailed(true)} className="well max-h-64 w-full rounded-md bg-black" />;
}

function FontPreview({entry}: {entry: LibraryEntry}) {
  const family = useProjectFont(entry.path, entry.mtime);
  const meta = useMediaMeta(entry.path, entry.mtime);
  const locale = useProject((state) => state.manifest?.defaultLocale);
  const sample = specimenText(locale);
  return (
    <div className="well space-y-2 overflow-hidden rounded-md p-3" style={{fontFamily: family ? `"${family}"` : undefined}}>
      {meta?.family && <p className="font-sans text-xs text-faint-foreground">{meta.fullName ?? meta.family}</p>}
      <p className="text-4xl leading-tight text-foreground">{sample.short}</p>
      <p className="text-xl leading-snug text-foreground">{sample.line}</p>
      <p className="text-sm leading-snug text-muted-foreground">{sample.line}</p>
      <p className="text-sm text-muted-foreground">ABCDEFGHIJKLM abcdefghijklm 0123456789 !?「」…</p>
    </div>
  );
}

function Preview({entry, model}: {entry: LibraryEntry; model: AssetsModel}) {
  if (entry.kind === "image") return <ImagePreview entry={entry} />;
  if (entry.kind === "audio") return <AudioPreview entry={entry} />;
  if (entry.kind === "video") return <VideoPreview entry={entry} />;
  if (entry.kind === "font") return <FontPreview entry={entry} />;
  const portrait = entry.kind === "portrait" ? model.portraits.get(entry.rel) : undefined;
  if (portrait) {
    return <div className="well checker flex h-64 items-center justify-center overflow-hidden rounded-md p-2"><PortraitPicture info={portrait} /></div>;
  }
  return <div className="well flex h-32 items-center justify-center rounded-md"><Thumb entry={entry} size={140} /></div>;
}

// Usages -----------------------------------------------------------------------

function UsageRow({usage, root}: {usage: Usage; root: string}) {
  const t = useT(messages);
  const rel = (path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);
  const row = (icon: ReactNode, label: ReactNode, detail: ReactNode, onClick: () => void, title?: string) => (
    <button type="button" onClick={onClick} title={title} className="flex w-full min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-white/[0.05]">
      {icon}
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-faint-foreground">{detail}</span>
    </button>
  );
  switch (usage.type) {
    case "story": {
      const name = rel(usage.ref.file).split("/").pop();
      return row(<MessageSquareText className="size-3 shrink-0 text-cat-text" />, `${name}:${usage.ref.line}`, usage.ref.text,
        () => useNav.getState().show({workspace: "story", path: usage.ref.file, line: usage.ref.line}), rel(usage.ref.file));
    }
    case "character":
      return row(<UserRound className="size-3 shrink-0 text-cat-stage" />, usage.alias, usage.expression,
        () => useNav.getState().show({workspace: "cast", item: usage.alias, path: usage.character}));
    case "portrait":
      return row(<UserRound className="size-3 shrink-0 text-cat-stage" />, usage.alias ?? t("usage.portrait"), usage.portrait.split("/").pop(),
        () => usage.alias ? useNav.getState().show({workspace: "cast", item: usage.alias, path: `${root}/${usage.portrait}`}) : useAssetsUi.getState().select([`${root}/${usage.portrait}`], {scroll: true}), usage.portrait);
    case "ui":
      return row(<FileText className="size-3 shrink-0 text-cat-system" />, rel(usage.file).split("/").pop(), usage.literal,
        () => useNav.getState().show({workspace: "screens", path: usage.file}), rel(usage.file));
    case "setting":
      return row(<Settings2 className="size-3 shrink-0 text-muted-foreground" />, t("usage.setting"), usage.key,
        () => useNav.getState().show({workspace: "project", item: usage.key}));
  }
}

function Usages({entry, model}: {entry: LibraryEntry; model: AssetsModel}) {
  const t = useT(messages);
  const list = model.usage?.byRel.get(entry.rel) ?? [];
  const [all, setAll] = useState(false);
  const manifest = useProject((state) => state.manifest);
  const included = includedBy(manifest, entry.rel);
  const shown = all ? list : list.slice(0, 30);
  return (
    <Section title={<span className="flex items-center gap-1.5">{t("inspector.usages")}<Pill>{model.usage ? list.length : "…"}</Pill></span>}>
      {!model.usage ? (
        <p className="text-xs text-faint-foreground">{t("scan.running")}</p>
      ) : list.length === 0 ? (
        <p className="text-xs leading-relaxed text-faint-foreground">
          {included ? t("inspector.unusedIncluded", {folder: included}) : model.catalog.has(entry.rel) ? t("inspector.unusedCataloged") : t("inspector.unused")}
        </p>
      ) : (
        <div className="-mx-1.5 space-y-px">
          {shown.map((usage, index) => <UsageRow key={index} usage={usage} root={model.root} />)}
          {list.length > shown.length && (
            <button type="button" onClick={() => setAll(true)} className="px-1.5 py-1 text-sm text-blue hover:underline">{t("health.more", {count: list.length - shown.length})}</button>
          )}
        </div>
      )}
    </Section>
  );
}

// Story name -------------------------------------------------------------------

function suggestedStoryCategory(entry: LibraryEntry): AssetCategory | null {
  if (entry.storyCategory) return entry.storyCategory;
  if (isStoryCategory(entry.category)) return entry.category;
  if (entry.kind === "image") return "bg";
  if (entry.kind === "audio") return "se";
  if (entry.kind === "video") return "video";
  return null;
}

function StoryName({entry, model}: {entry: LibraryEntry; model: AssetsModel}) {
  const t = useT(messages);
  const characters = useProject((state) => state.characters);
  const category = suggestedStoryCategory(entry);
  if (entry.kind === "font" || entry.kind === "other" || (entry.category === "ui" && !entry.storyCategory)) {
    return (
      <div className="space-y-1.5">
        <p className="text-xs text-faint-foreground">{t("story.pathOnly")}</p>
        <SnippetRow value={JSON.stringify(entry.rel)} />
      </div>
    );
  }
  if (!category) return null;
  const reachable = model.library.index.inRoot(category, entry.rel);
  const name = model.library.index.shortName(category, entry.rel);
  const owner = entry.owner ? characters.find((character) => character.alias === entry.owner) : undefined;
  return (
    <div className="space-y-2">
      {owner && (
        <div className="flex items-center gap-2 rounded-md bg-cat-stage/8 px-2 py-1.5">
          <UserRound className="size-3.5 text-cat-stage" strokeWidth={1.75} />
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{t("story.ownedBy", {name: owner.displayName})}</span>
          <Button size="xs" variant="secondary" className="h-6" onClick={() => useNav.getState().show({workspace: "cast", item: owner.alias})}>{t("action.editInCast")}</Button>
        </div>
      )}
      {(!owner || entry.kind !== "portrait") && <SnippetRow value={storySnippet(category, name, entry.owner)} />}
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-faint-foreground">{t("story.name")}</span>
        <code className="selectable min-w-0 flex-1 truncate font-mono text-xs text-foreground">{name}</code>
        <IconButton icon={Copy} label={t("action.copyName")} onClick={() => void copyText(name)} />
      </div>
      {!reachable && !owner && (
        <div className="space-y-1.5 rounded-md border border-warning/25 bg-warning/8 p-2">
          <p className="text-sm leading-relaxed text-muted-foreground">{t("story.notInRoot", {category: t(`category.${category as LibraryCategory}`)})}</p>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="xs" variant="secondary" className="h-6"><Plus /> {t("story.addRoot", {folder: entry.dir || "/"})}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuLabel className="text-xs text-faint-foreground">{t("story.addRootAs")}</DropdownMenuLabel>
              {storyCategories.map((item) => (
                <DropdownMenuItem key={item} disabled={!entry.dir} onSelect={() => void addStoryRoot(item, entry.dir)}>
                  <CategoryGlyph category={item} /> {t(`category.${item}`)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  );
}

function SnippetRow({value}: {value: string}) {
  const t = useT(messages);
  return (
    <div className="well flex items-center gap-1 rounded-md py-0.5 pr-0.5 pl-2">
      <code className="selectable min-w-0 flex-1 truncate font-mono text-xs text-foreground">{value}</code>
      <IconButton icon={ClipboardCopy} label={t("action.copySnippet")} shortcut="mod+shift+c" onClick={() => void copyText(value)} />
    </div>
  );
}

// Catalog and tags -------------------------------------------------------------

const kindSuggestions = ["background", "cg", "sprite", "character", "bgm", "se", "voice", "ambience", "video", "rule", "uiImage", "font", "image", "audio", "license", "provenance", "other"];

function Catalog({entries, model}: {entries: LibraryEntry[]; model: AssetsModel}) {
  const t = useT(messages);
  const single = entries.length === 1 ? entries[0]! : undefined;
  const found = single ? model.catalog.get(single.rel) : undefined;
  const missing = entries.filter((entry) => !model.catalog.has(entry.rel));
  const [kind, setKind] = useState<string | undefined>(undefined);
  const defaultKind = catalogKinds[(entries[0]?.category ?? "other") as LibraryCategory];
  return (
    <Section title={t("inspector.catalog")} defaultOpen={Boolean(found)}>
      {found ? (
        <>
          <Field label={t("catalog.id")}>
            <div className="flex items-center gap-1">
              <code className="selectable min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{found.entry.id}</code>
              <IconButton icon={Copy} label={t("action.copy")} onClick={() => void copyText(String(found.entry.id ?? ""))} />
            </div>
          </Field>
          <Field label={t("catalog.name")}>
            <TextInput value={found.entry.name ?? ""} onCommit={(name) => void updateCatalogEntry(found.index, {name})} />
          </Field>
          <Field label={t("catalog.kind")}>
            <Picker value={found.entry.kind} allowCustom options={kindSuggestions.map((value) => ({value, label: value}))} onCommit={(value) => value && void updateCatalogEntry(found.index, {kind: value})} />
          </Field>
          <Button size="xs" variant="ghost" className="h-6 text-muted-foreground" onClick={() => void removeFromCatalog([single!.rel])}>
            <X /> {t("catalog.remove")}
          </Button>
        </>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-faint-foreground">{t("catalog.explain")}</p>
          {missing.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Picker value={kind ?? defaultKind} allowCustom options={kindSuggestions.map((value) => ({value, label: value}))} onCommit={setKind} className="w-32" />
              <Button size="xs" variant="secondary" className="h-7" onClick={() => void addToCatalog(model, missing, kind ?? defaultKind)}>
                <BookMarked /> {missing.length > 1 ? t("catalog.addMany", {count: missing.length}) : t("action.addToCatalog")}
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function Tags({entries, model}: {entries: LibraryEntry[]; model: AssetsModel}) {
  const t = useT(messages);
  const [draft, setDraft] = useState("");
  const tags = model.tags;
  const shared = useMemo(() => {
    const lists = entries.map((entry) => tags[entry.rel] ?? []);
    return (lists[0] ?? []).filter((tag) => lists.every((list) => list.includes(tag)));
  }, [entries, tags]);
  const known = useMemo(() => [...new Set(Object.values(tags).flat())].sort(), [tags]);
  const add = () => {
    const value = draft.trim().replace(/^#/u, "");
    if (!value) return;
    addTag(model, entries.map((entry) => entry.path), value);
    setDraft("");
  };
  return (
    <Section title={t("inspector.tags")}>
      {shared.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {shared.map((tag) => (
            <span key={tag} className="inline-flex h-6 items-center gap-1 rounded-full bg-white/[0.07] pr-1 pl-2 text-sm text-muted-foreground">
              <button type="button" className="hover:text-foreground" onClick={() => useAssetsUi.getState().setCollection({type: "tag", tag})}>#{tag}</button>
              <button type="button" aria-label={t("tags.remove")} className="rounded-full p-0.5 hover:bg-white/10 hover:text-foreground"
                onClick={() => void useAssetTags.getState().removeTag(entries.map((entry) => entry.rel), tag)}>
                <X className="size-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1">
        <Hash className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
        <input
          id="assets-tag-input"
          value={draft}
          list="assets-tag-list"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isImeKey(event)) add();
            if (event.key === "Escape") (event.target as HTMLInputElement).blur();
          }}
          placeholder={t("tags.placeholder")}
          className="field h-7 min-w-0 flex-1 rounded-md px-2 text-sm text-foreground outline-none placeholder:text-faint-foreground"
        />
        <datalist id="assets-tag-list">{known.map((tag) => <option key={tag} value={tag} />)}</datalist>
      </div>
    </Section>
  );
}

// Category ---------------------------------------------------------------------

/** The category of one file or a selection; a choice that differs from the project's own reading is kept by the Studio. */
function CategoryField({entries, model}: {entries: LibraryEntry[]; model: AssetsModel}) {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  const first = entries[0];
  if (!first) return null;
  const allowed = libraryCategories.filter((category) => entries.every((entry) => categoriesForKind(entry.kind).includes(category)));
  const current = entries.every((entry) => entry.category === first.category) ? first.category : undefined;
  const chosen = entries.filter((entry) => entry.chosen);
  const move = current ? categoryFolder(model, manifest, chosen, current) : undefined;
  return (
    <div className="space-y-1.5">
      <Picker
        value={current}
        placeholder={t("category.mixed")}
        options={allowed.map((category) => ({value: category, label: t(`category.${category}`), icon: <CategoryGlyph category={category} />}))}
        renderValue={(option) => option ? <span className="flex min-w-0 items-center gap-1.5"><CategoryGlyph category={option.value as LibraryCategory} /><span className="truncate">{option.label}</span></span> : undefined}
        onCommit={(value) => value && void changeCategory(entries, value as LibraryCategory)}
        className="h-7 text-sm"
      />
      {chosen.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs leading-relaxed text-faint-foreground">
            {entries.length === 1 ? t("category.chosen", {category: t(`category.${first.natural}`)}) : t("category.chosenMany", {count: chosen.length})}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="ghost" className="h-6 text-muted-foreground" onClick={() => void resetCategory(chosen)}>
              <RotateCcw /> {t("category.reset")}
            </Button>
            {move && move.movable.length > 0 && (
              <Button size="xs" variant="secondary" className="h-6" title={t("category.moveHint")} onClick={() => void moveKeys(model, move.movable.map((entry) => entry.path), move.folder)}>
                <FolderInput /> {t("category.move", {folder: move.folder})}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Inspectors -------------------------------------------------------------------

function Details({entry}: {entry: LibraryEntry}) {
  const t = useT(messages);
  const meta = useMediaMeta(entry.path, entry.mtime);
  const manifest = useProject((state) => state.manifest);
  const model = useAssetsModel();
  const locale = useLocale((state) => state.locale);
  const included = includedBy(manifest, entry.rel);
  const roots = storyCategories.filter((category) => model.library.index.inRoot(category, entry.rel));
  const row = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-2 text-sm">
      <span className="text-faint-foreground">{label}</span>
      <span className="truncate font-mono text-muted-foreground tabular-nums">{value}</span>
    </div>
  );
  return (
    <Section title={t("inspector.details")}>
      <div className="space-y-1">
        {meta?.width && meta.height ? row(t("details.dimensions"), `${meta.width} × ${meta.height} (${aspectLabel(meta.width, meta.height)})`) : null}
        {meta?.alpha !== undefined && entry.kind === "image" ? row(t("details.alpha"), meta.alpha ? t("details.yes") : t("details.no")) : null}
        {meta?.duration !== undefined ? row(t("details.duration"), formatSeconds(meta.duration)) : null}
        {meta?.sampleRate ? row(t("details.audio"), `${(meta.sampleRate / 1000).toFixed(1)} kHz · ${meta.channels === 1 ? t("details.mono") : t("details.stereo")}`) : null}
        {meta?.family ? row(t("details.family"), meta.family) : null}
        {row(t("details.size"), formatBytes(entry.size))}
        {row(t("details.modified"), formatDate(entry.mtime, locale === "en" ? "en" : "zh-TW"))}
        {roots.length > 0 && row(t("details.roots"), roots.join(", "))}
        {included && row(t("details.included"), included)}
        {entry.group && entry.category === "voice" && row(t("details.profile"), entry.group)}
      </div>
    </Section>
  );
}

function FileInspector({entry, model}: {entry: LibraryEntry; model: AssetsModel}) {
  const t = useT(messages);
  const setDialogs = useAssetDialogs((state) => state.set);
  return (
    <>
      <PanelHeader icon={undefined} title={<span className="flex items-center gap-1.5"><CategoryGlyph category={entry.category} />{entry.name}</span>}>
        <IconButton icon={Pencil} label={t("action.rename")} shortcut="f2" onClick={() => setDialogs({rename: {key: entry.path}})} />
        <OpenExternalButton path={entry.path} />
        <IconButton icon={Trash2} tone="danger" label={t("action.delete")} shortcut="delete" onClick={() => requestDelete(model, [entry.path])} />
      </PanelHeader>
      <PanelBody>
        <div className="space-y-3 p-3">
          <Preview entry={entry} model={model} />
          <div className="flex items-center gap-1">
            <code className="selectable min-w-0 flex-1 truncate font-mono text-xs text-faint-foreground" title={entry.rel}>{entry.rel}</code>
            <IconButton icon={Copy} label={t("action.copyPath")} onClick={() => void copyText(entry.rel)} />
            <IconButton icon={FolderSearch} label={t("action.reveal")} onClick={() => revealKey(model, entry.path)} />
          </div>
          <Field label={t("details.category")} className="items-start [&>div:first-child]:h-7">
            <CategoryField entries={[entry]} model={model} />
          </Field>
        </div>
        <ExtensionInspectors entry={entry} />
        <Section title={t("inspector.story")}>
          <StoryName entry={entry} model={model} />
        </Section>
        {/* Music and ambience: where the loop starts again and ends, on the waveform, with the seam to listen to. */}
        {entry.kind === "audio" && (entry.category === "bgm" || entry.category === "ambience") && (
          <Section title={t("loop.title")} defaultOpen={false}>
            <LoopEditor path={entry.path} />
          </Section>
        )}
        <Usages entry={entry} model={model} />
        <Details entry={entry} />
        <Catalog entries={[entry]} model={model} />
        <Tags entries={[entry]} model={model} />
      </PanelBody>
    </>
  );
}

function MultiInspector({entries, folders, model}: {entries: LibraryEntry[]; folders: string[]; model: AssetsModel}) {
  const t = useT(messages);
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  const keys = [...entries.map((entry) => entry.path), ...folders.map(folderKey)];
  const storyEntries = entries.filter((entry) => entry.storyCategory);
  return (
    <>
      <PanelHeader title={t("inspector.selection", {count: keys.length})} subtitle={formatBytes(total)}>
        <IconButton icon={Trash2} tone="danger" label={t("action.delete")} shortcut="delete" onClick={() => requestDelete(model, keys)} />
      </PanelHeader>
      <PanelBody>
        <div className="grid grid-cols-3 gap-1.5 p-3">
          {entries.slice(0, 9).map((entry) => (
            <div key={entry.path} className="well flex aspect-square items-center justify-center overflow-hidden rounded-md">
              <Thumb entry={entry} portrait={model.portraits.get(entry.rel)} size={80} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5 px-3 pb-3">
          {storyEntries.length > 0 && (
            <Button size="xs" variant="secondary" className="h-7" onClick={() => void copyText(storyEntries.map((entry) => snippetFor(model, entry)).join("\n"))}>
              <ClipboardCopy /> {t("action.copySnippets", {count: storyEntries.length})}
            </Button>
          )}
          <Button size="xs" variant="secondary" className="h-7" onClick={() => void copyText(keys.map((key) => (isFolderKey(key) ? folderOfKey(key) : key.slice(model.root.length + 1))).join("\n"))}>
            <Copy /> {t("action.copyPath")}
          </Button>
        </div>
        {entries.length > 0 && (
          <div className="px-3 pb-3">
            <Field label={t("details.category")} className="items-start [&>div:first-child]:h-7">
              <CategoryField entries={entries} model={model} />
            </Field>
          </div>
        )}
        {entries.length > 0 && <Catalog entries={entries} model={model} />}
        {entries.length > 0 && <Tags entries={entries} model={model} />}
      </PanelBody>
    </>
  );
}

function FolderInspector({node, model}: {node: FolderNode; model: AssetsModel}) {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  const setDialogs = useAssetDialogs((state) => state.set);
  const rel = node.rel;
  const roots = storyCategories.filter((category) => (model.library.index.roots[category] ?? []).includes(rel));
  const reachable = storyCategories.filter((category) => !roots.includes(category) && model.library.index.inRoot(category, `${rel}/x`));
  const included = includedBy(manifest, rel);
  const stats = useMemo(() => {
    const prefix = rel ? `${rel}/` : "";
    let size = 0;
    const byCategory = new Map<LibraryCategory, number>();
    for (const entry of model.library.entries) {
      if (!entry.rel.startsWith(prefix)) continue;
      size += entry.size;
      byCategory.set(entry.category, (byCategory.get(entry.category) ?? 0) + 1);
    }
    return {size, byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1])};
  }, [model.library, rel]);
  return (
    <>
      <PanelHeader title={<span className="flex items-center gap-1.5"><FolderGlyph />{node.name || "/"}</span>} subtitle={formatBytes(stats.size)}>
        {rel && <IconButton icon={Pencil} label={t("action.rename")} shortcut="f2" onClick={() => setDialogs({rename: {key: folderKey(rel)}})} />}
        <IconButton icon={FolderSearch} label={t("action.reveal")} onClick={() => revealKey(model, folderKey(rel))} />
        {rel && <IconButton icon={Trash2} tone="danger" label={t("action.delete")} onClick={() => requestDelete(model, [folderKey(rel)])} />}
      </PanelHeader>
      <PanelBody>
        <div className="space-y-1 p-3">
          <code className="selectable block truncate font-mono text-xs text-faint-foreground">{rel || "/"}</code>
          {stats.byCategory.map(([category, count]) => (
            <div key={category} className="flex items-center gap-2 text-sm">
              <CategoryGlyph category={category} className="size-3" />
              <span className="flex-1 text-muted-foreground">{t(`category.${category}`)}</span>
              <span className="font-mono text-faint-foreground tabular-nums">{count}</span>
            </div>
          ))}
        </div>
        <Section title={t("folder.story")}>
          <p className="text-xs leading-relaxed text-faint-foreground">
            {roots.length > 0 ? t("folder.isRoot", {categories: roots.map((category) => t(`category.${category}`)).join("、")})
              : reachable.length > 0 ? t("folder.insideRoot", {categories: reachable.map((category) => t(`category.${category}`)).join("、")})
              : t("folder.notRoot")}
          </p>
          {rel && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="xs" variant="secondary" className="h-7"><Plus /> {t("folder.useAsRoot")}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                {storyCategories.filter((category) => !roots.includes(category)).map((category) => (
                  <DropdownMenuItem key={category} onSelect={() => void addStoryRoot(category, rel)}>
                    <CategoryGlyph category={category} /> {t(`category.${category}`)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button size="xs" variant="ghost" className="h-6 text-muted-foreground" onClick={() => setDialogs({roots: true})}>
            <Settings2 /> {t("roots.title")}
          </Button>
        </Section>
        {rel && (
          <Section title={t("folder.packaging")}>
            <p className="text-xs leading-relaxed text-faint-foreground">{included === rel ? t("folder.included") : included ? t("folder.includedByParent", {folder: included}) : t("folder.includeExplain")}</p>
            {(included === undefined || included === rel) && (
              <Button size="xs" variant="secondary" className="h-7" onClick={() => void toggleInclude(rel, included !== rel)}>
                {included === rel ? <><Minimize2 /> {t("folder.exclude")}</> : <><Plus /> {t("folder.include")}</>}
              </Button>
            )}
          </Section>
        )}
      </PanelBody>
    </>
  );
}

function CollectionSummary({model}: {model: AssetsModel}) {
  const t = useT(messages);
  const collection = useAssetsUi((state) => state.collection);
  if (collection.type === "folder") {
    const node = model.library.folders.get(collection.rel);
    if (node) return <FolderInspector node={node} model={model} />;
  }
  return (
    <>
      <PanelHeader title={t("inspector.title")} />
      <EmptyState icon={UserRound} title={t("inspector.empty.title")} description={t("inspector.empty.body")} />
    </>
  );
}

export function Inspector() {
  const model = useAssetsModel();
  const selected = useAssetsUi((state) => state.selected);
  const keys = [...selected];
  const scrollRef = useRef<HTMLDivElement>(null);
  if (keys.length === 0) return <CollectionSummary model={model} />;
  const entries = keys.map((key) => model.library.byPath.get(key)).filter((entry): entry is LibraryEntry => entry !== undefined);
  const folders = keys.filter(isFolderKey).map(folderOfKey);
  if (keys.length === 1 && entries.length === 1) return <div ref={scrollRef} className="contents"><FileInspector key={entries[0]!.path} entry={entries[0]!} model={model} /></div>;
  if (keys.length === 1 && folders.length === 1) {
    const node = model.library.folders.get(folders[0]!);
    if (node) return <FolderInspector node={node} model={model} />;
  }
  if (entries.length + folders.length === 0) return <CollectionSummary model={model} />;
  return <MultiInspector entries={entries} folders={folders} model={model} />;
}
