import {useMemo, useState} from "react";
import {
  BookMarked, ChevronRight, CircleAlert, CircleDashed, Copy, FolderPlus, Hash, HardDrive, Layers, Settings2,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {useProject} from "@/lib/project/store";
import {libraryCategories, type LibraryCategory} from "@/lib/assets/classify";
import {includedBy, type FolderNode} from "@/lib/assets/library";
import {allTags} from "@/lib/assets/tags";
import {groupBroken} from "@/lib/assets/usage";
import {IconButton, PanelBody, PanelHeader} from "@/components/studio/primitives";
import {CategoryGlyph, FolderGlyph} from "./bits";
import {useAssetDialogs} from "./actions";
import {isLarge, useAssetsModel} from "./data";
import {useDrag} from "./drag";
import {sameCollection, useAssetsUi, type Collection} from "./state";

function Row({active, depth = 0, icon, label, count, tone, onClick, onToggle, open, dropFolder, title}: {
  active: boolean;
  depth?: number;
  icon: React.ReactNode;
  label: React.ReactNode;
  count?: number | string;
  tone?: "danger" | "warning";
  onClick(): void;
  onToggle?: () => void;
  open?: boolean;
  dropFolder?: string;
  title?: string;
}) {
  const over = useDrag((state) => dropFolder !== undefined && state.active && state.over === dropFolder);
  return (
    <div
      role="treeitem"
      aria-selected={active}
      data-drop-folder={dropFolder}
      title={title}
      onClick={onClick}
      className={cn(
        "group flex h-7 cursor-default items-center gap-1.5 rounded-md pr-2 text-xs transition-colors duration-150",
        active ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
        over && "bg-blue/25 text-foreground ring-1 ring-blue/60",
      )}
      style={{paddingLeft: 6 + depth * 12}}
    >
      {onToggle ? (
        <button
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          className="flex size-4 shrink-0 items-center justify-center rounded text-faint-foreground hover:text-foreground"
        >
          <ChevronRight className={cn("size-3 transition-transform duration-150", open && "rotate-90")} strokeWidth={2} />
        </button>
      ) : (
        <span className="w-4 shrink-0" />
      )}
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && (
        <span className={cn(
          "shrink-0 font-mono text-2xs tabular-nums",
          tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-faint-foreground",
        )}>
          {count}
        </span>
      )}
    </div>
  );
}

function SectionTitle({children, actions}: {children: React.ReactNode; actions?: React.ReactNode}) {
  return (
    <div className="flex h-7 items-center gap-1 px-2 pt-2">
      <span className="flex-1 text-xs font-medium text-muted-foreground">{children}</span>
      {actions}
    </div>
  );
}

function FolderRows({node, depth}: {node: FolderNode; depth: number}) {
  const expanded = useAssetsUi((state) => state.expanded);
  const collection = useAssetsUi((state) => state.collection);
  const setCollection = useAssetsUi((state) => state.setCollection);
  const toggleExpanded = useAssetsUi((state) => state.toggleExpanded);
  const manifest = useProject((state) => state.manifest);
  return (
    <>
      {node.children.map((child) => {
        const open = expanded.has(child.rel);
        const included = includedBy(manifest, child.rel) === child.rel;
        return (
          <div key={child.rel}>
            <Row
              depth={depth}
              active={collection.type === "folder" && collection.rel === child.rel}
              icon={<FolderGlyph className={included ? "text-cat-flow" : undefined} />}
              label={child.name}
              count={child.count || undefined}
              open={open}
              onToggle={child.children.length > 0 ? () => toggleExpanded(child.rel) : undefined}
              onClick={() => setCollection({type: "folder", rel: child.rel})}
              dropFolder={child.rel}
              title={child.rel}
            />
            {open && <FolderRows node={child} depth={depth + 1} />}
          </div>
        );
      })}
    </>
  );
}

