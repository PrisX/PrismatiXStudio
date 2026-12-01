import * as React from "react";
import {AlertTriangle, Braces, CircleAlert, FileJson2, RotateCcw, WandSparkles} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {useProject} from "@/lib/project/store";
import {EmptyState, SearchInput} from "@/components/studio/primitives";
import {OpenExternalButton} from "@/components/studio/open-external";
import {CodeEditor, jsonErrorLocation} from "@/components/studio/code-editor";
import {ConflictBanner} from "@/components/studio/document-conflict";
import {TextButton} from "@/components/studio/form-bits";

const jsonExtensions = [
  ".json", ".pxextension", ".pxgame", ".pxindex", ".pxcharacter", ".pxportrait", ".pxmotion", ".pxtimeline", ".pxanim", ".pxeffect",
  ".pxui", ".pxuicomponent", ".pxproject", ".pxsave-migration",
];

export function isRawJsonFile(path: string): boolean {
  return jsonExtensions.some((extension) => path.endsWith(extension));
}

/** Every JSON file of the project, manifest first. */
export function useJsonFiles(): {path: string; rel: string}[] {
  const root = useProject((state) => state.root);
  const files = useProject((state) => state.files);
  const manifestPath = useProject((state) => state.manifestPath);
  return React.useMemo(() => {
    if (!root) return [];
    const list = files
      .filter((file) => file.kind === "file" && isRawJsonFile(file.path))
      .map((file) => ({path: file.path, rel: file.path.slice(root.length + 1)}))
      .filter(({rel}) => !rel.startsWith(".") && !rel.includes("/.") && !rel.startsWith("dist/") && rel !== "package-lock.json")
      .sort((a, b) => {
        if (a.path === manifestPath) return -1;
        if (b.path === manifestPath) return 1;
        const depth = a.rel.split("/").length - b.rel.split("/").length;
        return depth !== 0 ? depth : a.rel.localeCompare(b.rel);
      });
    return list;
  }, [root, files, manifestPath]);
}

export function RawFilesSection({path, onSelect, goto}: {
  path: string | null;
  onSelect(path: string): void;
  goto: {line: number; nonce: number} | null;
}) {
  const t = useT(messages);
  const files = useJsonFiles();
  const [query, setQuery] = React.useState("");
  const manifestPath = useProject((state) => state.manifestPath);
  const selected = path ?? manifestPath;
  const lowered = query.trim().toLowerCase();
  const visible = lowered ? files.filter((file) => file.rel.toLowerCase().includes(lowered)) : files;
  const showIds = lowered.includes("pxids");

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[min(16rem,38%)] shrink-0 flex-col border-r border-white/[0.05]">
        <div className="p-2">
          <SearchInput value={query} onChange={setQuery} placeholder={t("raw.filter")} />
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
          {visible.filter((file) => showIds || !file.rel.endsWith(".pxids.json")).map((file) => (
            <button
              key={file.path}
              type="button"
              onClick={() => onSelect(file.path)}
              className={cn(
                "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
                file.path === selected ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
              )}
              title={file.rel}
            >
              <FileJson2 className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{file.rel}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {selected ? <RawEditor key={selected} path={selected} goto={goto} /> : <EmptyState icon={Braces} title={t("raw.none")} />}
      </div>
    </div>
  );
}

/**
 * Edits one JSON file as text. Valid text is handed to the project store
 * (which autosaves); while the text does not parse it stays here, so the
 * file on disk is never left broken.
 */
function RawEditor({path, goto}: {path: string; goto: {line: number; nonce: number} | null}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const document = useProject((state) => state.documents[path]);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<string | null>(null);
  const [jump, setJump] = React.useState<{line: number; column?: number; nonce: number} | null>(goto);

  React.useEffect(() => {
    useProject.getState().loadText(path).catch((error: Error) => setLoadError(error.message));
  }, [path]);
  React.useEffect(() => {
    if (goto) setJump(goto);
  }, [goto]);

  const stored = document?.text ?? null;
  const text = draft ?? stored;
  // An outside change replaces a draft that matched the old text.
  React.useEffect(() => {
    setDraft((current) => (current !== null && current === stored ? null : current));
  }, [stored]);

  const parsed = React.useMemo(() => {
    if (text === null) return null;
    try {
      JSON.parse(text);
      return {ok: true as const};
    } catch (error) {
      return {ok: false as const, error: jsonErrorLocation(text, error)};
    }
  }, [text]);

  /** `typed`: from the code editor, which keeps its own undo (Format is an undo step of the workspace). */
  const change = (next: string, typed = true) => {
    try {
      JSON.parse(next);
      setDraft(null);
      useProject.getState().setText(path, next, {history: !typed});
    } catch {
      setDraft(next);
    }
  };
  const format = () => {
    if (text === null) return;
    try {
      change(`${JSON.stringify(JSON.parse(text), null, 2)}\n`, false);
    } catch {
      // Only valid JSON is formatted.
    }
  };
  const unsaved = document && document.text !== document.saved;

  if (loadError) return <EmptyState icon={CircleAlert} title={t("raw.loadFailed")} description={loadError} />;
  return (
    <>
      <header className="hairline-b flex h-11 shrink-0 items-center gap-2 px-3">
        <FileJson2 className="size-3.5 text-muted-foreground" strokeWidth={1.75} />
        <span className="min-w-0 truncate font-mono text-xs text-foreground">{path.slice(root.length + 1)}</span>
        {draft !== null ? (
          <span className="flex items-center gap-1 text-sm text-warning"><AlertTriangle className="size-3" />{t("raw.held")}</span>
        ) : unsaved ? (
          <span className="text-xs text-faint-foreground">{t("raw.saving")}</span>
        ) : document?.conflict ? (
          <span className="text-sm text-warning">{t("raw.conflict")}</span>
        ) : null}
        <div className="ml-auto flex items-center gap-0.5">
          {draft !== null && <TextButton icon={RotateCcw} onClick={() => setDraft(null)}>{t("raw.discard")}</TextButton>}
          <TextButton icon={WandSparkles} disabled={!parsed?.ok} onClick={format}>{t("raw.format")}</TextButton>
          <OpenExternalButton path={path} />
        </div>
      </header>
      {parsed && !parsed.ok && (
        <button
          type="button"
          onClick={() => setJump({line: parsed.error.line, column: parsed.error.column, nonce: Date.now()})}
          className="flex shrink-0 items-start gap-2 border-b border-danger/20 bg-danger/[0.07] px-3 py-1.5 text-left text-sm text-danger hover:bg-danger/[0.1]"
        >
          <CircleAlert className="mt-px size-3 shrink-0" />
          <span className="min-w-0 flex-1">
            {t("raw.parseError", {line: parsed.error.line, column: parsed.error.column})}
            <span className="ml-2 font-mono opacity-80">{parsed.error.message}</span>
          </span>
        </button>
      )}
      <ConflictBanner path={path} />
      <div className="min-h-0 flex-1">
        {text === null ? (
          <div className="p-4 text-xs text-faint-foreground">{t("common.loading")}</div>
        ) : (
          <CodeEditor value={text} onChange={(next) => change(next)} language="json" lint goto={jump} className="h-full" ariaLabel={path} />
        )}
      </div>
    </>
  );
}
