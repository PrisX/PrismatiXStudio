import {useMemo, useState} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {toast} from "sonner";
import {Asterisk, BookOpen, FileText, Loader2, Split} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {cli} from "@/lib/host/bridge";
import {codeRuns, requireTrust} from "@/lib/project/trust";
import {createScene} from "@/workspaces/flow/actions";
import {common} from "@/lib/i18n/messages/common";
import {useProject} from "@/lib/project/store";
import {outlineOf} from "@/lib/story/outline";
import {isStoryName, normalizeStoryName} from "@/lib/story/sdk/story-syntax.js";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, Picker, TextInput, inputClass} from "@/components/studio/fields";
import {VirtualPalette, type PaletteItem} from "@/components/studio/virtual-palette";
import {doc, revealLine, useEditor} from "./controller";

// Jump to label (Ctrl+L) and the new-scene dialog. The keyboard cheatsheet is
// Studio-wide (src/components/shell/Cheatsheet.tsx) and lists keymap.ts.

export function JumpDialog({onOpenScene}: {onOpenScene(path: string): void}) {
  const t = useT(story);
  const open = useEditor((state) => state.jumpOpen);
  return (
    <Dialog open={open} onOpenChange={(value) => useEditor.setState({jumpOpen: value})}>
      <DialogContent className="glass-strong max-w-[35rem] gap-0 overflow-hidden border-white/10 bg-popover p-0">
        <DialogTitle className="sr-only">{t("action.jumpLabel")}</DialogTitle>
        <DialogDescription className="sr-only">{t("jump.placeholder")}</DialogDescription>
        <JumpList onOpenScene={onOpenScene} />
      </DialogContent>
    </Dialog>
  );
}

/** The open scene's outline, then every scene (hundreds in a ported game: only the rows on screen are drawn). */
function JumpList({onOpenScene}: {onOpenScene(path: string): void}) {
  const t = useT(story);
  const scenes = useProject((state) => state.scenes);
  const items = useMemo(() => {
    const close = () => useEditor.setState({jumpOpen: false});
    const list: PaletteItem[] = [];
    // Mounted while the dialog is open, over the editor, which has bound the scene by then.
    (doc ? outlineOf(doc.model.blocks).items : []).forEach((item, index) => {
      list.push({
        id: `outline:${index}`,
        group: t("nav.outline"),
        title: item.title,
        mono: item.kind === "label",
        search: `${item.kind} ${item.title} ${item.line}`,
        icon: item.kind === "label" ? Asterisk : item.kind === "chapter" ? BookOpen : Split,
        iconClassName: "text-cat-flow",
        end: <span className="font-mono text-xs text-faint-foreground">{item.line}</span>,
        onSelect: () => {
          close();
          requestAnimationFrame(() => revealLine(item.line));
        },
      });
    });
    for (const scene of scenes) {
      list.push({
        id: `scene:${scene.id}`,
        group: t("nav.title"),
        title: scene.title,
        search: `scene ${scene.title} ${scene.id}`,
        icon: FileText,
        end: <span className="font-mono text-xs text-faint-foreground">{scene.id}</span>,
        onSelect: () => {
          close();
          onOpenScene(scene.path);
        },
      });
    }
    return list;
  }, [scenes, t, onOpenScene]);
  return <VirtualPalette items={items} placeholder={t("jump.placeholder")} empty={t("jump.empty")} label={t("action.jumpLabel")} listClassName="max-h-[23.75rem]" />;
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
  // A scene id is a Story name in any language (revision 4): spaces become _, as for labels.
  const trimmed = normalizeStoryName(id.trim()).replace(/[\s\u3000]+/gu, "_");
  const invalid = trimmed !== "" && !isStoryName(trimmed);
  const exists = scenes.some((scene) => scene.id === trimmed);
  const chapterId = chapter ?? index?.chapters[index.chapters.length - 1]?.id;

  const create = async () => {
    if (!root || !trimmed || invalid || exists) return;
    setBusy(true);
    try {
      // Not trusted: no CLI runs (lib/project/trust.ts); the scene's files are written here as `add scene` would.
      // Without a title of its own, the scene is called what was typed.
      const sceneTitle = title.trim() || (trimmed !== id.trim() ? id.trim() : "");
      // `add scene` refuses an id outside ASCII (the engine's CLI, e26fecaf): such a scene's files are written here.
      const ascii = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(trimmed);
      if (!codeRuns() || !ascii) {
        if (!await createScene({id: trimmed, title: sceneTitle, chapterId: chapterId ?? null, quiet: true, local: !ascii})) return;
        toast(t("newScene.created", {id: trimmed}));
        onOpenChange(false);
        setId("");
        setTitle("");
        onCreated(trimmed);
        return;
      }
      if (!requireTrust()) return;
      const args = ["add", "scene", trimmed, "--project", root];
      if (sceneTitle) args.push("--title", sceneTitle);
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
      showError(t("newScene.failed", {message: errorText(error)}), error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-[26.25rem] gap-0 border-white/10 bg-popover p-0 sm:max-w-[26.25rem]">
        <DialogHeader className="hairline-b px-5 py-4 text-left">
          <DialogTitle className="text-sm font-medium">{t("newScene.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("newScene.description")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3 px-5 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <Field label={t("newScene.id")} hint={invalid ? <span className="text-danger">{t("newScene.invalidId")}</span> : exists ? <span className="text-danger">{t("newScene.exists")}</span> : t("newScene.idHint")}>
            <input autoFocus value={id} onChange={(event) => setId(event.target.value)} spellCheck={false} className={inputClass} />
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
            <button type="button" onClick={() => onOpenChange(false)} className="h-7 rounded-md px-3 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
              {tc("action.cancel")}
            </button>
            <button
              type="submit"
              disabled={!trimmed || invalid || exists || busy}
              className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-40"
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
