import {useEffect, useMemo, useState} from "react";
import {AlertTriangle, Loader2} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {Button} from "@/components/ui/button";
import {Field, Picker, inputClass} from "@/components/studio/fields";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {basename, useProject} from "@/lib/project/store";
import {isValidId, slugify, uniqueId} from "@/lib/flow/index-edit";
import type {FlowGraph} from "@/lib/flow/graph";
import type {Point} from "@/lib/flow/layout";
import {useFlowUi} from "./ui";
import {DeleteSceneDialog} from "@/components/studio/DeleteSceneDialog";
import {
  createChapter, createConnectedScene, createScene, createStoryIndexFromMain, deleteEdge, deleteScenes, flowHistory, splitScene, splitSceneId,
} from "./actions";

// The few questions Flow asks: a new scene's id and title, a new chapter's
// name, and confirmations for splitting a scene and deleting a connection or
// scenes.

const contentClass = "glass-strong max-w-md border-white/10 bg-popover";

function IdField({value, onChange, taken, hint}: {value: string; onChange(value: string): void; taken: ReadonlySet<string>; hint: string}) {
  const t = useT(flowMessages);
  const error = value && !isValidId(value) ? t("dialog.idInvalid") : taken.has(value) ? t("dialog.idTaken") : null;
  return (
    <div className="space-y-1">
      <input value={value} spellCheck={false} onChange={(event) => onChange(event.target.value)} className={`${inputClass} font-mono`} aria-invalid={!!error} />
      <p className={error ? "text-2xs text-danger" : "text-2xs text-faint-foreground"}>{error ?? hint}</p>
    </div>
  );
}

