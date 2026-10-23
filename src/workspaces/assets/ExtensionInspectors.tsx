import {useEffect, useMemo, useRef, useState} from "react";
import {CircleAlert, Loader2, Puzzle} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {studioExtensions as messages} from "@/lib/i18n/messages/studio-extensions";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import type {LibraryEntry} from "@/lib/assets/library";
import {builtinKindOf} from "@/lib/extensions/patterns";
import {currentTheme, loadedSource, recordError, useStudioHost, type StudioSideState} from "@/lib/extensions/studio/host";
import {SandboxFrame} from "@/lib/extensions/studio/sandbox";
import {Pill, Section} from "@/components/studio/primitives";

// Inspectors extensions contribute for a file: for one of their own asset
// types (`*.model3.json`) or a built-in kind (image, audio, video, font,
// text). Each runs in its own sandboxed frame that Studio sizes; whatever it
// throws stays inside its section.

interface Match {
  side: StudioSideState;
  assetType: string;
  title: string;
}

function inspectorsFor(entry: LibraryEntry, sides: Record<string, StudioSideState>): Match[] {
  const kind = builtinKindOf(entry.name);
  const result: Match[] = [];
  for (const side of Object.values(sides)) {
    if (!side.compatible) continue;
    for (const inspector of side.contributes.inspectors ?? []) {
      const type = inspector?.assetType;
      if (typeof type !== "string") continue;
      const own = entry.assetType?.id === `${side.id}:${type}`;
      // A built-in kind's inspector shows only once its extension runs; an own type's says why it does not.
      const builtin = type === kind && side.status === "loaded";
      if (own || builtin) result.push({side, assetType: type, title: inspector.displayName || side.id});
    }
  }
  return result;
}

export function ExtensionInspectors({entry}: {entry: LibraryEntry}) {
  const sides = useStudioHost((state) => state.sides);
  const matches = useMemo(() => inspectorsFor(entry, sides), [entry, sides]);
  return (
    <>
      {matches.map((match) => (
        <Section
          key={`${match.side.id}:${match.assetType}`}
          title={<span className="flex min-w-0 items-center gap-1.5"><Puzzle className="size-3 shrink-0 text-cat-system" strokeWidth={1.75} /><span className="truncate">{match.title}</span></span>}
          actions={<Pill className="max-w-28 truncate font-mono">{match.side.id}</Pill>}
        >
          <InspectorFrame side={match.side} assetType={match.assetType} entry={entry} />
        </Section>
      ))}
    </>
  );
}

function InspectorFrame({side, assetType, entry}: {side: StudioSideState; assetType: string; entry: LibraryEntry}) {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const locale = useLocale((state) => state.locale);
  const container = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<{state: "loading" | "ready" | "failed"; message?: string}>({state: "loading"});
  const [thrown, setThrown] = useState<string | null>(null);
  const source = side.status === "loaded" ? loadedSource(side.id) : null;
  const permissions = side.permissions.join(",");

  useEffect(() => {
    if (!source || !root || !container.current) return;
    let alive = true;
    setPhase({state: "loading"});
    setThrown(null);
    const theme = currentTheme();
    const frame = new SandboxFrame({
      root,
      permissions: permissions ? permissions.split(",") as StudioSideState["permissions"] : [],
      source,
      container: container.current,
      title: `${side.id}: ${entry.name}`,
      className: "block size-full border-0 bg-transparent",
      locale,
      theme,
      onError: (message) => {
        recordError(side.id, message);
        if (alive) setThrown(message);
      },
      afterWrite: () => void useProject.getState().refreshFiles(),
    });
    frame.mount(assetType, {path: entry.rel, name: entry.name}, locale, theme).then(() => {
      if (alive) setPhase({state: "ready"});
    }, (error: Error) => {
      recordError(side.id, `${assetType}: ${error.message}`);
      if (alive) setPhase({state: "failed", message: error.message});
    });
    // The frame follows Studio's light/dark theme.
    const observer = new MutationObserver(() => frame.setTheme(currentTheme()));
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ["class"]});
    return () => {
      alive = false;
      observer.disconnect();
      frame.dispose();
    };
  }, [source, root, side.id, permissions, assetType, entry.rel, entry.name, entry.mtime, locale]);

  if (!source) {
    return (
      <div className="well flex flex-col items-start gap-1.5 rounded-md px-3 py-2.5 text-2xs text-muted-foreground">
        <span>{t("inspector.notLoaded", {extension: side.id, status: t(`status.${side.status}`)})}</span>
        <button type="button" className="text-blue hover:underline" onClick={() => useNav.getState().show({workspace: "extensions", item: "studio"})}>
          {t("inspector.openExtensions")}
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="well relative h-72 overflow-hidden rounded-md" data-testid="extension-inspector">
        <div ref={container} className="size-full" />
        {phase.state === "loading" && (
          <div className="absolute inset-0 flex items-center justify-center gap-1.5 text-2xs text-faint-foreground">
            <Loader2 className="size-3 animate-spin" /> {t("inspector.loading")}
          </div>
        )}
        {phase.state === "failed" && (
          <div className="absolute inset-0 flex items-start gap-1.5 bg-surface-2 p-3 text-2xs leading-relaxed text-danger">
            <CircleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 break-words">{t("inspector.failed", {message: phase.message ?? ""})}</span>
          </div>
        )}
      </div>
      {thrown && phase.state !== "failed" && (
        <p className="flex items-start gap-1.5 text-2xs leading-snug text-danger"><CircleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />{thrown}</p>
      )}
    </div>
  );
}
