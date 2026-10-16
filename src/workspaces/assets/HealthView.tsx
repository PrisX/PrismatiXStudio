import {useMemo, useState} from "react";
import {ChevronRight, CircleCheck, CornerDownRight, Loader2, Pencil} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {t as translate, useT} from "@/lib/i18n";
import {assets as messages} from "@/lib/i18n/messages/assets";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import type {AssetCategory} from "@/lib/story/catalog";
import {isStoryCategory, storyCategories} from "@/lib/assets/classify";
import {editStoryFile, type StoryEdit} from "@/lib/assets/moves";
import {encodeLike} from "@/lib/assets/references";
import {useAssetScan} from "@/lib/assets/scan";
import {groupBroken, type BrokenRef} from "@/lib/assets/usage";
import {Picker, type PickerOption} from "@/components/studio/fields";
import {EmptyState, Pill} from "@/components/studio/primitives";
import {CategoryGlyph} from "./bits";
import {useAssetDialogs} from "./actions";
import {useAssetsModel, type AssetsModel} from "./data";

// Story names that lead nowhere, and names that lead to several files.

const MAX_GROUPS = 400;
const MAX_LINES = 200;

function basename(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Rewrites every reference in `refs` to name `rel`. */
async function replaceRefs(model: AssetsModel, refs: BrokenRef[], category: AssetCategory | null, rel: string) {
  const name = category ? model.library.index.shortName(category, rel) : rel;
  const byFile = new Map<string, StoryEdit[]>();
  for (const {ref} of refs) {
    const next = encodeLike(ref.raw, name);
    const list = byFile.get(ref.file) ?? [];
    list.push({line: ref.line, start: ref.start, end: ref.end, raw: ref.raw, next, before: ref.text, after: ref.text.replace(ref.raw, next)});
    byFile.set(ref.file, list);
  }
  const originals = new Map<string, string>();
  let applied = 0;
  for (const [file, edits] of byFile) {
    const result = await editStoryFile(file, edits);
    if (result.applied > 0) originals.set(file, result.original);
    applied += result.applied;
  }
  await useProject.getState().saveAll();
  void useAssetScan.getState().scan();
  toast.success(translate(messages, "toast.replaced", {count: applied, name}), {
    action: {
      label: translate(messages, "action.undo"),
      onClick: () => {
        for (const [file, text] of originals) useProject.getState().setText(file, text);
        void useProject.getState().saveAll().then(() => useAssetScan.getState().scan());
      },
    },
  });
}

function RefLine({item}: {item: BrokenRef}) {
  const root = useProject((state) => state.root) ?? "";
  const rel = item.ref.file.startsWith(`${root}/`) ? item.ref.file.slice(root.length + 1) : item.ref.file;
  return (
    <button
      type="button"
      onClick={() => useNav.getState().show({workspace: "story", path: item.ref.file, line: item.ref.line})}
      className="grid w-full grid-cols-[minmax(0,180px)_44px_minmax(0,1fr)] items-center gap-2 rounded px-2 py-1 text-left text-2xs hover:bg-white/[0.05]"
      title={rel}
    >
      <span className="truncate text-muted-foreground">{basename(rel)}</span>
      <span className="text-right font-mono text-faint-foreground tabular-nums">{item.ref.line}</span>
      <span className="truncate font-mono text-muted-foreground">{item.ref.text}</span>
    </button>
  );
}

function ReplacementPicker({category, onPick, label}: {category: AssetCategory | null; onPick(rel: string): void; label: string}) {
  const model = useAssetsModel();
  const options = useMemo<PickerOption[]>(() => {
    const entries = model.library.entries.filter((entry) => (category === null ? entry.kind === "font" : entry.categories.includes(category) || entry.storyCategory === category));
    return entries.map((entry) => ({
      value: entry.rel,
      label: category ? model.library.index.shortName(category, entry.rel) : entry.rel,
      detail: entry.dir,
      keywords: entry.rel,
    }));
  }, [model, category]);
  return <Picker value={undefined} options={options} onCommit={(value) => value && onPick(value)} placeholder={label} className="h-6 w-44" />;
}

function BrokenGroup({group, kind}: {group: ReturnType<typeof groupBroken>[number]; kind: "missing" | "ambiguous"}) {
  const t = useT(messages);
  const model = useAssetsModel();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = group.refs[0]!;
  const candidates = first.lookup.kind === "ambiguous" ? first.lookup.candidates : [];
  const roots = first.lookup.kind === "missing" ? first.lookup.roots : [];
  const files = new Set(group.refs.map((item) => item.ref.file)).size;
  const pick = async (rel: string) => {
    setBusy(true);
    try {
      await replaceRefs(model, group.refs, group.category, rel);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="hairline-b">
      <div className="flex min-h-10 items-center gap-2 px-3 py-1.5">
        <button type="button" onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronRight className={cn("size-3 shrink-0 text-faint-foreground transition-transform duration-150", open && "rotate-90")} strokeWidth={2} />
          {group.category && isStoryCategory(group.category) ? <CategoryGlyph category={group.category} /> : <span className="size-3.5" />}
          <span className="truncate font-mono text-xs text-foreground">{group.written}</span>
          <span className="shrink-0 text-2xs text-faint-foreground">{group.category ?? ""}</span>
          <span className="ml-1 shrink-0 text-2xs text-faint-foreground">{t("health.refsIn", {count: group.refs.length, files})}</span>
        </button>
        {busy && <Loader2 className="size-3.5 animate-spin text-faint-foreground" />}
        {kind === "missing" ? (
          <ReplacementPicker category={group.category} onPick={(rel) => void pick(rel)} label={t("health.pickReplacement")} />
        ) : (
          <Picker
            value={undefined}
            options={candidates.map((rel) => ({value: rel, label: rel}))}
            onCommit={(value) => value && void pick(value)}
            placeholder={t("health.chooseFile")}
            className="h-6 w-44"
          />
        )}
      </div>
      {open && (
        <div className="space-y-1 px-3 pb-2 pl-9">
          {kind === "missing" && (
            <p className="text-2xs leading-relaxed text-faint-foreground">
              {roots.length > 0 ? t("health.missing.roots", {roots: roots.join(", ")}) : t("health.missing.noRoots")}
            </p>
          )}
          {kind === "ambiguous" && (
            <div className="space-y-0.5">
              <p className="text-2xs leading-relaxed text-faint-foreground">{t("health.ambiguous.explain")}</p>
              {candidates.map((rel) => <p key={rel} className="truncate font-mono text-2xs text-muted-foreground">{rel}</p>)}
            </div>
          )}
          <div className="well rounded-md p-1">
            {group.refs.slice(0, MAX_LINES).map((item, index) => <RefLine key={index} item={item} />)}
            {group.refs.length > MAX_LINES && <p className="px-2 py-1 text-2xs text-faint-foreground">{t("health.more", {count: group.refs.length - MAX_LINES})}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function HealthView({view}: {view: "missing" | "conflicts"}) {
  const t = useT(messages);
  const model = useAssetsModel();
  const status = useAssetScan((state) => state.status);
  const progress = useAssetScan((state) => state.progress);
  const setDialogs = useAssetDialogs((state) => state.set);
  const missing = useMemo(() => (model.usage ? groupBroken(model.usage.missing) : []), [model.usage]);
  const ambiguous = useMemo(() => (model.usage ? groupBroken(model.usage.ambiguous) : []), [model.usage]);
  const collisions = useMemo(() => storyCategories.flatMap((category) => model.library.index.collisions(category).map((item) => ({...item, category}))), [model.library]);

  if (!model.usage) {
    return (
      <EmptyState
        icon={Loader2}
        title={t("scan.running")}
        description={progress.total > 0 ? t("scan.progress", {done: progress.done, total: progress.total}) : undefined}
      />
    );
  }

  if (view === "missing") {
    if (missing.length === 0) return <EmptyState icon={CircleCheck} title={t("empty.missing.title")} description={t("empty.missing.body", {count: model.usage.storyRefs})} />;
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="hairline-b px-3 py-2 text-2xs leading-relaxed text-muted-foreground">{t("health.missing.explain")}</p>
        {missing.slice(0, MAX_GROUPS).map((group) => <BrokenGroup key={group.key} group={group} kind="missing" />)}
        {missing.length > MAX_GROUPS && <p className="px-3 py-2 text-2xs text-faint-foreground">{t("health.more", {count: missing.length - MAX_GROUPS})}</p>}
        {status === "scanning" && <p className="px-3 py-2 text-2xs text-faint-foreground">{t("scan.progress", {done: progress.done, total: progress.total})}</p>}
      </div>
    );
  }

  if (ambiguous.length === 0 && collisions.length === 0) return <EmptyState icon={CircleCheck} title={t("empty.conflicts.title")} description={t("empty.conflicts.body")} />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {ambiguous.length > 0 && (
        <>
          <div className="hairline-b flex items-center gap-2 px-3 py-2">
            <Pill tone="danger">PXSTORY1161</Pill>
            <span className="text-2xs leading-relaxed text-muted-foreground">{t("health.ambiguous.title")}</span>
          </div>
          {ambiguous.slice(0, MAX_GROUPS).map((group) => <BrokenGroup key={group.key} group={group} kind="ambiguous" />)}
        </>
      )}
      {collisions.length > 0 && (
        <>
          <div className="hairline-b px-3 py-2">
            <p className="text-xs text-foreground">{t("health.collisions.title")}</p>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">{t("health.collisions.explain")}</p>
          </div>
          {collisions.slice(0, MAX_GROUPS).map((item) => (
            <div key={`${item.category}:${item.root}:${item.name}`} className="hairline-b flex items-start gap-2 px-3 py-2">
              {isStoryCategory(item.category) && <CategoryGlyph category={item.category} className="mt-0.5" />}
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2">
                  <span className="font-mono text-xs text-foreground">{item.name}</span>
                  <span className="truncate text-2xs text-faint-foreground">{item.category} · {item.root}</span>
                </p>
                {item.files.map((rel) => (
                  <div key={rel} className="group flex items-center gap-2">
                    <CornerDownRight className="size-3 shrink-0 text-faint-foreground" />
                    <span className="truncate font-mono text-2xs text-muted-foreground">{rel}</span>
                    <span className="truncate font-mono text-2xs text-muted-foreground">{model.library.index.shortName(item.category, rel)}</span>
                    <button
                      type="button"
                      onClick={() => setDialogs({rename: {key: `${model.root}/${rel}`}})}
                      className="ml-auto flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-2xs text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] hover:text-foreground"
                    >
                      <Pencil className="size-3" /> {t("action.rename")}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
