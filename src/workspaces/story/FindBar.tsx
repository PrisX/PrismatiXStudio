import {useEffect, useMemo, useRef, useState} from "react";
import {toast} from "sonner";
import {ArrowDown, ArrowUp, CaseSensitive, ChevronRight, FileText, Loader2, Regex, Replace, ReplaceAll, WholeWord, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {findMatches, replaceAll, replaceOne, type TextMatch} from "@/lib/story/editor-ops";
import {writeWithHistory} from "@/lib/story/history";
import {IconButton, Segmented} from "@/components/studio/primitives";
import {doc, revealLine, writeText} from "./controller";
import {closeFind, useFind} from "./find-state";
import {scanProject} from "./scan";

// Find and replace in this scene (matches highlighted in the blocks, Enter
// steps through them) or in every scene (a results list that opens each one).

function Toggle({active, onClick, icon: Icon, label}: {active: boolean; onClick(): void; icon: typeof CaseSensitive; label: string}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn("flex size-6 items-center justify-center rounded-[5px] text-faint-foreground transition-colors hover:text-foreground", active && "bg-iris/15 text-iris hover:text-iris")}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </button>
  );
}

interface FileResult {
  path: string;
  sceneId: string;
  title: string;
  matches: (TextMatch & {preview: string})[];
}