function NewSceneDialog({chapterId, after, initialId, at, connectFrom, onClose}: {
  chapterId?: string | null;
  after?: string | null;
  initialId?: string;
  at?: Point;
  connectFrom?: {sceneId: string; section?: string | null};
  onClose(): void;
}) {
  const t = useT(flowMessages);
  const index = useProject((state) => state.storyIndex);
  const scenes = useProject((state) => state.scenes);
  const taken = useMemo(() => new Set(scenes.map((scene) => scene.id)), [scenes]);
  const afterScene = after ? scenes.find((scene) => scene.id === after) : undefined;
  const [title, setTitle] = useState("");
  const [id, setId] = useState(initialId ?? "");
  const [idTouched, setIdTouched] = useState(!!initialId);
  const [chapter, setChapter] = useState<string | null>(chapterId ?? afterScene?.chapterId ?? index?.chapters.at(-1)?.id ?? null);
  const [busy, setBusy] = useState(false);
  const fallback = uniqueId(`scene-${scenes.length + 1}`, taken);
  const effectiveId = idTouched ? id : uniqueId(slugify(title, fallback), taken);
  const valid = isValidId(effectiveId) && !taken.has(effectiveId);
  const placeAfter = afterScene && afterScene.chapterId === chapter ? afterScene.id : null;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    // The canvas puts it where it was asked for once it appears.
    if (at) useFlowUi.getState().place(new Map([[effectiveId, at]]));
    const options = {id: effectiveId, title: title.trim() || effectiveId, chapterId: chapter, after: placeAfter};
    const ok = connectFrom ? await createConnectedScene(options, connectFrom) : await createScene(options);
    setBusy(false);
    if (ok) {
      onClose();
      setTimeout(() => {
        useFlowUi.getState().select({type: "scene", id: effectiveId});
        useFlowUi.getState().focusNode(effectiveId);
      }, 300);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={contentClass} onKeyDown={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{t("dialog.newScene.title")}</DialogTitle>
          <DialogDescription>{t("dialog.newScene.body")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}>
          <Field label={t("dialog.newScene.sceneTitle")}>
            <input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("dialog.newScene.titlePlaceholder")} className={inputClass} />
          </Field>
          <Field label={t("dialog.newScene.id")}>
            <IdField value={effectiveId} taken={taken} hint={t("dialog.newScene.idHint")} onChange={(value) => {
              setIdTouched(true);
              setId(value);
            }} />
          </Field>
          {index && index.chapters.length > 0 && (
            <Field label={t("dialog.newScene.chapter")} hint={placeAfter ? t("dialog.newScene.after", {scene: afterScene!.title}) : undefined}>
              <Picker
                value={chapter ?? undefined}
                options={index.chapters.map((item) => ({value: item.id, label: item.title || item.id, detail: item.id}))}
                onCommit={(value) => setChapter(value ?? null)}
              />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{t("dialog.cancel")}</Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              {t("dialog.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NewChapterDialog({onClose}: {onClose(): void}) {
  const t = useT(flowMessages);
  const index = useProject((state) => state.storyIndex);
  const taken = useMemo(() => new Set(index?.chapters.map((chapter) => chapter.id) ?? []), [index]);
  const [title, setTitle] = useState("");
  const [id, setId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const fallback = uniqueId(`chapter-${(index?.chapters.length ?? 0) + 1}`, taken);
  const effectiveId = idTouched ? id : uniqueId(slugify(title, fallback), taken);
  const valid = isValidId(effectiveId) && !taken.has(effectiveId);
  const selection = useFlowUi.getState().selection;
  const after = selection?.type === "chapter" ? selection.id : undefined;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const ok = await createChapter({id: effectiveId, title: title.trim() || effectiveId}, after);
    setBusy(false);
    if (ok) {
      onClose();
      useFlowUi.getState().select({type: "chapter", id: effectiveId});
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className={contentClass} onKeyDown={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{t("dialog.newChapter.title")}</DialogTitle>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}>
          <Field label={t("dialog.newChapter.name")}>
            <input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("dialog.newChapter.namePlaceholder")} className={inputClass} />
          </Field>
          <Field label={t("dialog.newChapter.id")}>
            <IdField value={effectiveId} taken={taken} hint={t("dialog.newScene.idHint")} onChange={(value) => {
              setIdTouched(true);
              setId(value);
            }} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{t("dialog.cancel")}</Button>
            <Button type="submit" disabled={!valid || busy}>{t("dialog.create")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SplitDialog({sceneId, label, onClose}: {sceneId: string; label: string; onClose(): void}) {
  const t = useT(flowMessages);
  const scene = useProject((state) => state.scenes.find((item) => item.id === sceneId));
  const [busy, setBusy] = useState(false);
  const newId = useMemo(() => splitSceneId(sceneId, label), [sceneId, label]);
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent className={contentClass}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("dialog.split.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("dialog.split.body", {label, id: newId, scene: scene?.title ?? sceneId})}</AlertDialogDescription>
        </AlertDialogHeader>
        <p className="flex items-start gap-2 rounded-md bg-warning/10 p-2.5 text-xs leading-relaxed text-warning">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
          {t("dialog.split.ids")}
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t("dialog.cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={(event) => {
            event.preventDefault();
            setBusy(true);
            void splitScene(sceneId, label).then((ok) => {
              setBusy(false);
              if (ok) onClose();
            });
          }}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("dialog.split.title")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DeleteScenesDialog({graph, sceneIds, onClose}: {graph: FlowGraph; sceneIds: string[]; onClose(): void}) {
  const t = useT(flowMessages);
  const [busy, setBusy] = useState(false);
  const scenes = sceneIds.map((id) => graph.byId.get(id)).filter((scene) => scene !== undefined);
  const gone = new Set(sceneIds);
  const broken = sceneIds.reduce((count, id) => count + (graph.incoming.get(id) ?? []).filter((edge) => !gone.has(edge.sceneId)).length, 0);
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent className={contentClass}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("dialog.deleteScenes.title", {count: scenes.length})}</AlertDialogTitle>
          <AlertDialogDescription>{t("dialog.deleteScenes.body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="max-h-40 space-y-0.5 overflow-y-auto">
          {scenes.map((scene) => (
            <p key={scene.id} className="flex min-w-0 items-center gap-2 text-xs">
              <span className="truncate text-foreground">{scene.title}</span>
              <span className="truncate font-mono text-2xs text-faint-foreground">{scene.id}</span>
            </p>
          ))}
        </div>
        {broken > 0 && (
          <p className="flex items-start gap-2 rounded-md bg-warning/10 p-2.5 text-xs leading-relaxed text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} />
            {t("dialog.deleteScenes.refs", {count: broken})}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t("dialog.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" autoFocus disabled={busy} onClick={(event) => {
            event.preventDefault();
            setBusy(true);
            void deleteScenes(sceneIds).then(() => {
              setBusy(false);
              useFlowUi.getState().select(null);
              onClose();
            });
          }}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("dialog.deleteScenes.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DeleteEdgeDialog({graph, edgeId, onClose}: {graph: FlowGraph; edgeId: string; onClose(): void}) {
  const t = useT(flowMessages);
  const edge = graph.edgesById.get(edgeId);
  const scene = edge ? graph.byId.get(edge.sceneId) : undefined;
  useEffect(() => {
    if (!edge) onClose();
  }, [edge, onClose]);
  if (!edge || !scene) return null;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className={contentClass}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("edge.deleteConfirm.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("edge.deleteConfirm.body", {line: edge.line, kind: t(`edge.${edge.kind}` as const), file: basename(scene.path)})}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("dialog.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" autoFocus onClick={() => {
            void deleteEdge(edge);
            useFlowUi.getState().select(null);
            onClose();
          }}>
            {t("edge.delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function CreateIndexDialog({onClose}: {onClose(): void}) {
  const t = useT(flowMessages);
  const main = useProject((state) => state.scenes[0]);
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent className={contentClass}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("dialog.createIndex.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("noIndex.createHint", {file: main ? basename(main.path) : "main.pxstory"})}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t("dialog.cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={(event) => {
            event.preventDefault();
            setBusy(true);
            void createStoryIndexFromMain().then((ok) => {
              setBusy(false);
              if (ok) onClose();
            });
          }}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("dialog.create")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function FlowDialogs({graph}: {graph: FlowGraph}) {
  const dialog = useFlowUi((state) => state.dialog);
  const close = () => useFlowUi.getState().openDialog(null);
  if (!dialog) return null;
  switch (dialog.kind) {
    case "newScene":
      return <NewSceneDialog chapterId={dialog.chapterId} after={dialog.after} initialId={dialog.id} at={dialog.at} connectFrom={dialog.connectFrom} onClose={close} />;
    case "newChapter":
      return <NewChapterDialog onClose={close} />;
    case "split":
      return <SplitDialog sceneId={dialog.sceneId} label={dialog.label} onClose={close} />;
    case "deleteEdge":
      return <DeleteEdgeDialog graph={graph} edgeId={dialog.edgeId} onClose={close} />;
    case "deleteScene":
      return (
        <DeleteSceneDialog
          sceneId={dialog.sceneId}
          scope={flowHistory}
          onClose={close}
          onDeleted={(id) => {
            const selection = useFlowUi.getState().selection;
            if (selection?.type === "scene" && selection.id === id) useFlowUi.getState().select(null);
          }}
        />
      );
    case "deleteScenes":
      return <DeleteScenesDialog graph={graph} sceneIds={dialog.sceneIds} onClose={close} />;
    case "createIndex":
      return <CreateIndexDialog onClose={close} />;
  }
}

