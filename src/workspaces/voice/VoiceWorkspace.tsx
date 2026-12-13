import * as React from "react";
import {AlertTriangle, ArrowUpRight, CheckCircle2, Copy, CornerDownRight, FileAudio, FileText, FolderOpen, Loader2, Mic, RefreshCw, Trash2, Upload} from "lucide-react";
import {toast} from "sonner";
import {localeName, useT, useLocale} from "@/lib/i18n";
import {voice as messages} from "@/lib/i18n/messages/voice";
import {diagnostics as diagnosticWords} from "@/lib/i18n/messages/diagnostics";
import {fs, shell} from "@/lib/host/bridge";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {requireTrust} from "@/lib/project/trust";
import {wordVoiceProblem} from "@/lib/project/diagnostic-wording";
import {filesFromDataTransfer} from "@/lib/assets/importer";
import {dropTarget, isVoiceFile, recordingOf, voiceFolder, voiceScript, type VoiceLine, type VoiceSet} from "@/lib/voice/engine";
import {useVoice} from "@/lib/voice/store";
import {diagnosticHeadline} from "@/components/studio/diagnostic-text";
import {Card, CardHeader, EmptyState, IconButton, NewButton, Panel, PanelBody, PanelHeader, Segmented} from "@/components/studio/primitives";
import {PausedState} from "@/components/studio/paused-state";
import {VirtualList} from "@/components/studio/virtual-list";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {AudioButton, stopPreview} from "@/workspaces/story/media";
import {ProgressBar} from "@/workspaces/translate/Overview";
import {cn} from "@/lib/utils";

// Voice: each character's lines and which are recorded, the script for the
// actors, recordings dropped in and matched by line ID, and the check of
// what came back (missing, orphaned, duplicated, silent, clipping, another
// sample rate), each with a fix or a way to the line. Per language: a
// language's own voice set, and the set its missing lines play instead.

type Filter = "missing" | "recorded" | "all";
type LineState = "recorded" | "fallback" | "missing";

interface Character {
  id: string;
  name: string;
  total: number;
  recorded: number;
}

function useVoiceFiles() {
  const files = useProject((state) => state.files);
  const rel = useProject((state) => state.rel);
  return React.useMemo(() => new Set(files.map((file) => rel(file.path)).filter((path) => path.startsWith(`${voiceFolder}/`)).map((path) => path.toLowerCase())), [files, rel]);
}

function LineRow({line, state, fallbackLocale, root}: {line: VoiceLine; state: LineState; fallbackLocale: string | null; root: string}) {
  const t = useT(messages);
  const files = useVoiceFiles();
  const own = recordingOf(files, line.voiceFile.slice(0, line.voiceFile.lastIndexOf("/")), line.id);
  const fallback = state === "fallback" ? recordingOf(files, voiceFolder, line.id) : null;
  const playable = own ?? fallback;
  return (
    <div className="flex items-start gap-3 border-b border-edge px-3 py-2.5">
      <span className="mt-1 shrink-0" title={state === "fallback" && fallbackLocale ? t("line.fallback", {locale: fallbackLocale}) : undefined}>
        {state === "recorded" ? <CheckCircle2 className="size-4 text-success" strokeWidth={1.75} />
          : state === "fallback" ? <CornerDownRight className="size-4 text-muted-foreground" strokeWidth={1.75} />
          : <span className="mx-1 block size-2 rounded-full bg-edge-hover" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-muted-foreground">{line.speaker}</span>
          <span className="truncate font-mono text-meta text-faint-foreground">{line.file.split("/").pop()}{line.line ? `:${line.line}` : ""}</span>
        </div>
        <p className="text-prose leading-relaxed break-words text-foreground">{line.text}</p>
        {line.notes && <p className="text-sm text-muted-foreground italic">{line.notes}</p>}
        <div className="mt-1 flex min-w-0 items-center gap-1.5">
          <span className="truncate font-mono text-xs text-faint-foreground" title={t("line.file")}>{line.voiceFile.split("/").pop()}</span>
          <button type="button" aria-label={t("line.copy")} title={t("line.copy")} className="text-faint-foreground hover:text-foreground"
            onClick={() => void navigator.clipboard.writeText(line.voiceFile.split("/").pop()!.replace(/\.ogg$/u, "")).then(() => toast.success(t("line.copied")))}>
            <Copy className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 pt-0.5">
        {playable && <span title={t("line.play")}><AudioButton path={`${root}/${playable}`} className="size-6" /></span>}
        {line.line && (
          <IconButton icon={ArrowUpRight} label={t("line.open")} onClick={() => useNav.getState().show({workspace: "story", path: `${root}/${line.file}`, line: line.line!})} />
        )}
      </div>
    </div>
  );
}

function FileFix({root, file, keepOthers}: {root: string; file: string; keepOthers?: string[]}) {
  const t = useT(messages);
  const trash = async (paths: string[]) => {
    for (const path of paths) {
      try {
        const {trashed} = await fs.trash(`${root}/${path}`, root);
        toast.success(t("fix.deleted", {file: path.split("/").pop()!}), {action: {label: t("fix.undo"), onClick: () => void fs.restore(trashed, `${root}/${path}`).then(() => afterChange())}});
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
      }
    }
    await afterChange();
  };
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      {isVoiceFile(file) && <AudioButton path={`${root}/${file}`} className="mr-1 size-6" />}
      {keepOthers ? <Button size="xs" variant="ghost" onClick={() => void trash(keepOthers)}>{t("fix.keep")}</Button>
        : <IconButton icon={Trash2} tone="danger" label={t("fix.delete")} onClick={() => void trash([file])} />}
      <IconButton icon={FolderOpen} label={t("fix.reveal")} onClick={() => void shell.reveal(`${root}/${file}`)} />
    </span>
  );
}

