import {useMemo, useState} from "react";
import {toast} from "sonner";
import {Blocks, CornerDownRight, Pencil, SquarePen, Trash2} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {join, useProject} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {findCalls, reservedStoryNames, useProjectStories, type ProjectStory} from "@/lib/extensions/stories";
import {macrosOfText, macroWords, renameMacroIn, withoutMacro, type MacroInfo} from "@/lib/story/macros";
import {normalizeStoryName} from "@/lib/story/sdk/story-syntax.js";
import {allCommandSpecs} from "@/lib/story/catalog";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {TextInput} from "@/components/studio/fields";
import {IconButton} from "@/components/studio/primitives";
import {PageHeader} from "@/components/studio/form-bits";

// Project → 自訂指令: the commands the project made of its own Story lines
// (typed macros). Each shows what it does (the comment lines above it, in
// the interface language when they give one), how many lines use it, and
// three actions: rename (every call follows), edit (跳轉 to its lines in the
// Story editor) and delete (at once when nothing uses it; otherwise the
// dialog lists every use, each one click away).

const namePattern = /^[\p{ID_Start}][\p{ID_Continue}-]*$/u;

export function CommandsSection() {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const stories = useProjectStories();
  const root = useProject((state) => state.root) ?? "";
  const macros = useMemo(() => {
    const seen = new Set<string>();
    return [...stories].sort((a, b) => Number(b.shared) - Number(a.shared))
      .flatMap((story) => (story.text === null ? [] : macrosOfText(story.text, story.rel, story.shared)))
      .filter((macro) => !seen.has(macro.name) && seen.add(macro.name));
  }, [stories]);
  // A scene's own command is called from that file only; a shared one from every Story.
  const uses = useMemo(() => new Map(macros.map((macro) => [macro.name, findCalls(macro.shared ? stories : stories.filter((story) => story.rel === macro.rel), macro.name)
    .filter((call) => !call.text.startsWith("[macro"))])), [macros, stories]);
  const title = (macro: MacroInfo) => macroWords(macro, locale).label ?? macro.name;
  const [renaming, setRenaming] = useState<MacroInfo | null>(null);
  const [removing, setRemoving] = useState<MacroInfo | null>(null);

  const removingUses = removing ? uses.get(removing.name) ?? [] : [];
  const rewrite = (story: ProjectStory, text: string) => useProject.getState().setText(story.path, text, {immediate: true});

  return (
    <div className="pb-10">
      <PageHeader title={t("commands.title")} description={t("commands.description")} />
      <div className="space-y-1 px-6">
        {macros.length === 0 && (
          <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-edge-strong px-4 py-8 text-center">
            <Blocks className="size-5 text-muted-foreground" strokeWidth={1.5} />
            <p className="text-sm text-muted-foreground">{t("commands.empty")}</p>
          </div>
        )}
        {macros.map((macro) => {
          const count = uses.get(macro.name)?.length ?? 0;
          return (
            <div key={macro.name} className="flex items-center gap-3 rounded-md border border-edge px-3 py-2">
              <Blocks className="size-4 shrink-0 text-cat-system" strokeWidth={1.75} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground" title={macro.description}>{title(macro)}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {title(macro) !== macro.name ? `${macro.name} · ` : ""}{t("commands.uses", {count})} · {t("commands.fields", {count: macro.params.length})}
                </p>
              </div>
              <IconButton icon={Pencil} label={t("commands.rename")} onClick={() => setRenaming(macro)} />
              <IconButton icon={SquarePen} label={t("commands.edit")} onClick={() => useNav.getState().show({workspace: "story", path: join(root, macro.rel), line: macro.line})} />
              <IconButton icon={Trash2} label={t("commands.delete")} onClick={() => setRemoving(macro)} />
            </div>
          );
        })}
      </div>
      <RenameDialog
        macro={renaming}
        onClose={() => setRenaming(null)}
        onRename={(macro, to) => {
          let files = 0;
          for (const story of stories) {
            if (story.text === null || (!macro.shared && story.rel !== macro.rel)) continue;
            const next = renameMacroIn(story.text, macro.name, to, story.rel === macro.rel);
            if (next !== story.text) {
              rewrite(story, next);
              files += 1;
            }
          }
          toast.success(t("commands.renamed", {name: to, count: uses.get(macro.name)?.length ?? 0, files}));
          setRenaming(null);
        }}
      />
      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent className="max-w-[26rem]">
          <DialogHeader>
            <DialogTitle>{t("commands.deleteTitle", {name: removing ? title(removing) : ""})}</DialogTitle>
            <DialogDescription>
              {removingUses.length > 0 ? t("commands.deleteUsed", {count: removingUses.length}) : t("commands.deleteUnused")}
            </DialogDescription>
          </DialogHeader>
          {removingUses.length > 0 && (
            <ul className="max-h-56 space-y-0.5 overflow-y-auto">
              {removingUses.map((use, at) => (
                <li key={at}>
                  <button
                    type="button"
                    title={t("commands.jump")}
                    onClick={() => {
                      setRemoving(null);
                      useNav.getState().show({workspace: "story", path: use.path, line: use.line});
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-white/[0.05]"
                  >
                    <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{use.rel}:{use.line}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{use.text}</span>
                    {use.inMacro && <span className="shrink-0 text-sm text-faint-foreground">{t("commands.useIn", {command: use.inMacro})}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>{t("commands.cancel")}</Button>
            <Button variant="destructive" onClick={() => {
              const story = stories.find((item) => item.rel === removing?.rel);
              if (removing && story?.text) {
                rewrite(story, withoutMacro(story.text, removing));
                toast(t("commands.deleted", {name: title(removing)}));
              }
              setRemoving(null);
            }}>{removingUses.length > 0 ? t("commands.deleteAnyway") : t("commands.delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RenameDialog({macro, onClose, onRename}: {macro: MacroInfo | null; onClose(): void; onRename(macro: MacroInfo, to: string): void}) {
  const t = useT(messages);
  const [name, setName] = useState("");
  const to = normalizeStoryName(name.trim());
  const taken = to !== "" && to !== macro?.name && (reservedStoryNames.has(to) || allCommandSpecs().some((spec) => spec.name === to));
  const bad = to !== "" && !namePattern.test(to);
  return (
    <Dialog open={macro !== null} onOpenChange={(open) => {
      if (!open) {
        setName("");
        onClose();
      }
    }}>
      <DialogContent className="max-w-[26rem]">
        <DialogHeader>
          <DialogTitle>{t("commands.renameTitle")}</DialogTitle>
          <DialogDescription>{t("commands.renameHint")}</DialogDescription>
        </DialogHeader>
        <TextInput value={name} placeholder={macro?.name} onCommit={setName} />
        {(taken || bad) && <p className="text-sm text-warning">{t(taken ? "commands.nameTaken" : "commands.nameBad")}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("commands.cancel")}</Button>
          <Button disabled={!macro || to === "" || to === macro.name || taken || bad} onClick={() => {
            if (macro) onRename(macro, to);
            setName("");
          }}>{t("commands.rename")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
