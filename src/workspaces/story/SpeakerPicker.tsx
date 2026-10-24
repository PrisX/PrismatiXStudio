import {useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {Check, MessageSquareOff} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {nameColorOf} from "@/lib/cast/name-style";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {
  applySpeaker, doc, insertSpeakerBlock, isCharacterSpeaker, openLineExtras, refocusEditor, speakersNear, useEditor, type PickerPurpose,
} from "./controller";
import {FloatingPanel} from "./floating";
import {Avatar, unquote} from "./media";

// Who speaks. Two ways in, one list: typing "@" at the start of a line lists
// speakers under it, filtered by what follows the "@" while the line keeps
// the keys (SpeakerMenu); a click on a speaker chip opens the same list with
// its own search field (SpeakerPicker). Recent speakers come first with their
// Alt+number, then the cast, then other names the scene uses.

export interface SpeakerRow {
  value: string | null;
  label: string;
  detail?: string;
  hint?: string;
  section: "none" | "recent" | "cast" | "other" | "custom";
  color?: string;
}

function quoteIfNeeded(name: string): string {
  return /[\s[\]「『（(“]/u.test(name) && !name.startsWith("\"") ? JSON.stringify(name) : name;
}

function useSpeakerRows(query: string, purpose: PickerPurpose): SpeakerRow[] {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  return useMemo(() => {
    const recent = speakersNear();
    const result: SpeakerRow[] = [];
    if (purpose !== "speakerBlock") result.push({value: null, label: t("speaker.narration"), section: "none", hint: "Alt+0"});
    const used = new Set<string>();
    recent.forEach((name, at) => {
      const character = characters.find((item) => item.alias === unquote(name) || item.displayName === unquote(name) || item.doc?.aliases.includes(unquote(name)));
      result.push({value: name, label: character?.displayName ?? unquote(name), detail: character && character.alias !== unquote(name) ? character.alias : undefined, section: "recent", hint: `Alt+${at + 1}`, color: nameColorOf(character?.doc)});
      used.add(unquote(name));
      if (character) {
        used.add(character.alias);
        used.add(character.displayName);
      }
    });
    for (const character of characters) {
      if (used.has(character.alias) || used.has(character.displayName)) continue;
      result.push({value: character.alias, label: character.displayName, detail: character.alias, section: "cast", color: nameColorOf(character.doc)});
      used.add(character.alias);
    }
    for (const name of doc?.facts.speakers ?? []) {
      if (used.has(unquote(name))) continue;
      result.push({value: name, label: unquote(name), section: "other"});
      used.add(unquote(name));
    }
    const trimmed = query.trim();
    if (!trimmed) return result;
    const filtered = result
      .map((row) => ({row, score: Math.max(fuzzyScore(trimmed, row.label), fuzzyScore(trimmed, row.value ?? ""), fuzzyScore(trimmed, row.detail ?? ""))}))
      .filter((entry) => entry.score >= 0 && entry.row.section !== "none")
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.row);
    if (!filtered.some((row) => row.value === trimmed || row.label === trimmed)) {
      filtered.push({value: quoteIfNeeded(trimmed), label: t("speaker.custom", {name: trimmed}), section: "custom"});
    }
    return filtered;
  }, [characters, purpose, query, t]);
}

/** Alt+0 is narration, Alt+1…9 the recent speakers, as everywhere in the editor. */
function rowByNumber(rows: SpeakerRow[], number: number): SpeakerRow | undefined {
  return number === 0 ? rows.find((row) => row.section === "none") : rows.filter((row) => row.section === "recent")[number - 1];
}

function SpeakerRows({rows, active, query, current, onHover, onChoose}: {
  rows: SpeakerRow[];
  active: number;
  query: string;
  current?: string | null;
  onHover(index: number): void;
  onChoose(row: SpeakerRow): void;
}) {
  const t = useT(story);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({block: "nearest"});
  }, [active, rows]);
  let lastSection: string | null = null;
  return (
    <div ref={list} role="listbox" className="max-h-72 overflow-y-auto overscroll-contain">
      {rows.map((row, at) => {
        const header = row.section !== lastSection && (row.section === "recent" || row.section === "cast" || row.section === "other") && !query.trim();
        lastSection = row.section;
        return (
          <div key={`${row.section}-${row.value ?? "none"}-${at}`}>
            {header && (
              <p className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                {t(row.section === "recent" ? "speaker.recent" : row.section === "cast" ? "speaker.characters" : "speaker.other")}
              </p>
            )}
            <button
              type="button"
              role="option"
              aria-selected={at === active}
              data-index={at}
              tabIndex={-1}
              onMouseEnter={() => onHover(at)}
              onClick={() => onChoose(row)}
              className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs", at === active ? "bg-white/[0.08] text-foreground" : "text-muted-foreground")}
            >
              {row.section === "none" ? (
                <span className="flex size-5 items-center justify-center rounded-full bg-white/[0.06]"><MessageSquareOff className="size-3" strokeWidth={1.75} /></span>
              ) : (
                <Avatar name={row.value} size={20} />
              )}
              <span className="min-w-0 flex-1 truncate" style={{color: row.color}}>{row.label}</span>
              {row.detail && <span className="truncate font-mono text-2xs text-faint-foreground">{row.detail}</span>}
              {row.hint && <span className="font-mono text-[10px] text-faint-foreground">{row.hint}</span>}
              {current !== undefined && (row.value ?? null) === (current ?? null) && <Check className="size-3 text-blue" />}
            </button>
          </div>
        );
      })}
    </div>
  );
}

