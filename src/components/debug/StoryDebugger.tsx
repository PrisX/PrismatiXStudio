import {useEffect, useMemo, useState} from "react";
import {toast} from "sonner";
import {
  ArrowDownToLine, ArrowRight, ArrowUpFromLine, Braces, ChevronDown, ChevronUp, CornerDownRight, Eye, Pause, Play, Plus, StepForward, Variable, X,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type Translate} from "@/lib/i18n";
import {debug as messages} from "@/lib/i18n/messages/debug";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {join, useProject} from "@/lib/project/store";
import {focusStudio} from "@/lib/host/native";
import {watchGameChannel} from "@/lib/debug/game-channel";
import {
  addWatch, clearDebugError, followEdit, onDebugStop, openDebugProject, parseTypedValue, pause, removeWatch, setVariable, shownValue, step, useStoryDebug,
} from "@/lib/debug/store";
import type {StoryDebugFrame, StoryDebugType, StoryDebugVariable} from "@/lib/story/sdk/story-debug-protocol.js";
import {IconButton} from "@/components/studio/primitives";
import {TextInput} from "@/components/studio/fields";

// The Story debugger, Studio-wide: it keeps the open project's breakpoints,
// follows Play's game (and the Live preview, workspaces/play/LiveView.tsx),
// and while the story is paused shows one compact dock: where it stopped,
// 繼續 / 下一行 / 進入 / 跳出, and the variables, watches and call stack. A stop
// in the game brings the Studio forward on the stopped line. With no
// breakpoint set nothing here shows or runs.

type DebugKey = keyof typeof messages.zh;

function openFrame(frame: Pick<StoryDebugFrame, "file" | "line">) {
  const root = useProject.getState().root;
  if (!root || !frame.file) return;
  useNav.getState().show({workspace: "story", path: join(root, frame.file), line: frame.line});
}

export function StoryDebugger() {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const stopped = useStoryDebug((state) => state.stopped);
  const running = useStoryDebug((state) => state.running);
  const error = useStoryDebug((state) => state.error);

  useEffect(() => openDebugProject(root), [root]);
  useEffect(() => (root ? watchGameChannel() : undefined), [root]);

  // Breakpoints follow their lines as the author edits.
  useEffect(() => useProject.subscribe((state, previous) => {
    if (state.documents === previous.documents || useStoryDebug.getState().breakpoints.length === 0) return;
    for (const [path, document] of Object.entries(state.documents)) {
      const before = previous.documents[path]?.text;
      if (before !== undefined && document.text !== before && path.endsWith(".pxstory")) followEdit(state.rel(path), before, document.text);
    }
  }), []);

  // A stop shows its line: the game's brings the Studio forward; the Live preview's shows it when the Story editor is open.
  useEffect(() => onDebugStop((channel, frame) => {
    if (!frame) return;
    if (channel === "game") {
      void focusStudio();
      openFrame(frame);
    } else if (useNav.getState().workspace === "story") openFrame(frame);
  }), []);

  useEffect(() => {
    if (!error) return;
    const key = `error.${error.code}` as DebugKey;
    const known = /^PXDEBUG\d{4}$/u.test(error.code);
    toast.error(known ? t(key) : error.message, {description: known ? undefined : error.fix || undefined});
    clearDebugError();
  }, [error, t]);

  // 暫停 is offered once the author debugs (a breakpoint or a watch) and a story runs: nothing shows for anyone else.
  const attached = useStoryDebug((state) => Object.keys(state.channels).length > 0 && (state.breakpoints.length > 0 || state.watches.length > 0));
  // Keys while paused (they win over Play's F5 only then); 暫停 while a story runs.
  useRegisterCommands(() => {
    const group = t("palette.group");
    if (!stopped) return attached ? [{id: "debug.pause", group, title: t("pauseStory"), icon: Pause, keywords: "debug pause break 除錯 暫停", run: () => void pause()}] : [];
    return [
      {id: "debug.continue", group, title: t("continue"), icon: Play, shortcut: "f5", allowInInput: true, run: () => void step("continue")},
      {id: "debug.next", group, title: t("next"), icon: StepForward, shortcut: "f10", allowInInput: true, run: () => void step("next")},
      {id: "debug.stepIn", group, title: t("stepIn"), icon: ArrowDownToLine, shortcut: "f11", allowInInput: true, run: () => void step("stepIn")},
      {id: "debug.stepOut", group, title: t("stepOut"), icon: ArrowUpFromLine, shortcut: "shift+f11", allowInInput: true, run: () => void step("stepOut")},
    ];
  }, [stopped !== null, attached, t]);

  if (!root || (!stopped && !running)) return null;
  return <DebugDock />;
}

type Tab = "variables" | "watches" | "stack";