export function Sidebar() {
  const t = useT(messages);
  const model = useAssetsModel();
  const {library, usage, tags, catalog} = model;
  const collection = useAssetsUi((state) => state.collection);
  const setCollection = useAssetsUi((state) => state.setCollection);
  const showIncluded = useAssetsUi((state) => state.showIncluded);
  const manifest = useProject((state) => state.manifest);
  const characters = useProject((state) => state.characters);
  const [openGroups, setOpenGroups] = useState<Set<LibraryCategory>>(new Set());
  const setDialogs = useAssetDialogs((state) => state.set);

  const is = (target: Collection) => sameCollection(collection, target);
  const go = (target: Collection) => setCollection(target);

  const health = useMemo(() => {
    const unused = usage
      ? library.entries.filter((entry) => entry.kind !== "other" && !usage.byRel.has(entry.rel) && !catalog.has(entry.rel) && (showIncluded || includedBy(manifest, entry.rel) === undefined)).length
      : undefined;
    const missing = usage ? groupBroken(usage.missing).length : undefined;
    let conflicts = usage ? groupBroken(usage.ambiguous).length : 0;
    for (const category of ["bg", "rule", "sprite", "voice", "bgm", "se", "ambience", "video"] as const) conflicts += library.index.collisions(category).length;
    const large = library.entries.filter(isLarge).length;
    return {unused, missing, conflicts, large};
  }, [library, usage, catalog, manifest, showIncluded]);

  const tagList = useMemo(() => allTags(tags), [tags]);
  const displayName = (alias: string) => characters.find((character) => character.alias === alias)?.displayName ?? alias;

  return (
    <>
      <PanelHeader title={t("ws.title")} subtitle={t("library.count", {count: library.entries.length})}>
        <IconButton icon={Settings2} label={t("roots.title")} onClick={() => setDialogs({roots: true})} />
      </PanelHeader>
      <PanelBody className="px-1.5 pb-3" role="tree">
        <SectionTitle>{t("sidebar.library")}</SectionTitle>
        <Row active={is({type: "all"})} icon={<Layers className="size-3.5 text-muted-foreground" strokeWidth={1.75} />} label={t("collection.all")} count={library.entries.length} onClick={() => go({type: "all"})} />
        {libraryCategories.map((category) => {
          const count = library.counts[category];
          const groups = library.groups[category];
          const grouped = groups && groups.size > 0;
          const open = openGroups.has(category);
          return (
            <div key={category}>
              <Row
                active={is({type: "category", category})}
                icon={<CategoryGlyph category={category} />}
                label={<span className={cn(count === 0 && "text-faint-foreground")}>{t(`category.${category}`)}</span>}
                count={count || undefined}
                open={open}
                onToggle={grouped ? () => setOpenGroups((current) => {
                  const next = new Set(current);
                  if (next.has(category)) next.delete(category);
                  else next.add(category);
                  return next;
                }) : undefined}
                onClick={() => go({type: "category", category})}
                title={t(`category.${category}.hint`)}
              />
              {open && grouped && [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([group, groupCount]) => (
                <Row
                  key={group}
                  depth={1}
                  active={is({type: "category", category, group})}
                  icon={<span className="size-1.5 shrink-0 rounded-full bg-white/25" />}
                  label={category === "sprite" ? displayName(group) : group}
                  count={groupCount}
                  onClick={() => go({type: "category", category, group})}
                />
              ))}
              {open && grouped && category === "sprite" && library.counts.sprite > [...groups.values()].reduce((sum, value) => sum + value, 0) && (
                <Row depth={1} active={is({type: "category", category, group: ""})} icon={<span className="size-1.5 shrink-0 rounded-full bg-white/10" />}
                  label={t("collection.unassigned")} onClick={() => go({type: "category", category, group: ""})} />
              )}
            </div>
          );
        })}
        <Row active={is({type: "catalog"})} icon={<BookMarked className="size-3.5 text-muted-foreground" strokeWidth={1.75} />} label={t("collection.catalog")} count={catalog.size || undefined} onClick={() => go({type: "catalog"})} title={t("collection.catalog.hint")} />

        <SectionTitle>{t("sidebar.health")}</SectionTitle>
        <Row active={is({type: "health", view: "missing"})} icon={<CircleAlert className={cn("size-3.5", health.missing ? "text-danger" : "text-muted-foreground")} strokeWidth={1.75} />}
          label={t("health.missing")} count={health.missing ?? "…"} tone={health.missing ? "danger" : undefined} onClick={() => go({type: "health", view: "missing"})} />
        <Row active={is({type: "health", view: "conflicts"})} icon={<Copy className={cn("size-3.5", health.conflicts ? "text-warning" : "text-muted-foreground")} strokeWidth={1.75} />}
          label={t("health.conflicts")} count={health.conflicts || undefined} tone={health.conflicts ? "warning" : undefined} onClick={() => go({type: "health", view: "conflicts"})} />
        <Row active={is({type: "health", view: "unused"})} icon={<CircleDashed className="size-3.5 text-muted-foreground" strokeWidth={1.75} />}
          label={t("health.unused")} count={health.unused ?? "…"} onClick={() => go({type: "health", view: "unused"})} />
        <Row active={is({type: "health", view: "large"})} icon={<HardDrive className="size-3.5 text-muted-foreground" strokeWidth={1.75} />}
          label={t("health.large")} count={health.large || undefined} onClick={() => go({type: "health", view: "large"})} />

        {tagList.length > 0 && (
          <>
            <SectionTitle>{t("sidebar.tags")}</SectionTitle>
            {tagList.map(({tag, count}) => (
              <Row key={tag} active={is({type: "tag", tag})} icon={<Hash className="size-3.5 text-muted-foreground" strokeWidth={1.75} />} label={tag} count={count} onClick={() => go({type: "tag", tag})} />
            ))}
          </>
        )}

        <SectionTitle actions={
          <IconButton icon={FolderPlus} label={t("action.newFolder")} shortcut="mod+shift+n" onClick={() => {
            const current = collection.type === "folder" ? collection.rel : "Assets";
            setDialogs({newFolder: {parent: current}});
          }} />
        }>
          {t("sidebar.folders")}
        </SectionTitle>
        {library.tree.children.length === 0 ? (
          <p className="px-3 py-2 text-2xs leading-relaxed text-faint-foreground">{t("folders.empty")}</p>
        ) : (
          <FolderRows node={library.tree} depth={0} />
        )}
      </PanelBody>
    </>
  );
}
