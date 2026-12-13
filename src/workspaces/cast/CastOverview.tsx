import * as React from "react";
import {ArrowLeft, Layers, LayoutGrid, List, TriangleAlert, UserRoundPlus, UsersRound} from "lucide-react";
import {cn} from "@/lib/utils";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {useT} from "@/lib/i18n";
import {cast} from "@/lib/i18n/messages/cast";
import {join, useProject} from "@/lib/project/store";
import type {CharacterInfo} from "@/lib/project/types";
import {Button} from "@/components/ui/button";
import {Picker} from "@/components/studio/fields";
import {EmptyState, IconButton, IconTile, NewButton, Panel, PanelHeader, Pill, SearchInput, Segmented} from "@/components/studio/primitives";
import {defaultIndex, isPortrait} from "@/lib/cast/character";
import {manifestEntry} from "@/lib/cast/edit";
import {emptyUsage, type CharacterUsage} from "@/lib/cast/usage";
import type {IncomingFile} from "@/lib/cast/host";
import {nameColorOf} from "@/lib/cast/name-style";
import {ColorDot, DropHint, ExpressionPicture, useFileDrop, usePortraitDocs} from "./shared";
import {useCastUi, type CastSort} from "./state";
import {usePackEditors} from "@/workspaces/packs/state";
import {packMessages} from "@/lib/i18n/messages/packs";

// Every character at a glance (default portrait, name in its colour, alias,
// expressions, lines spoken), and the compact list beside an open character.

export function useSortedCast(characters: CharacterInfo[], usage: Map<string, CharacterUsage>) {
  const query = useCastUi((state) => state.query).trim().toLowerCase();
  const sort = useCastUi((state) => state.sort);
  return React.useMemo(() => {
    const filtered = characters.filter((character) => !query ||
      `${character.displayName} ${character.alias} ${(character.doc?.aliases ?? []).join(" ")} ${Object.values(character.doc?.displayNames ?? {}).join(" ")}`
        .toLowerCase().includes(query));
    const by: Record<CastSort, (a: CharacterInfo, b: CharacterInfo) => number> = {
      order: () => 0,
      name: (a, b) => a.displayName.localeCompare(b.displayName),
      lines: (a, b) => (usage.get(b.path)?.lines ?? 0) - (usage.get(a.path)?.lines ?? 0),
      expressions: (a, b) => (b.doc?.expressions.length ?? 0) - (a.doc?.expressions.length ?? 0),
    };
    return [...filtered].sort(by[sort]);
  }, [characters, usage, query, sort]);
}

function useDefaultPortraits(characters: CharacterInfo[]) {
  const root = useProject((state) => state.root) ?? "";
  const paths = characters.flatMap((character) => {
    const doc = character.doc;
    const expression = doc ? doc.expressions[defaultIndex(doc)] : undefined;
    return expression?.assetPath && isPortrait(expression.assetPath) ? [join(root, expression.assetPath)] : [];
  });
  return usePortraitDocs(paths);
}

function defaultAsset(character: CharacterInfo) {
  const doc = character.doc;
  return doc ? doc.expressions[defaultIndex(doc)]?.assetPath : undefined;
}