async function afterChange() {
  stopPreview();
  await useProject.getState().refreshFiles();
  await useVoice.getState().refresh();
}

function ChecksCard({root, set}: {root: string; set: VoiceSet}) {
  const t = useT(messages);
  const td = useT(diagnosticWords);
  const locale = useLocale((state) => state.locale);
  const rates = Object.entries(set.sampleRates);
  const count = set.orphaned.length + set.duplicates.length + set.problems.length;
  return (
    <Card>
      <CardHeader icon={count > 0 ? AlertTriangle : CheckCircle2} tint={count > 0 ? "var(--warning)" : "var(--success)"} title={count > 0 ? t("checks") : t("checks.ok")}
        meta={rates.length > 0 ? <span className="font-mono text-xs text-faint-foreground">{t("checks.rates", {list: rates.map(([rate, n]) => `${rate} Hz ×${n}`).join(" · ")})}</span> : undefined} />
      {count > 0 && (
        <ul className="divide-y divide-edge">
          {set.orphaned.map((file) => (
            <li key={`o-${file}`} className="flex items-start gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm break-words text-foreground">{td("voice.orphan", {file})}</p>
                <p className="text-sm text-muted-foreground">{td("voice.orphanHint")}</p>
              </div>
              <FileFix root={root} file={file} />
            </li>
          ))}
          {set.duplicates.map((duplicate) => (
            <li key={`d-${duplicate.id}`} className="px-3 py-2">
              <p className="text-sm text-foreground">{td("voice.duplicate", {id: duplicate.id, files: duplicate.files.map((file) => file.split("/").pop()).join("、")})}</p>
              <p className="text-sm text-muted-foreground">{td("voice.duplicateHint")}</p>
              <ul className="mt-1 space-y-0.5">
                {duplicate.files.map((file) => (
                  <li key={file} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{file}</span>
                    <FileFix root={root} file={file} keepOthers={duplicate.files.filter((other) => other !== file)} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {set.problems.map((problem) => {
            const worded = wordVoiceProblem(problem, locale);
            return (
              <li key={`p-${problem.file}-${problem.kind}`} className="flex items-start gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm break-words text-foreground">{worded?.message ?? `${problem.file}: ${problem.message}`}</p>
                  {worded?.hint && <p className="text-sm text-muted-foreground">{worded.hint}</p>}
                </div>
                <FileFix root={root} file={problem.file} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ScriptMenu({root, character}: {root: string; character: Character | null}) {
  const t = useT(messages);
  const locale = useVoice((state) => state.locale);
  const [format, setFormat] = React.useState<"csv" | "html">("html");
  const [onlyOne, setOnlyOne] = React.useState(true);
  const [narration, setNarration] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const run = async () => {
    setBusy(true);
    const result = await voiceScript(root, {format, ...(locale ? {locale} : {}), ...(character && onlyOne ? {character: character.id} : {}), narration});
    setBusy(false);
    if (result.status !== "ok") {
      if (result.status !== "paused") toast.error(t("script.failed"), {description: result.status === "failed" ? (result.problems[0] ? diagnosticHeadline(result.problems[0]) : result.message) : t("unsupported")});
      return;
    }
    const path = result.value.script.replaceAll("\\", "/");
    toast.success(t("script.done", {count: result.value.lines}), {
      description: path.split("/").slice(-2).join("/"),
      action: {label: format === "html" ? t("script.open") : t("fix.reveal"), onClick: () => void (format === "html" ? shell.open(path) : shell.reveal(path))},
    });
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="secondary"><FileText />{t("script")}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3 p-3">
        <Segmented<"csv" | "html"> value={format} onChange={setFormat} options={[{value: "html", label: t("script.html")}, {value: "csv", label: t("script.csv")}]} />
        {character && (
          <Segmented<"one" | "all"> value={onlyOne ? "one" : "all"} onChange={(value) => setOnlyOne(value === "one")}
            options={[{value: "one", label: t("script.scope.one", {name: character.name})}, {value: "all", label: t("script.scope.all")}]} />
        )}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={narration} onCheckedChange={(value) => setNarration(value === true)} />{t("script.narration")}
        </label>
        <Button size="sm" className="w-full" disabled={busy} onClick={() => void run()}>{busy ? <Loader2 className="animate-spin" /> : <FileText />}{t("script.export")}</Button>
      </PopoverContent>
    </Popover>
  );
}

export default function VoiceWorkspace() {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const lines = useVoice((state) => state.lines);
  const check = useVoice((state) => state.check);
  const locale = useVoice((state) => state.locale);
  const files = useVoiceFiles();
  const [character, setCharacter] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<Filter>("missing");
  const [dragging, setDragging] = React.useState(false);
  const [adding, setAdding] = React.useState<number | null>(null);
  const input = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (root) void useVoice.getState().refresh();
  }, [root]);
  React.useEffect(() => () => stopPreview(), []);

  const source = manifest?.defaultLocale ?? "";
  const languages = [...new Set([source, ...(manifest?.supportedLocales ?? [])].filter(Boolean))];
  const set = check.state === "ready" ? check.value.sets[0] ?? null : null;
  const folder = locale ? `${voiceFolder}/${locale}` : voiceFolder;
  const all = lines.state === "ready" ? lines.value : [];
  const stateOf = React.useCallback((line: VoiceLine): LineState => {
    if (recordingOf(files, folder, line.id)) return "recorded";
    if (locale && recordingOf(files, voiceFolder, line.id)) return "fallback";
    return "missing";
  }, [files, folder, locale]);

  const characters = React.useMemo(() => {
    const map = new Map<string, Character>();
    for (const line of all) {
      const entry = map.get(line.character) ?? {id: line.character, name: line.speaker || line.character, total: 0, recorded: 0};
      entry.total += 1;
      if (stateOf(line) === "recorded") entry.recorded += 1;
      map.set(line.character, entry);
    }
    return [...map.values()];
  }, [all, stateOf]);
  const chosen = characters.find((entry) => entry.id === character) ?? null;
  const shown = all.filter((line) => (!chosen || line.character === chosen.id) &&
    (filter === "all" || (filter === "recorded" ? stateOf(line) !== "missing" : stateOf(line) === "missing")));
  const totals = characters.reduce((sum, entry) => ({total: sum.total + entry.total, recorded: sum.recorded + entry.recorded}), {total: 0, recorded: 0});

  const add = async (picked: {rel: string; file: File}[]) => {
    if (!root || !requireTrust()) return;
    const audio = picked.map((item) => ({item, target: dropTarget(folder, item.file.name)})).filter((entry): entry is {item: typeof picked[number]; target: string} => entry.target !== null);
    if (audio.length === 0) {
      toast.error(t("added.none"));
      return;
    }
    setAdding(audio.length);
    try {
      for (const {item, target} of audio) {
        const path = `${root}/${target}`;
        // A take recorded again replaces the old one, which goes to the trash (never lost).
        if ((await fs.stat(path)).exists) await fs.trash(path, root);
        await fs.writeBytes(path, item.file);
      }
      const ids = new Set(all.map((line) => line.id.toLowerCase()));
      const matched = audio.filter(({item}) => ids.has(item.file.name.replace(/\.[^.]+$/u, "").toLowerCase())).length;
      toast.success(t("added", {count: audio.length, matched, orphaned: audio.length - matched}));
      await afterChange();
    } catch (error) {
      toast.error(t("add.failed"), {description: error instanceof Error ? error.message : String(error)});
    } finally {
      setAdding(null);
    }
  };

  if (!root) return null;
  const status = lines.state === "ready" ? null : lines;
  return (
    <>
      <Panel className="w-[15rem] shrink-0 xl:w-[18rem]">
        <PanelHeader title={t("title")}>
          <IconButton icon={RefreshCw} label={t("refresh")} onClick={() => void useVoice.getState().refresh()} />
        </PanelHeader>
        <PanelBody className="px-1.5 py-1.5">
          {languages.length > 1 && (
            <div className="px-1.5 pb-2">
              <p className="pb-1 text-sm font-semibold">{t("set")}</p>
              <select aria-label={t("set")} value={locale ?? ""} onChange={(event) => useVoice.getState().setLocale(event.target.value || null)}
                className="field h-7 w-full rounded-md px-1.5 text-sm text-foreground">
                {languages.map((code) => <option key={code} value={code === source ? "" : code}>{localeName(code)}{code === source ? ` · ${t("set.source")}` : ""}</option>)}
              </select>
              {locale && <p className="mt-1 flex items-start gap-1 text-sm text-muted-foreground"><CornerDownRight className="mt-0.5 size-3.5 shrink-0" />{t("set.fallback", {locale: localeName(source)})}</p>}
            </div>
          )}
          <p className="px-1.5 pt-1 pb-1 text-sm font-semibold">{t("characters")}</p>
          {[{id: null as string | null, name: t("all"), ...totals}, ...characters].map((entry) => (
            <button key={entry.id ?? "all"} type="button" onClick={() => setCharacter(entry.id)}
              aria-current={entry.id === character ? "true" : undefined}
              className={cn("w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150",
                entry.id === character ? "bg-surface-3 text-foreground ring-1 ring-edge-strong ring-inset" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}>
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">{entry.name}</span>
                <span className="font-mono text-xs tabular-nums">{t("progress", {recorded: entry.recorded, total: entry.total})}</span>
              </span>
              <ProgressBar value={{total: entry.total, translated: entry.recorded, stale: 0}} className="mt-1.5" />
            </button>
          ))}
        </PanelBody>
      </Panel>
      <Panel
        className="relative min-w-0 flex-1"
        onDragOver={(event) => {
          if (![...event.dataTransfer.types].includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void filesFromDataTransfer(event.dataTransfer).then(add);
        }}
      >
        <PanelHeader title={chosen?.name ?? t("all")} subtitle={locale ? localeName(locale) : undefined}>
          <Segmented<Filter> value={filter} onChange={setFilter} className="mr-2" options={[
            {value: "missing", label: t("filter.missing")},
            {value: "recorded", label: t("filter.recorded")},
            {value: "all", label: t("filter.all")},
          ]} />
          <ScriptMenu root={root} character={chosen} />
          <NewButton icon={Upload} className="ml-1.5" tooltip={t("add.hint")} disabled={adding !== null} onClick={() => input.current?.click()}>{t("add")}</NewButton>
          <input ref={input} type="file" multiple accept=".wav,.ogg,.opus,.mp3,audio/*" className="hidden"
            onChange={(event) => {
              const picked = [...(event.target.files ?? [])].map((file) => ({rel: file.name, file}));
              event.target.value = "";
              void add(picked);
            }} />
        </PanelHeader>
        {status ? (
          status.state === "paused" ? <PausedState />
            : status.state === "unsupported" ? <EmptyState icon={AlertTriangle} title={t("unsupported")} />
            : status.state === "failed" ? (
              <EmptyState icon={AlertTriangle} title={t("failed")} description={status.problems.map((record) => diagnosticHeadline(record)).join("\n") || status.message}>
                <Button size="sm" variant="secondary" onClick={() => void useVoice.getState().refresh()}><RefreshCw />{t("retry")}</Button>
              </EmptyState>
            ) : <EmptyState icon={Loader2} title={t("loading")} />
        ) : all.length === 0 ? (
          <EmptyState icon={Mic} title={t("empty.title")} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {set && <div className="shrink-0 px-3 pt-3"><ChecksCard root={root} set={set} /></div>}
            {adding !== null && <p className="flex items-center gap-1.5 px-3 pt-3 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("adding", {count: adding})}</p>}
            {shown.length === 0 ? (
              <EmptyState icon={FileAudio} title={filter === "missing" ? t("empty.allRecorded") : t("empty.lines")} />
            ) : (
              <VirtualList className="mt-3 min-h-0 flex-1 overflow-y-auto border-t border-edge" count={shown.length} estimateSize={() => 96}
                getKey={(index) => shown[index]!.id}
                renderRow={(index) => <LineRow line={shown[index]!} state={stateOf(shown[index]!)} fallbackLocale={locale ? localeName(source) : null} root={root} />} />
            )}
          </div>
        )}
        {dragging && (
          <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-lg border-2 border-dashed border-edge-hover bg-black/70">
            <p className="flex items-center gap-2 text-sm font-medium text-foreground"><Upload className="size-4" />{t("drop")}</p>
          </div>
        )}
      </Panel>
    </>
  );
}