function DebugDock() {
  const t = useT(messages);
  const stopped = useStoryDebug((state) => state.stopped);
  const running = useStoryDebug((state) => state.running);
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<Tab>("variables");
  const frame = stopped?.event.frames[0];
  const reason = stopped ? t(`reason.${stopped.event.reason}` as DebugKey) : t("running");
  const channel = stopped?.channel ?? running;

  return (
    <div
      role="region"
      aria-label={t("paused")}
      data-story-debugger
      className="glass-strong fixed right-4 bottom-10 z-40 flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg shadow-2xl ring-1 ring-white/10"
    >
      <div className="flex h-10 shrink-0 items-center gap-1 pr-1 pl-3">
        <span className={cn("size-2 shrink-0 rounded-full", stopped ? "bg-warning" : "animate-pulse bg-success")} />
        <button
          type="button"
          disabled={!frame}
          onClick={() => frame && openFrame(frame)}
          title={frame ? `${t("jump")} · ${frame.file}:${frame.line}` : undefined}
          className="min-w-0 flex-1 truncate text-left text-sm text-foreground enabled:hover:underline"
        >
          <span className="font-medium">{reason}</span>
          {frame && <span className="text-muted-foreground"> · {frame.file.split("/").pop()}:{frame.line}</span>}
          {channel && <span className="text-faint-foreground"> · {t(`channel.${channel}` as DebugKey)}</span>}
        </button>
        {stopped ? (
          <>
            <IconButton icon={Play} label={t("continue")} shortcut="f5" onClick={() => void step("continue")} />
            <IconButton icon={StepForward} label={t("next")} shortcut="f10" onClick={() => void step("next")} />
            <IconButton icon={ArrowDownToLine} label={t("stepIn")} shortcut="f11" onClick={() => void step("stepIn")} />
            <IconButton icon={ArrowUpFromLine} label={t("stepOut")} shortcut="shift+f11" onClick={() => void step("stepOut")} />
          </>
        ) : (
          <IconButton icon={Pause} label={t("pause")} onClick={() => void pause()} />
        )}
        <IconButton icon={open ? ChevronDown : ChevronUp} label={open ? t("collapse") : t("expand")} onClick={() => setOpen((value) => !value)} />
      </div>
      {stopped && stopped.event.hiddenFrames > 0 && (
        <p className="hairline-t flex items-center gap-1.5 px-3 py-1.5 text-sm text-muted-foreground"><Braces className="size-3.5 shrink-0" strokeWidth={1.75} />{t("hiddenFrames")}</p>
      )}
      {open && stopped && (
        <>
          <div className="hairline-t flex gap-1 px-2 pt-1.5" role="tablist">
            {(["variables", "watches", "stack"] as const).map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={tab === item}
                onClick={() => setTab(item)}
                className={cn("flex h-7 items-center gap-1.5 rounded-md px-2 text-sm transition-colors", tab === item ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {item === "variables" ? <Variable className="size-3.5" strokeWidth={1.75} /> : item === "watches" ? <Eye className="size-3.5" strokeWidth={1.75} /> : <CornerDownRight className="size-3.5" strokeWidth={1.75} />}
                {t(`tab.${item}` as DebugKey)}
              </button>
            ))}
          </div>
          <div className="max-h-[18rem] min-h-[6rem] overflow-y-auto p-2">
            {tab === "variables" ? <Variables /> : tab === "watches" ? <Watches /> : <Stack />}
          </div>
        </>
      )}
    </div>
  );
}

const scopeOrder: StoryDebugVariable["scope"][] = ["local", "temporary", "game", "profile"];

function Variables() {
  const t = useT(messages);
  const variables = useStoryDebug((state) => state.variables);
  const groups = useMemo(() => scopeOrder.map((scope) => ({scope, items: (variables ?? []).filter((item) => item.scope === scope)})).filter((group) => group.items.length > 0), [variables]);
  if (variables === null) return <p className="px-1 py-2 text-sm text-muted-foreground">{t("variables.loading")}</p>;
  if (variables.length === 0) return <p className="px-1 py-2 text-sm text-muted-foreground">{t("variables.empty")}</p>;
  return (
    <div className="space-y-2">
      {groups.map((group) => (
        <div key={group.scope}>
          <p className="px-1 pb-0.5 text-sm font-medium text-muted-foreground">{t(`scope.${group.scope}` as DebugKey)}</p>
          {group.items.map((variable) => <VariableRow key={`${variable.scope}:${variable.level ?? 0}:${variable.name}`} variable={variable} />)}
        </div>
      ))}
    </div>
  );
}

function typeWord(t: Translate<DebugKey>, type: StoryDebugType): string {
  return t(`type.${type}` as DebugKey);
}