export function CastOverview({characters, usage, onNew, onDropFiles, searchRef}: {
  characters: CharacterInfo[];
  usage: Map<string, CharacterUsage>;
  onNew(): void;
  onDropFiles(files: IncomingFile[]): void;
  searchRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useT(cast);
  const tp = useT(packMessages);
  const ui = useCastUi();
  // A small window or a large interface size: a narrower search and sort, so New character stays in sight (lib/use-width.ts dockedSides).
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const sorted = useSortedCast(characters, usage);
  const portraits = useDefaultPortraits(characters);
  const drop = useFileDrop(onDropFiles, {enabled: !ui.newCharacterOpen});
  const totalLines = [...usage.values()].reduce((sum, item) => sum + item.lines, 0);

  return (
    <Panel className="relative flex-1">
      <PanelHeader title={t("title")} icon={UsersRound} subtitle={t("overview.subtitle", {count: characters.length, lines: totalLines})}>
        <div ref={searchRef}>
          <SearchInput value={ui.query} onChange={(value) => ui.set({query: value})} placeholder={t("overview.search")} className={docked.left ? "w-56" : "w-40"} />
        </div>
        <Picker
          className={cn("ml-1.5 h-7", docked.left ? "w-36" : "w-28")}
          value={ui.sort}
          onCommit={(value) => ui.set({sort: (value as CastSort | undefined) ?? "order"})}
          options={(["order", "name", "lines", "expressions"] as const).map((value) => ({value, label: t(`sort.${value}`)}))}
        />
        <Segmented
          className="ml-1.5"
          value={ui.overviewView}
          onChange={(value) => ui.set({overviewView: value})}
          options={[{value: "grid", label: "", icon: LayoutGrid, title: t("view.grid")}, {value: "list", label: "", icon: List, title: t("view.list")}]}
        />
        {/* An artist's layered PSD as a character's expressions and outfits (engine 524d914e). */}
        <Button size="sm" variant="secondary" className="ml-1.5 h-7" data-testid="cast-import-psd" title={tp("psd.title")} onClick={() => usePackEditors.getState().openPsd()}><Layers strokeWidth={1.75} />{tp("psd.button")}</Button>
        <NewButton icon={UserRoundPlus} data-help="cast-new" className="ml-2" onClick={onNew}>{t("action.newCharacter")}</NewButton>
      </PanelHeader>
      <div ref={drop.ref} {...drop.props} className="relative min-h-0 flex-1 overflow-y-auto">
        {characters.length === 0 ? (
          <EmptyState icon={UsersRound} title={t("overview.emptyTitle")} description={t("overview.emptyBody")}>
            <Button size="sm" onClick={onNew}><UserRoundPlus strokeWidth={1.75} />{t("action.newCharacter")}</Button>
          </EmptyState>
        ) : sorted.length === 0 ? (
          <EmptyState title={t("overview.noMatch", {query: ui.query})} />
        ) : ui.overviewView === "grid" ? (
          <div className="grid gap-3 p-4" style={{gridTemplateColumns: "repeat(auto-fill, minmax(176px, 1fr))"}}>
            {sorted.map((character) => (
              <CharacterCard key={character.path} character={character} usage={usage.get(character.path) ?? emptyUsage()} portraits={portraits} />
            ))}
          </div>
        ) : (
          <CastTable characters={sorted} usage={usage} portraits={portraits} />
        )}
        <DropHint active={drop.active} label={t("drop.newCharacter")} />
      </div>
    </Panel>
  );
}

function CharacterCard({character, usage, portraits}: {character: CharacterInfo; usage: CharacterUsage; portraits: ReturnType<typeof usePortraitDocs>}) {
  const t = useT(cast);
  const doc = character.doc;
  const unregistered = !manifestEntry(character.path);
  return (
    <button
      type="button"
      data-help="cast-character"
      onClick={() => useCastUi.getState().open(character.path)}
      className="card group flex flex-col overflow-hidden rounded-lg text-left transition-[border-color,background-color] duration-150 hover:border-edge-hover"
    >
      <div className="flex h-11 w-full shrink-0 items-center gap-2.5 border-b border-edge px-3">
        <IconTile tint={nameColorOf(doc)} className="text-sm font-semibold">{Array.from(character.displayName)[0] ?? "?"}</IconTile>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-[1.125rem] font-semibold tracking-[-0.01em] text-foreground">{character.displayName}</span>
          <span className="block truncate font-mono text-xs leading-[0.875rem] text-faint-foreground">@{character.alias}</span>
        </span>
        {(character.error || unregistered) && (
          <span title={character.error ? t("overview.unreadable") : t("overview.unregistered")}>
            <TriangleAlert className="size-3.5 text-warning" strokeWidth={1.75} />
          </span>
        )}
      </div>
      <div className="checker relative aspect-[4/5] w-full overflow-hidden">
        <ExpressionPicture assetPath={defaultAsset(character)} portraits={portraits} fallback={<Monogram name={character.displayName} color={nameColorOf(doc)} />} />
      </div>
      {/* The counts wrap at the dot onto a second line rather than lose the scenes ("10 句台詞 · 1 個場景" fills a narrow card). */}
      <div className="mt-auto flex min-h-9 w-full items-center gap-1.5 border-t border-edge bg-surface px-3 py-1">
        <span className="flex min-w-0 flex-1 flex-wrap gap-x-1 text-sm leading-5 text-muted-foreground tabular-nums">
          <span className="whitespace-nowrap">{t("overview.lines", {count: usage.lines})}{usage.scenes.size > 0 ? " ·" : ""}</span>
          {usage.scenes.size > 0 && <span className="whitespace-nowrap">{t("overview.scenes", {count: usage.scenes.size})}</span>}
        </span>
        <Pill>{t("overview.expressions", {count: doc?.expressions.length ?? 0})}</Pill>
      </div>
    </button>
  );
}

function CastTable({characters, usage, portraits}: {characters: CharacterInfo[]; usage: Map<string, CharacterUsage>; portraits: ReturnType<typeof usePortraitDocs>}) {
  const t = useT(cast);
  const rel = useProject((state) => state.rel);
  return (
    <table className="w-full text-sm">
      <thead className="sticky top-0 z-10 bg-surface text-xs text-faint-foreground">
        <tr className="hairline-b">
          <th className="w-14 py-2" />
          <th className="px-2 text-left font-normal">{t("field.displayName")}</th>
          <th className="px-2 text-left font-normal">{t("field.alias")}</th>
          <th className="px-2 text-left font-normal">{t("field.nameColor")}</th>
          <th className="px-2 text-right font-normal">{t("list.expressions")}</th>
          <th className="px-2 text-right font-normal">{t("list.lines")}</th>
          <th className="px-2 text-right font-normal">{t("list.scenes")}</th>
          <th className="px-3 text-left font-normal">{t("field.file")}</th>
        </tr>
      </thead>
      <tbody>
        {characters.map((character) => {
          const item = usage.get(character.path) ?? emptyUsage();
          return (
            <tr key={character.path} onClick={() => useCastUi.getState().open(character.path)} className="hairline-b cursor-default hover:bg-white/[0.04]">
              <td className="py-1.5 pl-3">
                <div className="checker size-10 overflow-hidden rounded-md">
                  <ExpressionPicture assetPath={defaultAsset(character)} portraits={portraits} align="center" fallback={<Monogram name={character.displayName} color={nameColorOf(character.doc)} small />} />
                </div>
              </td>
              <td className="px-2 font-medium" style={{color: nameColorOf(character.doc)}}>{character.displayName}</td>
              <td className="px-2 font-mono text-xs text-muted-foreground">{(character.doc?.aliases ?? [character.alias]).join(", ")}</td>
              <td className="px-2"><span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground"><ColorDot color={nameColorOf(character.doc)} />{nameColorOf(character.doc) ?? "—"}</span></td>
              <td className="px-2 text-right tabular-nums text-muted-foreground">{character.doc?.expressions.length ?? 0}</td>
              <td className="px-2 text-right tabular-nums text-muted-foreground">{item.lines}</td>
              <td className="px-2 text-right tabular-nums text-muted-foreground">{item.scenes.size}</td>
              <td className="max-w-64 truncate px-3 font-mono text-xs text-faint-foreground">
                {rel(character.path)}
                {character.error && <span className="ml-2 text-warning">{t("overview.unreadable")}</span>}
                {!character.error && !manifestEntry(character.path) && <span className="ml-2 text-warning">{t("overview.unregistered")}</span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Monogram({name, color, small}: {name: string; color?: string; small?: boolean}) {
  return (
    <div className="flex size-full items-center justify-center bg-surface-2">
      <span className={cn("font-semibold", small ? "text-sm" : "text-4xl")} style={{color: color ?? "var(--muted-foreground)"}}>{Array.from(name)[0] ?? "?"}</span>
    </div>
  );
}

export function CastList({characters, usage, selected, onNew, searchRef}: {
  characters: CharacterInfo[];
  usage: Map<string, CharacterUsage>;
  selected: string;
  onNew(): void;
  searchRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useT(cast);
  const ui = useCastUi();
  const sorted = useSortedCast(characters, usage);
  const portraits = useDefaultPortraits(characters);
  return (
    <Panel className="w-[13rem] xl:w-[17.5rem] shrink-0">
      <header className="hairline-b flex h-11 shrink-0 items-center gap-1 pr-1.5 pl-1">
        <IconButton icon={ArrowLeft} label={t("action.backToCast")} shortcut="escape" onClick={() => ui.open(null)} />
        <span className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("title")}</span>
        <span className="ml-0.5 text-xs text-faint-foreground tabular-nums">{characters.length}</span>
        <IconButton icon={UserRoundPlus} label={t("action.newCharacter")} shortcut="mod+n" className="ml-auto" onClick={onNew} />
      </header>
      <div ref={searchRef} className="p-2 pb-1">
        <SearchInput value={ui.query} onChange={(value) => ui.set({query: value})} placeholder={t("overview.search")} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {sorted.map((character) => (
          <button
            key={character.path}
            type="button"
            onClick={() => ui.open(character.path)}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors",
              character.path === selected ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]",
            )}
          >
            <span className="checker h-9 w-7 shrink-0 overflow-hidden rounded-[4px]">
              <ExpressionPicture assetPath={defaultAsset(character)} portraits={portraits} fallback={<Monogram name={character.displayName} color={nameColorOf(character.doc)} small />} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium" style={{color: nameColorOf(character.doc)}}>{character.displayName}</span>
              <span className="block truncate font-mono text-xs text-faint-foreground">@{character.alias}</span>
            </span>
            <span className="text-xs text-faint-foreground tabular-nums">{character.doc?.expressions.length ?? 0}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}
