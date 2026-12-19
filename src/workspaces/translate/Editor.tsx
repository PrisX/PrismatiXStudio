import * as React from "react";
import {AlertTriangle, Copy, Keyboard, Loader2, RefreshCw} from "lucide-react";
import {useT} from "@/lib/i18n";
import {l10n as messages} from "@/lib/i18n/messages/l10n";
import {useL10n} from "@/lib/l10n/store";
import type {Unit, UnitState} from "@/lib/l10n/engine";
import {codesOf, visibleLength, wordDiff} from "@/lib/l10n/text";
import {diagnosticHeadline, diagnosticHint} from "@/components/studio/diagnostic-text";
import {EmptyState, IconButton, Pill, SearchInput, Segmented, ShortcutKeys} from "@/components/studio/primitives";
import {PausedState} from "@/components/studio/paused-state";
import {VirtualList, type VirtualListHandle} from "@/components/studio/virtual-list";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {TagField, type TagFieldHandle} from "./TagField";
import {useTranslateUi, type UnitFilter} from "./ui-state";

// Translating in the Studio, for small teams who translate themselves: the
// source line with its speaker beside the translation, one line at a time
// from the keyboard. The line being edited shows the lines around it, an
// outdated line's old and new source, its tags to insert and the screen's
// character limit. Saved lines go through the same checks as a translator's
// file (lib/l10n/store.ts).

const stateTone: Record<UnitState, "success" | "warning" | "neutral"> = {translated: "success", stale: "warning", missing: "neutral"};

function matches(unit: Unit, filter: UnitFilter, file: string, query: string): boolean {
  if (filter !== "all" && unit.state !== filter) return false;
  if (file && unit.file !== file) return false;
  if (!query) return true;
  const needle = query.toLowerCase();
  return unit.source.toLowerCase().includes(needle) || unit.target.toLowerCase().includes(needle) || unit.speaker.toLowerCase().includes(needle) || unit.id.includes(needle);
}

/** A line's text with its tags and placeholders drawn as chips. */
function CodedText({text, className}: {text: string; className?: string}) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  codesOf(text).forEach((code, index) => {
    if (code.start > at) parts.push(text.slice(at, code.start));
    parts.push(<span key={index} className="rounded-[4px] bg-white/[0.1] px-0.5 font-mono text-[0.875em] text-muted-foreground shadow-[0_0_0_1px_rgb(255_255_255/0.18)]">{code.text}</span>);
    at = code.end;
  });
  parts.push(text.slice(at));
  return <span className={className}>{parts}</span>;
}

function Context({label, text}: {label: string; text: string}) {
  if (!text) return null;
  return (
    <p className="flex gap-2 text-xs leading-5 text-faint-foreground">
      <span className="w-8 shrink-0 text-right">{label}</span>
      <span className="min-w-0 truncate" title={text}>{text}</span>
    </p>
  );
}

function SourceDiff({before, after}: {before: string; after: string}) {
  return (
    <p className="text-sm leading-6">
      {wordDiff(before, after).map((part, index) => (
        <span key={index} className={cn(part.kind === "removed" && "bg-danger/15 text-danger line-through decoration-danger/60", part.kind === "added" && "bg-success/15 text-success")}>{part.text}</span>
      ))}
    </p>
  );
}

function KeysHelp() {
  const t = useT(messages);
  const keys: [string, string][] = [["enter", t("editor.key.next")], ["alt+down", t("editor.key.move")], ["escape", t("editor.key.revert")], ["alt+c", t("editor.key.copy")], ["alt+1", t("editor.key.insert")]];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton icon={Keyboard} label={t("editor.keys")} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <ul className="space-y-1.5">
          {keys.map(([key, label]) => (
            <li key={key} className="flex items-center justify-between gap-3 text-sm text-muted-foreground"><span>{label}</span><ShortcutKeys shortcut={key} /></li>
          ))}
        </ul>
        <p className="mt-2 border-t border-edge pt-2 text-sm text-muted-foreground">{t("editor.protected")}</p>
      </PopoverContent>
    </Popover>
  );
}

