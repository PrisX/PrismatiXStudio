import {useMemo, useState} from "react";
import {toast} from "sonner";
import {BookOpen, FileText, Hash, Loader2, Split} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {cli} from "@/lib/host/bridge";
import {common} from "@/lib/i18n/messages/common";
import {useProject} from "@/lib/project/store";
import {CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList} from "@/components/ui/command";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, TextInput, inputClass} from "@/components/studio/fields";
import {ShortcutKeys} from "@/components/studio/primitives";
import {revealLine, useEditor} from "./controller";
import {outlineOf} from "./Navigator";

// Cheatsheet (Ctrl+Shift+?), jump to label (Ctrl+L) and the new-scene dialog.

type Row = [string, string];

export function Cheatsheet() {
  const t = useT(story);
  const open = useEditor((state) => state.cheatsheet);
  const sections: {title: string; rows: Row[]}[] = [
    {title: t("cheat.move"), rows: [
      ["arrowup", t("action.prevBlock")], ["arrowdown", t("action.nextBlock")],
      ["shift+arrowdown", t("action.extendDown")], ["mod+a", t("action.selectAll")],
      ["mod+home", t("action.firstBlock")], ["mod+end", t("action.lastBlock")],
      ["mod+l", t("action.jumpLabel")], ["escape", t("action.exitEdit")],
    ]},
    {title: t("cheat.write"), rows: [
      ["enter", t("action.edit")], ["enter", t("action.newBelow")], ["shift+enter", t("action.splitLine")],
      ["mod+enter", t("action.newBelow")], ["mod+shift+enter", t("action.newAbove")],
      ["/", t("action.insertMenu")], ["mod+space", t("action.insertMenu")], ["@", t("action.pickSpeaker")],
      ["alt+1", `${t("action.speaker", {index: "1…9"})}`], ["alt+0", t("action.speakerNone")], ["f2", t("action.editRaw")],
    ]},
    {title: t("cheat.blocks"), rows: [
      ["alt+arrowup", t("action.moveUp")], ["alt+arrowdown", t("action.moveDown")], ["mod+d", t("action.duplicate")],
      ["mod+shift+k", t("action.delete")], ["mod+/", t("action.toggleComment")], ["mod+c", t("action.copy")],
      ["mod+x", t("action.cut")], ["mod+v", t("action.paste")], ["mod+z", t("action.undo")], ["mod+shift+z", t("action.redo")],
    ]},
    {title: t("cheat.text"), rows: [
      ["mod+b", t("action.bold")], ["mod+i", t("action.italic")],
    ]},
    {title: t("cheat.find"), rows: [
      ["mod+f", t("action.find")], ["mod+h", t("find.replace")], ["mod+shift+f", t("action.findAll")],
      ["mod+e", t("action.toggleSource")], ["mod+b", t("action.toggleNavigator")], ["mod+alt+b", t("action.toggleInspector")],
      ["f5", t("action.playHere")], ["mod+shift+?", t("action.cheatsheet")],
    ]},
  ];
  return (
    <Dialog open={open} onOpenChange={(value) => useEditor.setState({cheatsheet: value})}>
      <DialogContent className="glass-strong max-h-[85vh] max-w-[760px] gap-0 overflow-y-auto border-white/10 bg-popover p-0 sm:max-w-[760px]">
        <DialogHeader className="hairline-b px-5 py-4 text-left">
          <DialogTitle className="text-sm font-medium">{t("cheat.title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("cheat.subtitle")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-x-8 gap-y-5 px-5 py-4 sm:grid-cols-2">
          {sections.map((section) => (
            <section key={section.title}>
              <h3 className="mb-2 text-2xs font-medium tracking-wide text-muted-foreground uppercase">{section.title}</h3>
              <ul className="space-y-1">
                {section.rows.map(([keys, label], index) => (
                  <li key={index} className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate text-foreground/90">{label}</span>
                    {keys.length === 1 ? (
                      <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-white/10 bg-white/[0.06] px-1 font-mono text-[10px] text-muted-foreground">{keys}</kbd>
                    ) : (
                      <ShortcutKeys shortcut={keys} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section className="sm:col-span-2">
            <h3 className="mb-1.5 text-2xs font-medium tracking-wide text-muted-foreground uppercase">{t("cheat.syntax")}</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{t("cheat.syntaxHint")}</p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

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
              const Icon = item.kind === "label" ? Hash : item.kind === "chapter" ? BookOpen : Split;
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
