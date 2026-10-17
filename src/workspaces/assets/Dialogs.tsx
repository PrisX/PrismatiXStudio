import {useEffect, useMemo, useState, type ReactNode} from "react";
import {AlertTriangle, ArrowDown, ArrowUp, FileJson, FolderPlus, Loader2, Plus, Trash2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {historyStep} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import type {ProjectManifest} from "@/lib/project/types";
import {storyCategories} from "@/lib/assets/classify";
import type {MovePlan} from "@/lib/assets/moves";
import {normalizeRoot} from "@/lib/assets/names";
import {Picker} from "@/components/studio/fields";
import {IconButton, Pill} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {CategoryGlyph} from "./bits";
import {assetsHistory, createFolder, moveKeys, performPlan, planFor, relOf, trashKeys, useAssetDialogs} from "./actions";
import {useAssetsModel, type AssetsModel} from "./data";
import {folderOfKey, isFolderKey} from "./state";

const dialogClass = "glass-strong border-white/10 bg-popover";
const invalidName = /[<>:"/\\|?*\u0000-\u001f]/u;

// Reference preview ---------------------------------------------------------------

function stripPlan(plan: MovePlan): MovePlan {
  return {...plan, storyEdits: new Map(), jsonEdits: [], manifest: null, manifestChanges: [], editCount: 0, uiWarnings: []};
}

export function PlanPreview({plan, root}: {plan: MovePlan; root: string}) {
  const t = useT(messages);
  const rel = (path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);
  const lines = [...plan.storyEdits].flatMap(([file, edits]) => edits.map((edit) => ({file, ...edit})));
  const characters = plan.jsonEdits.filter((edit) => edit.kind === "character");
  const portraits = plan.jsonEdits.filter((edit) => edit.kind === "portrait");
  const nothing = lines.length === 0 && plan.jsonEdits.length === 0 && plan.manifestChanges.length === 0 && plan.uiWarnings.length === 0;
  if (nothing) return <p className="text-2xs leading-relaxed text-faint-foreground">{t("plan.nothing")}</p>;
  return (
    <div className="space-y-2.5">
      {lines.length > 0 && (
        <div className="space-y-1">
          <p className="text-2xs text-muted-foreground">{t("plan.storyLines", {count: lines.length, files: plan.storyEdits.size})}</p>
          <div className="well max-h-48 overflow-y-auto rounded-md p-1">
            {lines.slice(0, 120).map((line, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] gap-2 px-1.5 py-1 text-2xs">
                <span className="truncate text-faint-foreground" title={rel(line.file)}>{rel(line.file).split("/").pop()}:{line.line}</span>
                <span className="min-w-0 font-mono">
                  <span className="block truncate text-danger/80 line-through decoration-danger/40">{line.before}</span>
                  <span className="block truncate text-success">{line.after}</span>
                </span>
              </div>
            ))}
            {lines.length > 120 && <p className="px-1.5 py-1 text-2xs text-faint-foreground">{t("health.more", {count: lines.length - 120})}</p>}
          </div>
        </div>
      )}
      {(characters.length > 0 || portraits.length > 0) && (
        <p className="flex items-center gap-1.5 text-2xs text-muted-foreground">
          <FileJson className="size-3 text-faint-foreground" />
          {t("plan.json", {characters: characters.length, portraits: portraits.length})}
        </p>
      )}
      {plan.manifestChanges.length > 0 && (
        <div className="space-y-0.5">
          <p className="text-2xs text-muted-foreground">{t("plan.manifest")}</p>
          {plan.manifestChanges.slice(0, 12).map((change, index) => (
            <p key={index} className="truncate font-mono text-2xs text-faint-foreground">{change.key}: {change.before} → {change.after}</p>
          ))}
        </div>
      )}
      {plan.uiWarnings.length > 0 && (
        <div className="space-y-0.5 rounded-md border border-warning/25 bg-warning/8 p-2">
          <p className="flex items-center gap-1.5 text-2xs text-warning"><AlertTriangle className="size-3" /> {t("plan.ui")}</p>
          {plan.uiWarnings.slice(0, 8).map((warning, index) => (
            <p key={index} className="truncate font-mono text-2xs text-muted-foreground">{rel(warning.file)} · {warning.literal}</p>
          ))}
        </div>
      )}
    </div>
  );
}

// Rename -----------------------------------------------------------------------

function RenameDialog({model, keyValue, onClose}: {model: AssetsModel; keyValue: string; onClose(): void}) {
  const t = useT(messages);
  const folder = isFolderKey(keyValue);
  const rel = relOf(model, keyValue);
  const slash = rel.lastIndexOf("/");
  const parent = slash >= 0 ? rel.slice(0, slash) : "";
  const fullName = rel.slice(slash + 1);
  const extension = folder ? "" : /\.[^.]+$/u.exec(fullName)?.[0] ?? "";
  const initial = folder ? fullName : fullName.slice(0, fullName.length - extension.length);
  const [name, setName] = useState(initial);
  const [update, setUpdate] = useState(true);
  const [plan, setPlan] = useState<MovePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const target = [parent, `${name.trim()}${extension}`].filter(Boolean).join("/");
  const unchanged = name.trim() === initial;
  const error = !name.trim() ? t("rename.empty")
    : invalidName.test(name) ? t("rename.invalid")
    : !unchanged && target.toLowerCase() !== rel.toLowerCase() && (model.library.allRel.has(target) || model.library.folders.has(target)) ? t("rename.exists")
    : null;

  useEffect(() => {
    if (error || unchanged) {
      setPlan(null);
      return;
    }
    const timer = setTimeout(() => setPlan(planFor(model, [{from: rel, to: target, directory: folder}])), 200);
    return () => clearTimeout(timer);
  }, [error, unchanged, model, rel, target, folder]);

  const apply = async () => {
    if (!plan || error) return;
    setBusy(true);
    await performPlan(model, update ? plan : stripPlan(plan), t("toast.renamed", {name: `${name.trim()}${extension}`}));
    setBusy(false);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-xl")}>
        <DialogHeader>
          <DialogTitle>{folder ? t("rename.folderTitle") : t("rename.title")}</DialogTitle>
          <DialogDescription className="truncate font-mono text-2xs">{rel}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-0">
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.target.select()}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) void apply();
              }}
              className={cn("field h-8 min-w-0 flex-1 rounded-md px-2.5 text-sm text-foreground outline-none", extension && "rounded-r-none")}
              aria-invalid={Boolean(error)}
            />
            {extension && <span className="well flex h-8 items-center rounded-r-md border-l-0 px-2 font-mono text-xs text-faint-foreground">{extension}</span>}
          </div>
          {error && !unchanged && <p className="text-2xs text-danger">{error}</p>}
          {plan && (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Checkbox checked={update} onCheckedChange={(value) => setUpdate(value === true)} />
                {t("rename.updateReferences")}
              </label>
              {update && <PlanPreview plan={plan} root={model.root} />}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("action.cancel")}</Button>
          <Button onClick={() => void apply()} disabled={busy || !plan || Boolean(error)}>
            {busy && <Loader2 className="animate-spin" />}
            {plan && update && plan.editCount + plan.jsonEdits.length > 0 ? t("rename.applyWithRefs", {count: plan.editCount + plan.jsonEdits.length}) : t("action.rename")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Move review ------------------------------------------------------------------

function MoveDialog({model, plan, label, onClose}: {model: AssetsModel; plan: MovePlan; label: string; onClose(): void}) {
  const t = useT(messages);
  const [update, setUpdate] = useState(true);
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    setBusy(true);
    await performPlan(model, update ? plan : stripPlan(plan), label);
    setBusy(false);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-xl")}>
        <DialogHeader>
          <DialogTitle>{t("move.title", {count: plan.moves.length})}</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        {plan.conflicts.length > 0 && (
          <p className="rounded-md bg-danger/10 px-3 py-2 text-2xs text-danger">{t("move.conflicts", {names: plan.conflicts.slice(0, 4).join(", ")})}</p>
        )}
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Checkbox checked={update} onCheckedChange={(value) => setUpdate(value === true)} />
          {t("rename.updateReferences")}
        </label>
        {update && <PlanPreview plan={plan} root={model.root} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("action.cancel")}</Button>
          <Button onClick={() => void apply()} disabled={busy || plan.conflicts.length > 0}>
            {busy && <Loader2 className="animate-spin" />}
            {t("move.apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Delete -----------------------------------------------------------------------

function DeleteDialog({model, keys, onClose}: {model: AssetsModel; keys: string[]; onClose(): void}) {
  const t = useT(messages);
  const [busy, setBusy] = useState(false);
  const summary = useMemo(() => {
    let files = 0;
    let used = 0;
    let places = 0;
    for (const key of keys) {
      const entries = isFolderKey(key)
        ? model.library.entries.filter((entry) => entry.rel.startsWith(`${folderOfKey(key)}/`))
        : [model.library.byPath.get(key)].filter((entry) => entry !== undefined);
      for (const entry of entries) {
        files += 1;
        const count = model.usage?.byRel.get(entry.rel)?.length ?? 0;
        if (count > 0) {
          used += 1;
          places += count;
        }
      }
    }
    return {files, used, places};
  }, [keys, model]);
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-md")}>
        <DialogHeader>
          <DialogTitle>{t("delete.title", {count: keys.length})}</DialogTitle>
          <DialogDescription>{t("delete.body", {files: summary.files})}</DialogDescription>
        </DialogHeader>
        <div className="well max-h-32 overflow-y-auto rounded-md p-2">
          {keys.slice(0, 40).map((key) => <p key={key} className="truncate font-mono text-2xs text-muted-foreground">{relOf(model, key)}{isFolderKey(key) ? "/" : ""}</p>)}
          {keys.length > 40 && <p className="text-2xs text-faint-foreground">{t("health.more", {count: keys.length - 40})}</p>}
        </div>
        {summary.used > 0 && (
          <p className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning/8 px-3 py-2 text-2xs leading-relaxed text-muted-foreground">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
            {t("delete.used", {files: summary.used, places: summary.places})}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("action.cancel")}</Button>
          <Button variant="destructive" disabled={busy} onClick={async () => {
            setBusy(true);
            await trashKeys(model, keys);
            setBusy(false);
            onClose();
          }}>
            {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
            {t("delete.apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// New folder -------------------------------------------------------------------

function NewFolderDialog({model, parent, onClose}: {model: AssetsModel; parent: string; onClose(): void}) {
  const t = useT(messages);
  const [name, setName] = useState("");
  const [location, setLocation] = useState(parent);
  const target = [location, name.trim()].filter(Boolean).join("/");
  const error = !name.trim() ? null : invalidName.test(name) ? t("rename.invalid") : model.library.folders.has(target) || model.library.allRel.has(target) ? t("rename.exists") : null;
  const folders = useMemo(() => [...model.library.folders.keys()].filter(Boolean).sort().map((value) => ({value, label: value})), [model.library]);
  const create = async () => {
    if (!name.trim() || error) return;
    await createFolder(model, location, name);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-md")}>
        <DialogHeader>
          <DialogTitle>{t("action.newFolder")}</DialogTitle>
          <DialogDescription>{t("newFolder.body")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Picker value={location || undefined} options={folders} onCommit={(value) => setLocation(value ?? "")} placeholder={t("newFolder.location")} emptyLabel="/" />
          <input
            autoFocus
            value={name}
            placeholder={t("newFolder.placeholder")}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) void create();
            }}
            className="field h-8 w-full rounded-md px-2.5 text-sm text-foreground outline-none placeholder:text-faint-foreground"
          />
          {error && <p className="text-2xs text-danger">{error}</p>}
          {name.trim() && !error && <p className="truncate font-mono text-2xs text-faint-foreground">{target}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("action.cancel")}</Button>
          <Button onClick={() => void create()} disabled={!name.trim() || Boolean(error)}><FolderPlus /> {t("action.create")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Move to ----------------------------------------------------------------------

function MoveToDialog({model, keys, onClose}: {model: AssetsModel; keys: string[]; onClose(): void}) {
  const t = useT(messages);
  const [folder, setFolder] = useState<string | undefined>(undefined);
  const folders = useMemo(() => [...model.library.folders.keys()].filter(Boolean).sort().map((value) => ({value, label: value})), [model.library]);
  const apply = () => {
    if (folder === undefined) return;
    onClose();
    void moveKeys(model, keys, folder);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-md")}>
        <DialogHeader>
          <DialogTitle>{t("move.title", {count: keys.length})}</DialogTitle>
          <DialogDescription>{t("moveTo.body")}</DialogDescription>
        </DialogHeader>
        <Picker value={folder} options={folders} allowCustom onCommit={setFolder} placeholder={t("newFolder.location")} emptyLabel="/" />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("action.cancel")}</Button>
          <Button onClick={apply} disabled={folder === undefined}>{t("move.apply")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Story roots and resource includes ---------------------------------------------------

function RootList({items, onChange, options, missing, placeholder}: {
  items: string[];
  onChange(items: string[]): void;
  options: {value: string; label: string}[];
  missing: (value: string) => boolean;
  placeholder: string;
}) {
  const t = useT(messages);
  const move = (index: number, delta: number) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item!);
    onChange(next);
  };
  return (
    <div className="space-y-1">
      {items.map((item, index) => (
        <div key={`${item}-${index}`} className="group flex h-7 items-center gap-1 rounded-md bg-white/[0.03] pr-0.5 pl-2">
          <span className="w-4 shrink-0 font-mono text-2xs text-faint-foreground tabular-nums">{index + 1}</span>
          <span className={cn("min-w-0 flex-1 truncate font-mono text-2xs", missing(item) ? "text-danger" : "text-muted-foreground")} title={missing(item) ? t("roots.missingFolder") : item}>{item}</span>
          <IconButton icon={ArrowUp} label={t("roots.up")} disabled={index === 0} onClick={() => move(index, -1)} className="size-6" />
          <IconButton icon={ArrowDown} label={t("roots.down")} disabled={index === items.length - 1} onClick={() => move(index, 1)} className="size-6" />
          <IconButton icon={X} label={t("roots.remove")} onClick={() => onChange(items.filter((_, position) => position !== index))} className="size-6" />
        </div>
      ))}
      <Picker
        value={undefined}
        options={options.filter((option) => !items.includes(option.value))}
        allowCustom
        onCommit={(value) => value && onChange([...items, normalizeRoot(value)])}
        placeholder={placeholder}
        className="h-7"
        renderValue={() => <span className="flex items-center gap-1.5 text-faint-foreground"><Plus className="size-3" /> {placeholder}</span>}
      />
    </div>
  );
}

function RootsDialog({model, onClose}: {model: AssetsModel; onClose(): void}) {
  const t = useT(messages);
  const manifest = useProject((state) => state.manifest);
  const [roots, setRoots] = useState<Record<string, string[]>>(() => structuredClone((manifest?.storyAssets ?? {}) as Record<string, string[]>));
  const [includes, setIncludes] = useState<string[]>(() => [...(manifest?.resourceIncludes ?? [])]);
  const [busy, setBusy] = useState(false);
  const folders = useMemo(() => [...model.library.folders.keys()].filter(Boolean).sort().map((value) => ({value, label: value})), [model.library]);
  const missing = (value: string) => !model.library.folders.has(normalizeRoot(value)) && !model.library.allRel.has(normalizeRoot(value));
  const save = async () => {
    setBusy(true);
    await historyStep(assetsHistory, t("roots.title"), () => useProject.getState().updateManifest((current) => {
      const next: ProjectManifest = {...current};
      const cleaned = Object.fromEntries(Object.entries(roots).filter(([, list]) => list.length > 0));
      if (Object.keys(cleaned).length > 0) next.storyAssets = cleaned;
      else delete next.storyAssets;
      if (includes.length > 0) next.resourceIncludes = includes;
      else delete next.resourceIncludes;
      return next;
    }));
    setBusy(false);
    onClose();
  };
  const section = (title: ReactNode, body: ReactNode, hint?: string) => (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">{title}</div>
      {hint && <p className="text-2xs leading-relaxed text-faint-foreground">{hint}</p>}
      {body}
    </div>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={cn(dialogClass, "max-h-[86vh] sm:max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto]")}>
        <DialogHeader>
          <DialogTitle>{t("roots.title")}</DialogTitle>
          <DialogDescription>{t("roots.body")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-6 min-h-0 space-y-4 overflow-y-auto px-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {storyCategories.map((category) => (
              <div key={category}>
                {section(
                  <>
                    <CategoryGlyph category={category} />
                    <span className="text-xs text-foreground">{t(`category.${category}`)}</span>
                    <code className="font-mono text-2xs text-faint-foreground">storyAssets.{category}</code>
                  </>,
                  <RootList items={roots[category] ?? []} onChange={(list) => setRoots({...roots, [category]: list})} options={folders} missing={missing} placeholder={t("roots.add")} />,
                )}
              </div>
            ))}
          </div>
          <div className="hairline-t pt-4">
            {section(
              <>
                <span className="text-xs text-foreground">{t("roots.includes")}</span>
                <code className="font-mono text-2xs text-faint-foreground">resourceIncludes</code>
                {includes.length > 0 && <Pill>{includes.length}</Pill>}
              </>,
              <RootList items={includes} onChange={setIncludes} options={folders} missing={missing} placeholder={t("roots.addInclude")} />,
              t("roots.includesHint"),
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{t("action.cancel")}</Button>
          <Button onClick={() => void save()} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t("action.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AssetDialogs() {
  const model = useAssetsModel();
  const {rename, move, remove, newFolder, roots, moveTo, set} = useAssetDialogs();
  return (
    <>
      {rename && <RenameDialog model={model} keyValue={rename.key} onClose={() => set({rename: null})} />}
      {move && <MoveDialog model={model} plan={move.plan} label={move.label} onClose={() => set({move: null})} />}
      {remove && <DeleteDialog model={model} keys={remove.keys} onClose={() => set({remove: null})} />}
      {newFolder && <NewFolderDialog model={model} parent={newFolder.parent} onClose={() => set({newFolder: null})} />}
      {moveTo && <MoveToDialog model={model} keys={moveTo.keys} onClose={() => set({moveTo: null})} />}
      {roots && <RootsDialog model={model} onClose={() => set({roots: false})} />}
    </>
  );
}