const kindLabel = (unit: Unit, t: (key: "editor.kind.narration" | "editor.kind.choice" | "editor.kind.string") => string) =>
  unit.speaker || (unit.kind === "choice" ? t("editor.kind.choice") : unit.kind === "string" ? t("editor.kind.string") : t("editor.kind.narration"));

function Row({unit, selected, locale, onSelect, onMove, fieldRef}: {
  unit: Unit;
  selected: boolean;
  locale: string;
  onSelect(): void;
  onMove(step: number): void;
  fieldRef(handle: TagFieldHandle | null): void;
}) {
  const t = useT(messages);
  const edit = useL10n((state) => state.edits[unit.id]);
  const [draft, setDraft] = React.useState<string | null>(null);
  const value = draft ?? edit?.target ?? unit.target;
  const codes = React.useMemo(() => codesOf(unit.source).map((code) => code.text), [unit.source]);
  const handle = React.useRef<TagFieldHandle | null>(null);
  const length = visibleLength(value);
  const over = unit.maxCharacters !== null && length > unit.maxCharacters;
  const refused = edit && !edit.saving && edit.problems.length > 0;

  // An outdated line saved as it is (Enter) is confirmed against its new source.
  const commit = (confirm = false) => {
    if (draft === null) {
      if (confirm && unit.state === "stale" && !edit && unit.target.trim() !== "") useL10n.getState().save(unit.id, unit.target);
      return;
    }
    const text = draft.trim();
    setDraft(null);
    // An emptied field takes the line's translation away (the game shows the source language there again).
    if (text === "" ? (edit?.target ?? unit.target) !== "" : text !== (edit?.target ?? unit.target) || (confirm && unit.state === "stale")) useL10n.getState().save(unit.id, text);
  };

  return (
    <div
      data-unit={unit.id}
      onMouseDown={() => !selected && onSelect()}
      className={cn("border-b border-edge px-3 py-2.5", selected ? "bg-blue/[0.07] shadow-[inset_0_0_0_1px_rgb(82_168_255/0.45)]" : "hover:bg-white/[0.02]")}
    >
      {selected && <div className="mb-1.5 space-y-0.5"><Context label={t("editor.before")} text={unit.before} /></div>}
      <div className="grid grid-cols-2 gap-4">
        <div className="min-w-0">
          <div className="mb-1 flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium text-muted-foreground">{kindLabel(unit, t)}</span>
            <span className="truncate font-mono text-meta text-faint-foreground" title={unit.id}>{unit.file.split("/").pop()}{unit.line ? `:${unit.line}` : ""}</span>
          </div>
          <CodedText text={unit.source} className="block text-prose leading-relaxed break-words text-foreground" />
          {selected && unit.state === "stale" && unit.previousSource && (
            <div className="mt-2 rounded-md border border-warning/25 bg-warning/[0.06] px-2 py-1.5">
              <p className="mb-0.5 text-xs font-medium text-warning">{t("editor.oldSource")}</p>
              <SourceDiff before={unit.previousSource} after={unit.source} />
            </div>
          )}
        </div>
        <div className="min-w-0">
          <div className="mb-1 flex h-5 items-center justify-end gap-1.5">
            {edit?.saving ? <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />{t("editor.saving")}</span>
              : <Pill tone={refused ? "danger" : stateTone[unit.state]}>{refused ? <AlertTriangle className="size-3" /> : null}{t(`state.${unit.state}`)}</Pill>}
          </div>
          <TagField
            ref={(next) => {
              handle.current = next;
              fieldRef(next);
            }}
            aria-label={t("editor.placeholder")}
            lang={locale}
            value={value}
            codes={codes}
            invalid={Boolean(refused) || over}
            placeholder={t("editor.placeholder")}
            onFocus={() => !selected && onSelect()}
            onBlur={() => commit()}
            onChange={(next) => setDraft(next)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                commit(true);
                onMove(1);
              } else if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                event.preventDefault();
                commit();
                onMove(event.key === "ArrowDown" ? 1 : -1);
              } else if (event.key === "Escape") {
                event.preventDefault();
                setDraft(null);
                if (refused) useL10n.getState().drop(unit.id);
              } else if (event.altKey && event.code === "KeyC") {
                event.preventDefault();
                setDraft(unit.source);
              }
            }}
          />
          {refused && (
            <div className="mt-1.5 space-y-0.5">
              {edit.problems.map((record, index) => (
                <p key={index} className="text-sm leading-snug">
                  <span className="text-danger">{diagnosticHeadline(record)}</span>
                  {diagnosticHint(record) && <span className="block text-muted-foreground">{diagnosticHint(record)}</span>}
                </p>
              ))}
            </div>
          )}
          {selected && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {codes.length > 0 && <span className="text-xs text-faint-foreground">{t("editor.insert")}</span>}
              {codes.slice(0, 9).map((code, index) => (
                <button key={`${code}-${index}`} type="button" tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={() => handle.current?.insert(code)}
                  title={`Alt+${index + 1}`}
                  className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-edge-strong bg-surface-3 px-1.5 font-mono text-xs text-muted-foreground hover:border-edge-hover hover:text-foreground">
                  {code}
                </button>
              ))}
              <Button size="xs" variant="ghost" tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={() => setDraft(unit.source)} className="ml-auto">
                <Copy />{t("editor.copySource")}
              </Button>
              {unit.maxCharacters !== null && (
                <span className={cn("font-mono text-xs tabular-nums", over ? "text-danger" : "text-faint-foreground")}>{t("editor.limit", {count: length, max: unit.maxCharacters})}</span>
              )}
            </div>
          )}
        </div>
      </div>
      {selected && <div className="mt-1.5"><Context label={t("editor.after")} text={unit.after} /></div>}
    </div>
  );
}