export function FindBar({text}: {text: string}) {
  const t = useT(story);
  const find = useFind();
  const input = useRef<HTMLInputElement>(null);
  const scenes = useProject((state) => state.scenes);
  const [results, setResults] = useState<FileResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const stepped = useRef(false);
  const options = {caseSensitive: find.caseSensitive, wholeWord: find.wholeWord, regex: find.regex};

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [find.focusNonce]);

  const matches = useMemo(() => (find.scope === "scene" ? findMatches(text, find.query, options) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, find.query, find.caseSensitive, find.wholeWord, find.regex, find.scope]);

  useEffect(() => {
    if (find.active >= matches.length && matches.length > 0) useFind.setState({active: 0});
  }, [matches.length, find.active]);

  // All scenes: search the scanned texts after a short pause.
  useEffect(() => {
    if (find.scope !== "all" || !find.query) {
      setResults(null);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(() => {
      void scanProject().then((scan) => {
        if (!alive) return;
        const list: FileResult[] = [];
        for (const scene of scenes) {
          const source = useProject.getState().documents[scene.path]?.text ?? scan.texts.get(scene.path);
          if (!source) continue;
          const found = findMatches(source, find.query, options, 500);
          if (found.length === 0) continue;
          const lines = source.split(/\r?\n/u);
          list.push({
            path: scene.path, sceneId: scene.id, title: scene.title,
            matches: found.map((match) => ({...match, preview: lines[match.line] ?? ""})),
          });
        }
        setResults(list);
        setSearching(false);
      });
    }, 220);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [find.scope, find.query, find.caseSensitive, find.wholeWord, find.regex, scenes]);

  const go = (index: number) => {
    if (matches.length === 0) return;
    const next = (index + matches.length) % matches.length;
    useFind.setState({active: next});
    revealLine(matches[next]!.line + 1);
    requestAnimationFrame(() => input.current?.focus());
  };

  const replaceCurrent = () => {
    const match = matches[find.active];
    if (!match || !doc) return;
    const lines = doc.text.split(/(\r?\n)/u);
    const at = match.line * 2;
    lines[at] = replaceOne(lines[at]!, match, find.replacement);
    writeText(lines.join(""));
    go(find.active);
  };

  const replaceScene = () => {
    if (!doc) return;
    const result = replaceAll(doc.text, find.query, find.replacement, options);
    if (result.count > 0 && writeText(result.text)) toast(t("find.replaced", {count: result.count}));
  };

  const replaceEverywhere = async () => {
    if (!results) return;
    if (!confirmAll) {
      setConfirmAll(true);
      setTimeout(() => setConfirmAll(false), 3500);
      return;
    }
    setConfirmAll(false);
    let total = 0;
    for (const file of results) {
      const source = await useProject.getState().loadText(file.path).catch(() => null);
      if (source === null) continue;
      const result = replaceAll(source, find.query, find.replacement, options);
      if (result.count > 0 && writeWithHistory(file.path, result.text)) total += result.count;
    }
    toast(t("find.replaced", {count: total}));
  };

  const total = results?.reduce((sum, file) => sum + file.matches.length, 0) ?? 0;

  return (
    <div className="hairline-b shrink-0 px-3 py-2" data-story-keep="">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={t("find.toggleReplace")}
          title={t("find.toggleReplace")}
          onClick={() => useFind.setState({showReplace: !find.showReplace})}
          className="flex size-6 items-center justify-center rounded-md text-faint-foreground hover:text-foreground"
        >
          <ChevronRight className={cn("size-3.5 transition-transform duration-150", find.showReplace && "rotate-90")} strokeWidth={1.75} />
        </button>
        <div className="well flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md pr-1 pl-2 focus-within:border-ring/60">
          <input
            ref={input}
            value={find.query}
            placeholder={t("find.placeholder")}
            onChange={(event) => {
              stepped.current = false;
              useFind.setState({query: event.target.value, active: 0});
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                go(stepped.current ? find.active + (event.shiftKey ? -1 : 1) : find.active);
                stepped.current = true;
              } else if (event.key === "Escape") {
                event.preventDefault();
                closeFind();
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-faint-foreground"
          />
          <Toggle active={find.caseSensitive} onClick={() => useFind.setState({caseSensitive: !find.caseSensitive})} icon={CaseSensitive} label={t("find.case")} />
          <Toggle active={find.wholeWord} onClick={() => useFind.setState({wholeWord: !find.wholeWord})} icon={WholeWord} label={t("find.word")} />
          <Toggle active={find.regex} onClick={() => useFind.setState({regex: !find.regex})} icon={Regex} label={t("find.regex")} />
        </div>
        <span className="w-16 shrink-0 text-center font-mono text-2xs tabular-nums text-muted-foreground">
          {find.scope === "scene"
            ? find.query ? (matches.length > 0 ? t("find.count", {index: Math.min(find.active + 1, matches.length), count: matches.length}) : t("find.none")) : ""
            : searching ? <Loader2 className="mx-auto size-3 animate-spin" /> : find.query ? total : ""}
        </span>
        {find.scope === "scene" && (
          <>
            <IconButton icon={ArrowUp} label={t("find.prev")} shortcut="shift+enter" onClick={() => go(find.active - 1)} disabled={matches.length === 0} />
            <IconButton icon={ArrowDown} label={t("find.next")} shortcut="enter" onClick={() => go(find.active + 1)} disabled={matches.length === 0} />
          </>
        )}
        <Segmented
          size="xs"
          value={find.scope}
          onChange={(scope) => useFind.setState({scope})}
          options={[{value: "scene", label: t("find.scene")}, {value: "all", label: t("find.all")}]}
        />
        <IconButton icon={X} label={t("find.close")} shortcut="escape" onClick={closeFind} />
      </div>
      {find.showReplace && (
        <div className="mt-1.5 flex items-center gap-2 pl-8">
          <div className="well flex h-7 min-w-0 flex-1 items-center rounded-md px-2 focus-within:border-ring/60">
            <input
              value={find.replacement}
              placeholder={t("find.replacePlaceholder")}
              onChange={(event) => useFind.setState({replacement: event.target.value})}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (find.scope === "scene") replaceCurrent();
                } else if (event.key === "Escape") closeFind();
              }}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-faint-foreground"
            />
          </div>
          {find.scope === "scene" ? (
            <>
              <IconButton icon={Replace} label={t("find.replace")} onClick={replaceCurrent} disabled={matches.length === 0} />
              <IconButton icon={ReplaceAll} label={t("find.replaceAll")} onClick={replaceScene} disabled={matches.length === 0} />
            </>
          ) : (
            <button
              type="button"
              disabled={!results || total === 0}
              onClick={() => void replaceEverywhere()}
              className={cn(
                "h-7 shrink-0 rounded-md px-2.5 text-xs font-medium transition-colors disabled:opacity-40",
                confirmAll ? "bg-danger/80 text-white" : "bg-white/[0.08] text-foreground hover:bg-white/[0.12]",
              )}
            >
              {confirmAll ? `${t("find.replaceAll")} (${total})?` : t("find.replaceAll")}
            </button>
          )}
        </div>
      )}
      {find.scope === "all" && find.query && results && (
        <div className="mt-2 max-h-[40vh] overflow-y-auto overscroll-contain">
          {results.length === 0 && !searching && <p className="py-3 text-center text-xs text-faint-foreground">{t("find.none")}</p>}
          {results.length > 0 && <p className="px-1 pb-1 text-2xs text-faint-foreground">{t("find.results", {count: total, files: results.length})}</p>}
          {results.map((file) => (
            <div key={file.path} className="mb-1">
              <p className="flex items-center gap-1.5 px-1 py-1 text-2xs font-medium text-muted-foreground">
                <FileText className="size-3" strokeWidth={1.75} />
                <span className="truncate">{file.title}</span>
                <span className="font-mono text-faint-foreground">{file.sceneId}</span>
                <span className="ml-auto tabular-nums text-faint-foreground">{file.matches.length}</span>
              </p>
              {file.matches.slice(0, 50).map((match, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => useNav.getState().show({workspace: "story", path: file.path, line: match.line + 1})}
                  className="flex w-full items-baseline gap-2 rounded-md px-2 py-0.5 text-left hover:bg-white/[0.05]"
                >
                  <span className="w-8 shrink-0 text-right font-mono text-[10px] tabular-nums text-faint-foreground">{match.line + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                    {match.preview.slice(Math.max(0, match.column - 30), match.column)}
                    <mark className="rounded-[2px] bg-warning/30 text-foreground">{match.preview.slice(match.column, match.column + match.length)}</mark>
                    {match.preview.slice(match.column + match.length, match.column + match.length + 80)}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
