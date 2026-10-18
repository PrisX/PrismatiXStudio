import {useMemo, useState} from "react";
import {toast} from "sonner";
import {Asterisk, BookOpen, FileText, Loader2, Split} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {cli} from "@/lib/host/bridge";
import {common} from "@/lib/i18n/messages/common";
import {useProject} from "@/lib/project/store";
import {CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList} from "@/components/ui/command";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, TextInput, inputClass} from "@/components/studio/fields";
import {revealLine, useEditor} from "./controller";
import {outlineOf} from "./Navigator";

// Jump to label (Ctrl+L) and the new-scene dialog. The keyboard cheatsheet is
// Studio-wide (src/components/shell/Cheatsheet.tsx) and lists keymap.ts.

export function JumpDialog({onOpenScene}: {onOpenScene(path: string): void}) {
  const t = useT(story);
  const open = useEditor((state) => state.jumpOpen);
  const scenes = useProject((state) => state.scenes);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const outline = useMemo(() => (open ? outlineOf() : []), [open]);
  const close = () => useEditor.setState({jumpOpen: false});
  return (
    <CommandDialog open={open} onOpenChange={(value) => useEditor.setState({jumpOpen: value})} title={t("action.jumpLabel")} description={t("jump.placeholder")} className="glass-strong max-w-[560px] border-white/10 bg-popover">
      <CommandInput placeholder={t("jump.placeholder")} />
      <CommandList className="max-h-[380px]">
        <CommandEmpty>{t("jump.empty")}</CommandEmpty>
        {outline.length > 0 && (
          <CommandGroup heading={t("nav.outline")}>
            {outline.map((item, index) => {
              const Icon = item.kind === "label" ? Asterisk : item.kind === "chapter" ? BookOpen : Split;
              return (
                <CommandItem
                  key={`${item.line}-${index}`}
                  value={`${item.kind} ${item.title} ${item.line}`}
                  onSelect={() => {
                    close();
                    requestAnimationFrame(() => revealLine(item.line));
                  }}
                >
                  <Icon strokeWidth={1.75} className="text-cat-flow" />
                  <span className={item.kind === "label" ? "font-mono" : undefined}>{item.title}</span>
                  <span className="ml-auto font-mono text-2xs text-faint-foreground">{item.line}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}
        <CommandGroup heading={t("nav.title")}>
          {scenes.map((scene) => (
            <CommandItem
              key={scene.id}
              value={`scene ${scene.title} ${scene.id}`}
              onSelect={() => {
                close();
                onOpenScene(scene.path);
              }}
            >
              <FileText strokeWidth={1.75} />
              <span>{scene.title}</span>
              <span className="ml-auto font-mono text-2xs text-faint-foreground">{scene.id}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

export function NewSceneDialog({open, onOpenChange, onCreated}: {open: boolean; onOpenChange(open: boolean): void; onCreated(sceneId: string): void}) {
  const t = useT(story);
  const tc = useT(common);
  const root = useProject((state) => state.root);
  const index = useProject((state) => state.storyIndex);
  const scenes = useProject((state) => state.scenes);
  const [id, setId] = useState("");
  const [title, setTitle] = useState("");
  const [chapter, setChapter] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const trimmed = id.trim();
  const invalid = trimmed !== "" && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(trimmed);
  const exists = scenes.some((scene) => scene.id === trimmed);
  const chapterId = chapter ?? index?.chapters[index.chapters.length - 1]?.id;

  const create = async () => {
    if (!root || !trimmed || invalid || exists) return;
    setBusy(true);
    try {
      const args = ["add", "scene", trimmed, "--project", root];
      if (title.trim()) args.push("--title", title.trim());
      if (chapterId) args.push("--chapter", chapterId);
      const result = await cli.exec(args, {projectRoot: root, timeoutMs: 60_000});
      if (result.code !== 0) {
        const message = result.records.find((record) => record.message)?.message ?? (result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`);
        throw new Error(message);
      }
      await useProject.getState().reload();
      toast(t("newScene.created", {id: trimmed}));
      onOpenChange(false);
      setId("");
      setTitle("");
      onCreated(trimmed);
    } catch (error) {
      toast.error(t("newScene.failed", {message: (error as Error).message}));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-[420px] gap-0 border-white/10 bg-popover p-0 sm:max-w-[420px]">
        <DialogHeader className="hairline-b px-5 py-4 text-left">
          <DialogTitle className="text-sm font-medium">{t("newScene.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("newScene.description")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3 px-5 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <Field label={t("newScene.id")} hint={invalid ? <span className="text-danger">{t("newScene.invalidId")}</span> : exists ? <span className="text-danger">{t("newScene.exists")}</span> : t("newScene.idHint")}>
            <input autoFocus value={id} onChange={(event) => setId(event.target.value)} spellCheck={false} className={`${inputClass} font-mono`} />
          </Field>
          <Field label={t("newScene.sceneTitle")}>
            <TextInput value={title} live onCommit={setTitle} />
          </Field>
          {index && (
            <Field label={t("newScene.chapter")}>
              <Picker
                value={chapterId}
                onCommit={setChapter}
                emptyLabel={t("newScene.noChapter")}
                options={index.chapters.map((item) => ({value: item.id, label: item.title, detail: item.id}))}
              />
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => onOpenChange(false)} className="h-7 rounded-md px-3 text-xs text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
              {tc("action.cancel")}
            </button>
            <button
              type="submit"
              disabled={!trimmed || invalid || exists || busy}
              className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-40"
            >
              {busy && <Loader2 className="size-3 animate-spin" />}
              {busy ? t("newScene.creating") : t("newScene.create")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
