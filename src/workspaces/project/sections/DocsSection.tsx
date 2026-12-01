import * as React from "react";
import {ArrowLeft, BookOpen, Eye, FilePlus2, FileText, Library, PenLine, Search} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {app, fs, shell} from "@/lib/host/bridge";
import {useDocumentTexts} from "@/lib/project/document-texts";
import {join, useProject} from "@/lib/project/store";
import {openExternally, OpenExternalButton} from "@/components/studio/open-external";
import {EmptyState, IconButton, SearchInput, Segmented} from "@/components/studio/primitives";
import {
  docRoot, listEngineDocs, projectDocs, reallyInside, searchDocs, tableOfContents, type DocEntry, type LinkTarget,
} from "@/lib/project-settings/docs";
import {CodeEditor} from "@/components/studio/code-editor";
import {ConflictBanner} from "@/components/studio/document-conflict";
import {Markdown} from "../ui/Markdown";
import {TextButton} from "@/components/studio/form-bits";

interface Location {
  path: string;
  anchor?: string;
  nonce: number;
}

/** Engine docs are read once per session; they do not change while the Studio runs. */
const engineCache: {root: string | null; docs: DocEntry[]; texts: Record<string, string>} = {root: null, docs: [], texts: {}};

function useEngineDocs(): {docs: DocEntry[]; texts: Record<string, string>; engineRoot: string | null; loading: boolean} {
  const [state, setState] = React.useState({docs: engineCache.docs, texts: engineCache.texts, engineRoot: engineCache.root, loading: engineCache.root === null});
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const info = await app.info().catch(() => null);
      const root = info?.engineRoot ?? null;
      if (!root) {
        if (!cancelled) setState({docs: [], texts: {}, engineRoot: null, loading: false});
        return;
      }
      if (engineCache.root !== root) {
        const docs = await listEngineDocs(root);
        const texts = await fs.readMany(docs.map((doc) => doc.path)).catch(() => ({} as Record<string, string | null>));
        engineCache.root = root;
        engineCache.docs = docs;
        engineCache.texts = Object.fromEntries(Object.entries(texts).filter((entry): entry is [string, string] => entry[1] !== null));
      }
      if (!cancelled) setState({docs: engineCache.docs, texts: engineCache.texts, engineRoot: root, loading: false});
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

export function DocsSection({request}: {request: {path?: string; anchor?: string; nonce: number} | null}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const files = useProject((state) => state.files);
  const engine = useEngineDocs();
  const ownDocs = React.useMemo(() => projectDocs(root, files), [root, files]);
  const allDocs = React.useMemo(() => [...engine.docs, ...ownDocs], [engine.docs, ownDocs]);
  const [history, setHistory] = React.useState<Location[]>([]);
  const [location, setLocation] = React.useState<Location | null>(null);
  const [query, setQuery] = React.useState("");
  const [mode, setMode] = React.useState<"read" | "edit">("read");
  const reader = React.useRef<HTMLDivElement>(null);
  const scroller = React.useRef<HTMLDivElement>(null);

  // Open the first doc (getting started) once the list is known.
  React.useEffect(() => {
    if (!location && allDocs.length > 0) setLocation({path: (engine.docs.find((doc) => /getting-started/u.test(doc.path)) ?? allDocs[0]!).path, nonce: 0});
  }, [allDocs, engine.docs, location]);
  React.useEffect(() => {
    if (request?.path) setLocation({path: request.path, anchor: request.anchor, nonce: request.nonce});
  }, [request]);

  const current = location ? allDocs.find((doc) => doc.path === location.path) ?? {path: location.path, title: location.path, group: "engine" as const, editable: location.path.startsWith(root)} : null;
  const editable = current?.group === "project" || (current?.path.startsWith(`${root}/`) ?? false);
  const ownPaths = React.useMemo(() => ownDocs.map((doc) => doc.path), [ownDocs]);
  const ownTexts = useDocumentTexts(ownPaths);
  const currentText = useProject((state) => (current && editable ? state.documents[current.path]?.text ?? null : null));
  React.useEffect(() => {
    if (current && editable) void useProject.getState().loadText(current.path).catch(() => undefined);
    if (!editable) setMode("read");
  }, [current?.path, editable]); // eslint-disable-line react-hooks/exhaustive-deps

  const [looseText, setLooseText] = React.useState<Record<string, string>>({});
  const text = current
    ? editable ? currentText : engine.texts[current.path] ?? looseText[current.path] ?? null
    : null;
  React.useEffect(() => {
    if (!current || editable || text !== null) return;
    void fs.read(current.path).then((content) => setLooseText((map) => ({...map, [current.path]: content}))).catch(() => undefined);
  }, [current, editable, text]);

  const toc = React.useMemo(() => (text ? tableOfContents(text) : []), [text]);
  const hits = React.useMemo(() => {
    const searchable = [
      ...engine.docs.map((doc) => ({path: doc.path, text: engine.texts[doc.path] ?? ""})),
      ...ownDocs.map((doc, at) => ({path: doc.path, text: ownTexts[at] ?? ""})),
    ];
    return searchDocs(searchable, query);
  }, [engine, ownDocs, ownTexts, query]);

  const go = React.useCallback((path: string, anchor?: string) => {
    setHistory((stack) => (location ? [...stack, location].slice(-50) : stack));
    setLocation({path, anchor, nonce: Date.now()});
  }, [location]);

  // Scroll to the requested anchor (or the top) after the document renders.
  React.useEffect(() => {
    const container = scroller.current;
    if (!container || !location || text === null || mode !== "read") return;
    requestAnimationFrame(() => {
      if (location.anchor) {
        const target = reader.current?.querySelector(`[id="${CSS.escape(location.anchor)}"]`);
        if (target) target.scrollIntoView({block: "start"});
      } else container.scrollTop = 0;
    });
  }, [location, text, mode]);

  // Mark the search words in the open document.
  React.useEffect(() => {
    const container = reader.current;
    if (!container || mode !== "read") return;
    for (const mark of container.querySelectorAll("mark[data-px-hit]")) mark.replaceWith(document.createTextNode(mark.textContent ?? ""));
    container.normalize();
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      const value = node.nodeValue ?? "";
      const lower = value.toLowerCase();
      let at = lower.indexOf(needle);
      if (at < 0) continue;
      const fragment = document.createDocumentFragment();
      let last = 0;
      while (at >= 0) {
        fragment.append(value.slice(last, at));
        const mark = document.createElement("mark");
        mark.dataset.pxHit = "";
        mark.textContent = value.slice(at, at + needle.length);
        fragment.append(mark);
        last = at + needle.length;
        at = lower.indexOf(needle, last);
      }
      fragment.append(value.slice(last));
      node.replaceWith(fragment);
    }
  }, [query, text, mode, location]);

  const docRoots = React.useMemo(() => [root || null, engine.engineRoot], [root, engine.engineRoot]);
  const onLink = async (target: LinkTarget) => {
    if (!current) return;
    const blocked = (href: string) => toast.error(t("docs.linkBlocked"), {description: href});
    if (target.kind === "anchor") setLocation({path: current.path, anchor: target.id, nonce: Date.now()});
    else if (target.kind === "external") void shell.openUrl(target.url);
    else if (target.kind === "blocked") blocked(target.href);
    // A file inside the folder by name may still lead outside it through a link or junction.
    else if (!await reallyInside(target.path, docRoot(current.path, docRoots))) blocked(target.path);
    else if (target.kind === "doc") go(target.path, target.id);
    else void openExternally(target.path);
  };

  const back = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory((stack) => stack.slice(0, -1));
    setLocation({...previous, nonce: Date.now()});
  };

  const createReadme = async () => {
    const path = join(root, "README.md");
    const name = useProject.getState().manifest?.name ?? "Game";
    useProject.getState().setText(path, `# ${name}\n\n${t("docs.readmeTemplate")}\n`, {immediate: true});
    await useProject.getState().saveAll();
    await useProject.getState().refreshFiles();
    go(path);
    setMode("edit");
    toast.success(t("docs.readmeCreated"));
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[min(16rem,38%)] shrink-0 flex-col border-r border-white/[0.05]">
        <div className="p-2">
          <SearchInput value={query} onChange={setQuery} placeholder={t("docs.search")} />
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-3">
          {query.trim().length >= 2 ? (
            <div className="space-y-0.5">
              <p className="px-2 py-1 text-xs text-faint-foreground">{t("docs.hits", {count: hits.length})}</p>
              {hits.map((hit) => {
                const doc = allDocs.find((entry) => entry.path === hit.path);
                return (
                  <button
                    key={`${hit.path}-${hit.line}`}
                    type="button"
                    onClick={() => go(hit.path, hit.heading)}
                    className="block w-full rounded-md px-2 py-1.5 text-left hover:bg-white/[0.05]"
                  >
                    <span className="block truncate text-xs text-faint-foreground">{doc?.title ?? hit.path}</span>
                    <span className="line-clamp-2 text-sm text-muted-foreground">{hit.snippet}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <DocGroup title={t("docs.engine")} icon={Library}>
                {engine.loading && <p className="px-2 py-1 text-xs text-faint-foreground">{t("common.loading")}</p>}
                {!engine.loading && engine.docs.length === 0 && <p className="px-2 py-1 text-xs leading-snug text-faint-foreground">{t("docs.noEngine")}</p>}
                {engine.docs.map((doc) => (
                  <DocLink key={doc.path} doc={doc} active={doc.path === current?.path} onClick={() => go(doc.path)} />
                ))}
              </DocGroup>
              {/* Without an open project (Help > Documentation on Home) there are only the engine's docs. */}
              {root && (
                <DocGroup title={t("docs.project")} icon={FileText}>
                  {ownDocs.map((doc) => (
                    <DocLink key={doc.path} doc={doc} active={doc.path === current?.path} onClick={() => go(doc.path)} />
                  ))}
                  {!ownDocs.some((doc) => /readme\.md$/iu.test(doc.path)) && (
                    <TextButton icon={FilePlus2} onClick={() => void createReadme()} className="w-full justify-start">{t("docs.createReadme")}</TextButton>
                  )}
                </DocGroup>
              )}
              {toc.length > 1 && mode === "read" && (
                <DocGroup title={t("docs.contents")} icon={BookOpen}>
                  {toc.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setLocation((value) => value && {...value, anchor: entry.id, nonce: Date.now()})}
                      className={cn("block w-full truncate rounded px-2 py-0.5 text-left text-sm text-muted-foreground hover:bg-white/[0.05] hover:text-foreground", entry.depth === 1 && "font-medium text-foreground", entry.depth === 3 && "pl-5")}
                      title={entry.text}
                    >
                      {entry.text}
                    </button>
                  ))}
                </DocGroup>
              )}
            </>
          )}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="hairline-b flex h-11 shrink-0 items-center gap-2 px-3">
          <IconButton icon={ArrowLeft} label={t("docs.back")} disabled={history.length === 0} onClick={back} />
          <span className="min-w-0 truncate text-sm text-foreground">{current?.title ?? t("docs.title")}</span>
          {current && <span className="hidden truncate font-mono text-xs text-faint-foreground lg:inline">{current.path.startsWith(`${root}/`) ? current.path.slice(root.length + 1) : current.path.split("/").slice(-2).join("/")}</span>}
          <div className="ml-auto flex items-center gap-1">
            {editable && (
              <Segmented
                size="xs"
                value={mode}
                onChange={(value) => setMode(value as "read" | "edit")}
                options={[{value: "read", label: t("docs.read"), icon: Eye}, {value: "edit", label: t("docs.edit"), icon: PenLine}]}
              />
            )}
            {current && <OpenExternalButton path={current.path} />}
          </div>
        </header>
        {!current ? (
          <EmptyState icon={Search} title={t("docs.empty.title")} description={t("docs.empty.description")} />
        ) : text === null ? (
          <div className="space-y-3 p-10">
            {[70, 92, 84, 60].map((width) => <div key={width} className="h-3 animate-pulse rounded bg-white/[0.05]" style={{width: `${width}%`}} />)}
          </div>
        ) : mode === "edit" && editable ? (
          <>
            <ConflictBanner path={current.path} />
            <div className="grid min-h-0 flex-1 grid-cols-2">
              <div className="min-h-0 border-r border-white/[0.05]">
                <CodeEditor value={text} language="markdown" onChange={(next) => useProject.getState().setText(current.path, next, {history: false})} className="h-full" ariaLabel={current.title} />
              </div>
              <div className="min-h-0 overflow-auto px-8 py-6">
                <Markdown source={text} path={current.path} roots={docRoots} onLink={onLink} />
              </div>
            </div>
          </>
        ) : (
          <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
            <div className="mx-auto max-w-[52rem] px-10 py-8">
              <Markdown ref={reader} source={text} path={current.path} roots={docRoots} onLink={onLink} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DocGroup({title, icon: Icon, children}: {title: string; icon: typeof Library; children: React.ReactNode}) {
  return (
    <div className="pt-3">
      <p className="flex items-center gap-1.5 px-2 pb-1 text-sm font-medium text-muted-foreground">
        <Icon className="size-3" strokeWidth={1.75} /> {title}
      </p>
      <div className="space-y-px">{children}</div>
    </div>
  );
}

function DocLink({doc, active, onClick}: {doc: DocEntry; active: boolean; onClick(): void}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-7 w-full items-center rounded-md px-2 text-left text-sm transition-colors",
        active ? "bg-surface-3 text-foreground ring-1 ring-inset ring-edge-strong" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
      )}
      title={doc.path}
    >
      <span className="truncate">{doc.title}</span>
    </button>
  );
}