export function TranslateEditor({locale}: {locale: string}) {
  const t = useT(messages);
  const units = useL10n((state) => state.units);
  const filter = useTranslateUi((state) => state.filter);
  const file = useTranslateUi((state) => state.file);
  const query = useTranslateUi((state) => state.query);
  const focus = useTranslateUi((state) => state.focus);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const list = React.useRef<VirtualListHandle>(null);
  const fields = React.useRef(new Map<string, TagFieldHandle>());

  React.useEffect(() => {
    void useL10n.getState().loadUnits();
  }, [locale]);

  const all = units.state === "ready" ? units.value : [];
  const counts = React.useMemo(() => ({
    missing: all.filter((unit) => unit.state === "missing").length,
    stale: all.filter((unit) => unit.state === "stale").length,
    all: all.length,
  }), [all]);
  const files = React.useMemo(() => [...new Set(all.map((unit) => unit.file))], [all]);

  // The rows a filter shows stay until it changes or the lines are read again, so a line translated under
  // "Untranslated" does not jump away while the next one is typed.
  const at = units.state === "ready" ? units.at : undefined;
  const shownIds = React.useMemo(() => all.filter((unit) => matches(unit, filter, file, query)).map((unit) => unit.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filter, file, query, at, locale]);
  const byId = React.useMemo(() => new Map(all.map((unit) => [unit.id, unit])), [all]);
  const shown = React.useMemo(() => shownIds.map((id) => byId.get(id)).filter((unit): unit is Unit => Boolean(unit)), [shownIds, byId]);

  const select = React.useCallback((id: string, focusField = true) => {
    setSelectedId(id);
    const index = shownIds.indexOf(id);
    if (index >= 0) list.current?.scrollToIndex(index, "auto");
    if (!focusField) return;
    // The next row is usually drawn already; one scrolled into view is drawn on the next frames.
    const field = fields.current.get(id);
    if (field) field.focus();
    else {
      const later = () => fields.current.get(id)?.focus();
      requestAnimationFrame(() => requestAnimationFrame(later));
      // A page in the background draws no frames: a timer too.
      setTimeout(later, 80);
    }
  }, [shownIds]);

  // A line asked for from elsewhere (a problem of a translator's file): shown whatever the filter.
  React.useEffect(() => {
    if (!focus || units.state !== "ready") return;
    if (!byId.has(focus.id)) return;
    if (!shownIds.includes(focus.id)) {
      useTranslateUi.setState({filter: "all", file: "", query: ""});
      return;
    }
    select(focus.id);
    useTranslateUi.setState({focus: null});
  }, [focus, units.state, byId, shownIds, select]);

  const move = (from: string, step: number) => {
    const index = shownIds.indexOf(from);
    const next = shownIds[Math.min(shownIds.length - 1, Math.max(0, index + step))];
    if (next) select(next);
  };

  if (units.state === "paused") return <PausedState />;
  if (units.state === "unsupported") return <EmptyState icon={AlertTriangle} title={t("unsupported")} />;
  if (units.state === "failed") {
    return (
      <EmptyState icon={AlertTriangle} title={t("failed")} description={units.problems.map((record) => diagnosticHeadline(record)).join("\n") || units.message}>
        <Button size="sm" variant="secondary" onClick={() => void useL10n.getState().loadUnits(true)}><RefreshCw />{t("retry")}</Button>
      </EmptyState>
    );
  }
  if (units.state !== "ready") return <EmptyState icon={Loader2} title={t("loading")} />;
  if (all.length === 0) return <EmptyState title={t("editor.noUnits")} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b flex h-10 shrink-0 items-center gap-2 px-3">
        <Segmented<UnitFilter>
          value={filter}
          onChange={(value) => useTranslateUi.setState({filter: value})}
          options={[
            {value: "missing", label: <>{t("state.missing")} <span className="font-mono tabular-nums text-faint-foreground">{counts.missing}</span></>},
            {value: "stale", label: <>{t("state.stale")} <span className="font-mono tabular-nums text-faint-foreground">{counts.stale}</span></>},
            {value: "all", label: <>{t("editor.filter.all")} <span className="font-mono tabular-nums text-faint-foreground">{counts.all}</span></>},
          ]}
        />
        {files.length > 1 && (
          <select
            aria-label={t("progress.files")}
            value={file}
            onChange={(event) => useTranslateUi.setState({file: event.target.value})}
            className="field h-7 max-w-56 min-w-0 rounded-md px-1.5 text-sm text-foreground"
          >
            <option value="">{t("editor.allFiles")}</option>
            {files.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        )}
        <SearchInput value={query} onChange={(value) => useTranslateUi.setState({query: value})} placeholder={t("editor.search")} className="w-56 min-w-0" />
        <div className="ml-auto flex items-center gap-0.5">
          <KeysHelp />
        </div>
      </div>
      {shown.length === 0 ? (
        <EmptyState title={filter !== "all" && !query && !file ? t("editor.allDone") : t("editor.empty")} />
      ) : (
        <VirtualList
          handle={list}
          className="min-h-0 flex-1 overflow-y-auto"
          count={shown.length}
          estimateSize={() => 96}
          getKey={(index) => shown[index]!.id}
          renderRow={(index) => {
            const unit = shown[index]!;
            return (
              <Row
                unit={unit}
                locale={locale}
                selected={unit.id === selectedId}
                onSelect={() => select(unit.id, false)}
                onMove={(step) => move(unit.id, step)}
                fieldRef={(handle) => {
                  if (handle) fields.current.set(unit.id, handle);
                  else fields.current.delete(unit.id);
                }}
              />
            );
          }}
        />
      )}
    </div>
  );
}
