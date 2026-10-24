import * as React from "react";
import {
  ArrowDown, ArrowUp, Copy, FileWarning, Grid3x3, ImagePlus, Images, Layers, Loader2, MessageSquareText, Redo2, Search, Star,
  Trash2, Undo2, UserRoundPlus, UserRoundX,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import type {CharacterDocument, CharacterInfo} from "@/lib/project/types";
import {useAllStories} from "@/lib/story/document";
import {Button} from "@/components/ui/button";
import {EmptyState, IconButton, Panel, Pill, Segmented} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {isPortrait, validateCharacter} from "@/lib/cast/character";
import {
  deleteCharacter, duplicateCharacter, manifestEntry, redoText, registerCharacter, undoText, useCanUndo, useCharacterDocument,
  type CharacterHandle,
} from "@/lib/cast/edit";
import {emptyUsage, scanUsage, type CharacterUsage} from "@/lib/cast/usage";
import type {IncomingFile} from "@/lib/cast/host";
import {nameColorOf} from "@/lib/cast/name-style";
import {join} from "@/lib/project/store";
import {CastList, CastOverview} from "./CastOverview";
import {ExpressionGrid} from "./ExpressionGrid";
import {Inspector} from "./Inspector";
import {BulkAddDialog} from "./BulkAddDialog";
import {NewCharacterDialog} from "./NewCharacterDialog";
import {LayersView, PortraitInspector} from "./PortraitEditor";
import {VariantMatrix} from "./VariantMatrix";
import {UsageView} from "./UsageView";
import {RenameDialog, type RenameRequest} from "./RenameDialog";
import {deleteExpressions, duplicateSelected, makeDefault} from "./actions";
import {usePortraitDocs, useFileExists} from "./shared";
import {changePortrait} from "./portrait-file";
import {useCastUi, type CastTab} from "./state";

// 角色 / Cast: every character of the project with its names, colours,
// expressions (sprites, faces, layered portraits and their variants) and
// where Story uses them. The .pxcharacter files and prismatix.json stay the
// only state; this workspace is a view and an editor of them.

type Story = {path: string; sceneId: string; text: string | null};

/** Keeps the same array while no Story text changed, so usage is scanned once per edit. */
function useStableStories(): Story[] {
  const stories = useAllStories();
  const previous = React.useRef<Story[]>(stories);
  const same = previous.current.length === stories.length &&
    previous.current.every((story, index) => story.path === stories[index]!.path && story.text === stories[index]!.text);
  if (!same) previous.current = stories;
  return previous.current;
}

/** The last reveal acted on, kept across remounts so an old request is not replayed. */
let handledReveal: number | null = null;

function dialogOpen() {
  return document.querySelector("[role=dialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]") !== null;
}

export default function CastWorkspace() {
  const t = useT(cast);
  const characters = useProject((state) => state.characters);
  const root = useProject((state) => state.root) ?? "";
  const stories = useStableStories();
  const usage = React.useMemo(() => scanUsage(stories, characters), [stories, characters]);
  const ui = useCastUi();
  const info = ui.selected ? characters.find((character) => character.path === ui.selected) : undefined;
  const searchRef = React.useRef<HTMLDivElement>(null);
  const [newFiles, setNewFiles] = React.useState<IncomingFile[]>([]);

  // A character that disappeared (deleted, renamed on disk) closes its editor.
  React.useEffect(() => {
    if (ui.selected && characters.length >= 0 && !characters.some((character) => character.path === ui.selected)) {
      const timer = setTimeout(() => {
        const current = useCastUi.getState().selected;
        if (current && !useProject.getState().characters.some((character) => character.path === current)) useCastUi.getState().open(null);
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [ui.selected, characters]);

  // Other workspaces ask to show a character (alias or file) or an expression image.
  const reveal = useNav((state) => state.reveal);
  React.useEffect(() => {
    if (!reveal || reveal.workspace !== "cast" || handledReveal === reveal.nonce || characters.length === 0) return;
    handledReveal = reveal.nonce;
    const target = reveal.item ?? reveal.path ?? "";
    const byCharacter = characters.find((character) => character.path === target || character.path === reveal.path ||
      character.alias === target || character.displayName === target || character.doc?.aliases.includes(target));
    if (byCharacter) {
      useCastUi.getState().open(byCharacter.path);
      return;
    }
    const rel = (reveal.path ?? target).startsWith(`${root}/`) ? (reveal.path ?? target).slice(root.length + 1) : reveal.path ?? target;
    for (const character of characters) {
      const index = character.doc?.expressions.findIndex((expression) => expression.assetPath === rel || expression.facePath === rel) ?? -1;
      if (index >= 0) {
        useCastUi.getState().open(character.path, index);
        if (isPortrait(rel)) useCastUi.getState().set({tab: "layers", portrait: join(root, rel), layer: null, hiddenLayers: []});
        return;
      }
    }
  }, [reveal, characters, root]);

  const focusSearch = () => {
    const input = (document.querySelector("[data-cast-search] input") ?? searchRef.current?.querySelector("input")) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  };

  useRegisterCommands(() => [
    {id: "cast.new", title: t("action.newCharacter"), icon: UserRoundPlus, shortcut: "mod+n", group: t("title"),
      run: () => {
        setNewFiles([]);
        useCastUi.getState().set({newCharacterOpen: true});
      }},
    {id: "cast.search", title: t("command.search"), icon: Search, shortcut: "mod+f", allowInInput: true, group: t("title"), run: focusSearch},
    {id: "cast.back", title: t("action.backToCast"), shortcut: "escape", hidden: true,
      enabled: () => useCastUi.getState().selected !== null && !dialogOpen(), run: () => useCastUi.getState().open(null)},
    {id: "cast.previous", title: t("command.previousCharacter"), icon: ArrowUp, shortcut: "alt+arrowup", group: t("title"),
      enabled: () => useCastUi.getState().selected !== null, run: () => stepCharacter(-1)},
    {id: "cast.next", title: t("command.nextCharacter"), icon: ArrowDown, shortcut: "alt+arrowdown", group: t("title"),
      enabled: () => useCastUi.getState().selected !== null, run: () => stepCharacter(1)},
    ...(["expressions", "layers", "variants", "usage"] as const).map((tab, index) => ({
      id: `cast.tab.${tab}`, title: t("command.showTab", {tab: t(`tab.${tab}`)}), shortcut: `alt+${index + 1}`, group: t("title"),
      enabled: () => useCastUi.getState().selected !== null, run: () => useCastUi.getState().set({tab}),
    })),
  ], [t, characters]);

  const stepCharacter = (delta: number) => {
    const list = useProject.getState().characters;
    const index = list.findIndex((character) => character.path === useCastUi.getState().selected);
    const next = list[(index + delta + list.length) % list.length];
    if (next) useCastUi.getState().open(next.path);
  };

  return (
    <>
      {info ? (
        <CharacterWorkspace key={info.path} info={info} characters={characters} usage={usage.get(info.path) ?? emptyUsage()} allUsage={usage} stories={stories} searchRef={searchRef}
          onNew={() => {
            setNewFiles([]);
            ui.set({newCharacterOpen: true});
          }} />
      ) : ui.selected && characters.length > 0 ? (
        <Panel className="flex-1"><div className="flex flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" strokeWidth={1.75} /></div></Panel>
      ) : (
        <CastOverview
          characters={characters}
          usage={usage}
          searchRef={searchRef}
          onNew={() => {
            setNewFiles([]);
            ui.set({newCharacterOpen: true});
          }}
          onDropFiles={(files) => {
            setNewFiles(files);
            ui.set({newCharacterOpen: true});
          }}
        />
      )}
      <NewCharacterDialog
        open={ui.newCharacterOpen}
        onOpenChange={(open) => ui.set({newCharacterOpen: open})}
        initialFiles={newFiles}
        onCreated={(path) => useCastUi.getState().open(path)}
      />
    </>
  );
}

function CharacterWorkspace({info, characters, usage, allUsage, stories, searchRef, onNew}: {
  info: CharacterInfo;
  characters: CharacterInfo[];
  usage: CharacterUsage;
  allUsage: Map<string, CharacterUsage>;
  stories: Story[];
  searchRef: React.RefObject<HTMLDivElement | null>;
  onNew(): void;
}) {
  const t = useT(cast);
  const ui = useCastUi();
  const root = useProject((state) => state.root) ?? "";
  const handle = useCharacterDocument(info.path);
  const fileExists = useFileExists();
  const [bulkFiles, setBulkFiles] = React.useState<IncomingFile[]>([]);
  const [rename, setRename] = React.useState<RenameRequest | null>(null);
  const doc = handle.doc;
  const others = React.useMemo(() => characters.filter((character) => character.path !== info.path), [characters, info.path]);
  const issues = React.useMemo(() => (doc ? validateCharacter(doc, others, fileExists) : []), [doc, others, fileExists]);
  const portraitPaths = React.useMemo(() => (doc?.expressions ?? [])
    .filter((expression) => isPortrait(expression.assetPath))
    .map((expression) => join(root, expression.assetPath!)), [doc, root]);
  const portraits = usePortraitDocs(ui.portrait ? [...portraitPaths, ui.portrait] : portraitPaths);
  const undoTarget = ui.tab === "layers" ? ui.portrait : info.path;
  const can = useCanUndo(undoTarget);
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const ready = doc ? (handle as CharacterHandle & {doc: CharacterDocument}) : null;

  const readyRef = React.useRef(ready);
  readyRef.current = ready;
  const infoRef = React.useRef(info);
  infoRef.current = info;

  const openBulk = (files: IncomingFile[] = []) => {
    setBulkFiles(files);
    ui.set({bulkOpen: true});
  };

  useRegisterCommands(() => [
    {id: "cast.addExpressions", title: t("action.addExpressions"), icon: ImagePlus, shortcut: "mod+i", group: t("title"), enabled: () => !!readyRef.current, run: () => openBulk()},
    {id: "cast.duplicate", title: t("command.duplicate"), icon: Copy, shortcut: "mod+d", group: t("title"),
      enabled: () => !!readyRef.current && useCastUi.getState().expression !== null, run: () => readyRef.current && duplicateSelected(readyRef.current.update)},
    {id: "cast.delete", title: t("command.deleteExpressions"), icon: Trash2, shortcut: "delete", group: t("title"),
      enabled: () => !!readyRef.current && useCastUi.getState().expression !== null && useCastUi.getState().tab === "expressions",
      run: () => readyRef.current && deleteExpressions(infoRef.current.path, readyRef.current.doc, readyRef.current.update)},
    {id: "cast.delete.backspace", title: t("command.deleteExpressions"), shortcut: "backspace", hidden: true,
      enabled: () => !!readyRef.current && useCastUi.getState().expression !== null && useCastUi.getState().tab === "expressions",
      run: () => readyRef.current && deleteExpressions(infoRef.current.path, readyRef.current.doc, readyRef.current.update)},
    {id: "cast.deleteLayer", title: t("command.deleteLayer"), icon: Trash2, shortcut: "delete", group: t("title"),
      enabled: () => useCastUi.getState().tab === "layers" && useCastUi.getState().portrait !== null && useCastUi.getState().layer !== null,
      run: () => {
        const {portrait, layer} = useCastUi.getState();
        if (!portrait || layer === null) return;
        void changePortrait(portrait, (doc) => ({...doc, layers: doc.layers.filter((_, index) => index !== layer)}));
        useCastUi.getState().set({layer: null, hiddenLayers: []});
      }},
    {id: "cast.makeDefault", title: t("action.makeDefault"), icon: Star, group: t("title"),
      enabled: () => !!readyRef.current && useCastUi.getState().expression !== null, run: () => readyRef.current && makeDefault(readyRef.current.update, useCastUi.getState().expression!)},
    {id: "cast.duplicateCharacter", title: t("action.duplicateCharacter"), icon: Copy, group: t("title"),
      run: () => void duplicateCharacter(infoRef.current).then((created) => created && useCastUi.getState().open(created))},
    {id: "cast.deleteCharacter", title: t("action.deleteCharacter"), icon: UserRoundX, group: t("title"),
      run: () => void deleteCharacter(infoRef.current, (restored) => useCastUi.getState().open(restored)).then(() => useCastUi.getState().open(null))},
    {id: "cast.undo", title: t("action.undo"), icon: Undo2, shortcut: "mod+z", group: t("title"),
      enabled: () => !!(useCastUi.getState().tab === "layers" ? useCastUi.getState().portrait : infoRef.current.path),
      run: () => {
        const target = useCastUi.getState().tab === "layers" ? useCastUi.getState().portrait : infoRef.current.path;
        if (target) undoText(target);
      }},
    {id: "cast.redo", title: t("action.redo"), icon: Redo2, shortcut: "mod+shift+z", group: t("title"),
      run: () => {
        const target = useCastUi.getState().tab === "layers" ? useCastUi.getState().portrait : infoRef.current.path;
        if (target) redoText(target);
      }},
    {id: "cast.redo.y", title: t("action.redo"), shortcut: "mod+y", hidden: true,
      run: () => {
        const target = useCastUi.getState().tab === "layers" ? useCastUi.getState().portrait : infoRef.current.path;
        if (target) redoText(target);
      }},
  ], [t, info.path]);

  const tabs: {value: CastTab; label: string; icon: typeof Images}[] = [
    {value: "expressions", label: t("tab.expressions"), icon: Images},
    {value: "layers", label: t("tab.layers"), icon: Layers},
    {value: "variants", label: t("tab.variants"), icon: Grid3x3},
    {value: "usage", label: t("tab.usage"), icon: MessageSquareText},
  ];

  return (
    <>
      <CastList characters={characters} usage={allUsage} selected={info.path} onNew={onNew} searchRef={searchRef} />
      <Panel className="flex-1">
        <header className="hairline-b flex h-11 shrink-0 items-center gap-2 px-3">
          <h2 className="truncate text-sm font-semibold" style={{color: nameColorOf(doc)}}>{doc?.displayName ?? info.displayName}</h2>
          <span className="font-mono text-2xs text-faint-foreground">@{doc?.aliases[0] ?? info.alias}</span>
          {errors > 0 && <Pill tone="danger">{t("header.problems", {count: errors})}</Pill>}
          {!manifestEntry(info.path) && doc && (
            <Button size="xs" variant="secondary" onClick={() => void registerCharacter(info.path, doc)}>{t("action.register")}</Button>
          )}
          <Segmented className="ml-auto" size="sm" value={ui.tab} onChange={(tab) => ui.set({tab})} options={tabs.map((tab, index) => ({...tab, title: `Alt+${index + 1}`}))} />
          <IconButton icon={Undo2} label={t("action.undo")} shortcut="mod+z" disabled={!can.undo} onClick={() => undoTarget && undoText(undoTarget)} />
          <IconButton icon={Redo2} label={t("action.redo")} shortcut="mod+shift+z" disabled={!can.redo} onClick={() => undoTarget && redoText(undoTarget)} />
        </header>
        {!ready ? (
          handle.loading ? (
            <div className="flex flex-1 items-center justify-center"><Loader2 className="size-4 animate-spin text-faint-foreground" strokeWidth={1.75} /></div>
          ) : (
            <EmptyState icon={FileWarning} title={t("error.unreadableTitle")} description={t("error.unreadableBody", {message: handle.error ?? info.error ?? ""})}>
              <OpenExternalButton path={info.path} />
            </EmptyState>
          )
        ) : ui.tab === "expressions" ? (
          <ExpressionGrid path={info.path} handle={ready} usage={usage} portraits={portraits} issues={issues} onAddFiles={openBulk} onAdd={() => openBulk()} />
        ) : ui.tab === "layers" ? (
          <LayersView info={info} handle={ready} portraits={portraits} />
        ) : ui.tab === "variants" ? (
          <VariantMatrix info={info} handle={ready} portraits={portraits} />
        ) : (
          <UsageView doc={ready.doc} usage={usage} />
        )}
        {handle.conflict && (
          <div className={cn("hairline-t px-3 py-2 text-2xs text-warning")}>{t("error.conflict")}</div>
        )}
      </Panel>
      {ready && (ui.tab === "layers"
        ? <PortraitInspector info={info} doc={ready.doc} />
        : <Inspector info={info} handle={ready} usage={usage} portraits={portraits} issues={issues} stories={stories} others={others} onRename={setRename} />)}
      {ready && (
        <BulkAddDialog
          open={ui.bulkOpen}
          onOpenChange={(open) => ui.set({bulkOpen: open})}
          path={info.path}
          doc={ready.doc}
          alias={ready.doc.aliases[0] ?? info.alias}
          initial={bulkFiles}
        />
      )}
      <RenameDialog request={rename} onClose={() => setRename(null)} />
    </>
  );
}