// The "@" list under a line ----------------------------------------------------------------

// The line's key handler drives the open list through these (like the "/" menu).
let visible: SpeakerRow[] = [];

/** Arrow keys: moves the highlight, wrapping at the ends. */
export function speakerMenuMove(delta: 1 | -1) {
  if (visible.length === 0) return;
  const {speakerActive} = useEditor.getState();
  useEditor.setState({speakerActive: (speakerActive + delta + visible.length) % visible.length});
}

/** Enter/Tab: the highlighted speaker (null: narration), or undefined when the list is empty. */
export function speakerMenuChoice(): string | null | undefined {
  const row = visible[useEditor.getState().speakerActive] ?? visible[0];
  return row ? row.value : undefined;
}

/** Alt+digit while the list is open. */
export function speakerMenuNumber(number: number): string | null | undefined {
  return rowByNumber(visible, number)?.value;
}

export function SpeakerMenu({anchor, query, purpose, current, onChoose}: {
  anchor: HTMLElement | null;
  query: string;
  purpose: PickerPurpose;
  current?: string | null;
  onChoose(value: string | null): void;
}) {
  const t = useT(story);
  const rows = useSpeakerRows(query, purpose);
  const active = useEditor((state) => state.speakerActive);
  // Published from an effect, not during render: StrictMode's mount-unmount-mount would
  // otherwise leave the list empty until the next render, and the keys would find nothing.
  useLayoutEffect(() => {
    visible = rows;
    return () => {
      if (visible === rows) visible = [];
    };
  }, [rows]);
  return (
    <FloatingPanel anchor={anchor} width={280} className="overflow-hidden p-1" tour="story-speaker-menu">
      <SpeakerRows
        rows={rows}
        active={Math.min(active, rows.length - 1)}
        query={query}
        current={current}
        onHover={(index) => useEditor.setState({speakerActive: index})}
        onChoose={(row) => onChoose(row.value)}
      />
      <p className="hairline-t mt-1 px-2 pt-1.5 pb-1 text-2xs text-faint-foreground">{t(purpose === "draft" ? "speaker.navigateLine" : "speaker.navigate")}</p>
    </FloatingPanel>
  );
}

// The picker a speaker chip opens ----------------------------------------------------------

export function SpeakerPicker({anchor, purpose, index, current}: {
  anchor: HTMLElement | null;
  purpose: PickerPurpose;
  index?: number;
  current?: string | null;
}) {
  const t = useT(story);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Tab takes the highlight only once one was chosen (an arrow key or typing); untouched, it keeps who speaks.
  const [touched, setTouched] = useState(false);
  const rows = useSpeakerRows(query, purpose);

  /** Tab: the next field of the line, its expression (a registered character's dialogue line), else back to its text. */
  const next = (speaker: string | null | undefined) => {
    const line = purpose === "block" && index !== undefined ? doc?.model.blocks[index] : undefined;
    const dialogue = purpose === "draft" || line?.kind === "dialogue" || line?.kind === "narration";
    if (speaker && dialogue && isCharacterSpeaker(speaker)) openLineExtras("expression", purpose === "block" && index !== undefined ? {index} : undefined);
  };

  /** `asBlock` (Shift+Enter, for the line being written): a speaker block that starts with what is written. */
  const choose = (row: SpeakerRow | undefined, asBlock = false) => {
    if (!row) return;
    useEditor.setState({picker: null});
    if (purpose === "speakerBlock") {
      if (row.value) insertSpeakerBlock(row.value);
    } else if (purpose === "draft" && asBlock && row.value) insertSpeakerBlock(row.value, useEditor.getState().draft?.text ?? "");
    else if (purpose === "draft") applySpeaker(row.value);
    else applySpeaker(row.value, index);
    refocusEditor();
  };

  const close = (refocus = true) => {
    useEditor.setState({picker: null});
    if (refocus) refocusEditor();
  };

  return (
    <FloatingPanel anchor={anchor} width={280} className="p-1" tour="story-speaker-menu">
      {/* Focused once the panel is placed (see FloatingPanel): a hidden field cannot take focus. */}
      <input
        data-autofocus=""
        value={query}
        placeholder={t("speaker.placeholder")}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setTouched(true);
        }}
        onBlur={(event) => {
          if (!(event.relatedTarget instanceof Element && event.relatedTarget.closest("[data-story-keep]"))) close(false);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            setTouched(true);
            if (rows.length > 0) setActive((value) => (value + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
          } else if (event.key === "Tab" && event.shiftKey) {
            // Before the first field: back to the line.
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.key === "Tab" && purpose !== "speakerBlock") {
            event.preventDefault();
            event.stopPropagation();
            const row = touched ? rows[active] : undefined;
            if (row) choose(row);
            else close();
            next(row ? row.value : current);
          } else if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            event.stopPropagation();
            choose(rows[active], event.key === "Enter" && event.shiftKey);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.altKey && /^Digit\d$/u.test(event.code)) {
            event.preventDefault();
            event.stopPropagation();
            choose(rowByNumber(rows, Number(event.code.slice(5))));
          }
        }}
        className="mb-1 h-8 w-full rounded-md bg-white/[0.05] px-2.5 text-sm outline-none placeholder:text-faint-foreground"
      />
      <SpeakerRows rows={rows} active={active} query={query} current={current} onHover={setActive} onChoose={(row) => choose(row)} />
      {purpose === "draft" && <p className="hairline-t mt-1 px-2 pt-1.5 pb-1 text-2xs text-faint-foreground">{t("speaker.navigateLine")}</p>}
    </FloatingPanel>
  );
}