function VariableRow({variable}: {variable: StoryDebugVariable}) {
  const t = useT(messages);
  const [editing, setEditing] = useState(false);
  const [wrong, setWrong] = useState(false);
  const editable = variable.type !== "null" && variable.type !== "value";
  const written = variable.type === "text" ? String(variable.value ?? "") : shownValue(variable.value);
  const close = () => {
    setEditing(false);
    setWrong(false);
  };
  const commit = (text: string) => {
    if (text === written) return close();
    const parsed = parseTypedValue(variable.type, text);
    if (!parsed) return setWrong(true);
    close();
    void setVariable(variable, parsed.value);
  };
  return (
    <div className="group flex min-h-7 items-center gap-2 rounded-md px-1 hover:bg-white/[0.04]">
      <span className="w-28 shrink-0 truncate font-mono text-sm text-foreground" title={variable.level ? `${variable.name} (${variable.level})` : variable.name}>{variable.name}</span>
      {editing ? (
        <span className="min-w-0 flex-1">
          <input
            autoFocus
            defaultValue={written}
            spellCheck={false}
            aria-label={variable.name}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") commit(event.currentTarget.value);
              if (event.key === "Escape") close();
            }}
            onBlur={(event) => commit(event.currentTarget.value)}
            className="h-7 w-full rounded-md border border-edge-strong bg-surface-2 px-2 font-mono text-sm text-foreground outline-none focus:border-blue/60"
          />
          {wrong && <span className="block pt-0.5 text-sm text-warning">{t("variables.wrongType", {type: typeWord(t, variable.type)})}</span>}
        </span>
      ) : (
        <button
          type="button"
          disabled={!editable}
          title={editable ? t("variables.edit") : undefined}
          onClick={() => setEditing(true)}
          className="min-w-0 flex-1 truncate rounded px-1 text-left font-mono text-sm text-foreground enabled:hover:bg-white/[0.06]"
        >
          {shownValue(variable.value)}
        </button>
      )}
      <span className="shrink-0 text-sm text-faint-foreground">{typeWord(t, variable.type)}</span>
    </div>
  );
}

function Watches() {
  const t = useT(messages);
  const watches = useStoryDebug((state) => state.watches);
  const results = useStoryDebug((state) => state.stopped?.event.watches ?? []);
  const [adding, setAdding] = useState("");
  return (
    <div className="space-y-1">
      {watches.length === 0 && <p className="px-1 pb-1 text-sm text-muted-foreground">{t("watch.empty")}</p>}
      {watches.map((watch) => {
        const result = results.find((item) => item.expression === watch);
        return (
          <div key={watch} className="group flex min-h-7 items-center gap-2 rounded-md px-1 hover:bg-white/[0.04]">
            <span className="w-28 shrink-0 truncate font-mono text-sm text-foreground" title={watch}>{watch}</span>
            <span className={cn("min-w-0 flex-1 truncate font-mono text-sm", result?.error ? "text-warning" : "text-foreground")} title={result?.error}>
              {result ? (result.error ?? shownValue(result.value ?? null)) : <span className="font-sans text-muted-foreground">{t("watch.pending")}</span>}
            </span>
            {result?.type && <span className="shrink-0 text-sm text-faint-foreground">{typeWord(t, result.type)}</span>}
            <IconButton icon={X} label={t("watch.remove")} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => removeWatch(watch)} />
          </div>
        );
      })}
      <div className="flex items-center gap-1.5 px-1 pt-1">
        <Plus className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        <span className="min-w-0 flex-1" title={t("watch.addHint")}>
          <TextInput
            value={adding}
            placeholder={t("watch.add")}
            onCommit={(text) => {
              if (text.trim()) addWatch(text);
              setAdding("");
            }}
          />
        </span>
      </div>
    </div>
  );
}

/** A frame as the author names it: the label or command; an id the compiler made up reads as the file. */
function frameName(frame: StoryDebugFrame): string {
  const file = frame.file.split("/").pop() ?? frame.file;
  if (!frame.name || /^px[a-z]+\.[a-z]+\.[0-9a-f]{8,}$/iu.test(frame.name)) return file.replace(/\.pxstory$/iu, "");
  return frame.name;
}

function Stack() {
  const t = useT(messages);
  const frames = useStoryDebug((state) => state.stopped?.event.frames ?? []);
  return (
    <div className="space-y-0.5">
      {frames.map((frame) => (
        <button
          key={frame.index}
          type="button"
          onClick={() => openFrame(frame)}
          title={`${t("jump")} · ${frame.file}:${frame.line}`}
          className={cn("flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-white/[0.05]", frame.index === 0 && "bg-warning/[0.08]")}
        >
          {frame.index === 0 ? <ArrowRight className="size-3.5 shrink-0 text-warning" strokeWidth={2} /> : <span className="size-3.5 shrink-0" />}
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{frameName(frame)}</span>
          <span className="shrink-0 text-sm text-faint-foreground">{t(`frame.${frame.kind}` as DebugKey)}</span>
          <span className="shrink-0 font-mono text-xs text-muted-foreground">{frame.file.split("/").pop()}:{frame.line}</span>
        </button>
      ))}
    </div>
  );
}
