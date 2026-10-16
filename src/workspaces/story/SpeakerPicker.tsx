import {useMemo, useState} from "react";
import {Check, MessageSquareOff} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {useProject} from "@/lib/project/store";
import {fuzzyScore} from "@/lib/story/editor-ops";
import {applySpeaker, doc, insertSpeakerBlock, refocusEditor, speakersNear, useEditor, type PickerPurpose} from "./controller";
import {FloatingPanel} from "./floating";
import {Avatar, unquote} from "./media";

// "@" or a click on a speaker chip: choose who speaks. Recent speakers come
// first with their Alt+number, then the cast, then other names the scene uses.

interface Row {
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

export function SpeakerPicker({anchor, purpose, index, current}: {
  anchor: HTMLElement | null;
  purpose: PickerPurpose;
  index?: number;
  current?: string | null;
}) {
  const t = useT(story);
  const characters = useProject((state) => state.characters);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const rows = useMemo(() => {
    const recent = speakersNear();
    const result: Row[] = [];
    if (purpose !== "speakerBlock") result.push({value: null, label: t("speaker.narration"), section: "none", hint: "Alt+0"});
    const used = new Set<string>();
    recent.forEach((name, at) => {
      const character = characters.find((item) => item.alias === unquote(name) || item.displayName === unquote(name) || item.doc?.aliases.includes(unquote(name)));
      result.push({value: name, label: character?.displayName ?? unquote(name), detail: character && character.alias !== unquote(name) ? character.alias : undefined, section: "recent", hint: `Alt+${at + 1}`, color: character?.doc?.nameColor});
      used.add(unquote(name));
      if (character) {
        used.add(character.alias);
        used.add(character.displayName);
      }
    });
    for (const character of characters) {
      if (used.has(character.alias) || used.has(character.displayName)) continue;
      result.push({value: character.alias, label: character.displayName, detail: character.alias, section: "cast", color: character.doc?.nameColor});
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

  const choose = (row: Row | undefined) => {
    if (!row) return;
    useEditor.setState({picker: null});
    if (purpose === "speakerBlock") {
      if (row.value) insertSpeakerBlock(row.value);
    } else if (purpose === "draft") applySpeaker(row.value);
    else applySpeaker(row.value, index);
    refocusEditor();
  };

  const close = (refocus = true) => {
    useEditor.setState({picker: null});
    if (refocus) refocusEditor();
  };

  let lastSection: string | null = null;
  return (
    <FloatingPanel anchor={anchor} width={280} className="p-1">
      <input
        autoFocus
        value={query}
        placeholder={t("speaker.placeholder")}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onBlur={(event) => {
          if (!(event.relatedTarget instanceof Element && event.relatedTarget.closest("[data-story-keep]"))) close(false);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((value) => Math.min(rows.length - 1, value + 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((value) => Math.max(0, value - 1));
          } else if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            choose(rows[active]);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.altKey && /^Digit\d$/u.test(event.code)) {
            event.preventDefault();
            const number = Number(event.code.slice(5));
            choose(number === 0 ? rows.find((row) => row.section === "none") : rows.filter((row) => row.section === "recent")[number - 1]);
          }
        }}
        className="mb-1 h-8 w-full rounded-md bg-white/[0.05] px-2.5 text-sm outline-none placeholder:text-faint-foreground"
      />
      <div className="max-h-72 overflow-y-auto overscroll-contain">
        {rows.map((row, at) => {
          const header = row.section !== lastSection && (row.section === "recent" || row.section === "cast" || row.section === "other") && !query.trim();
          lastSection = row.section;
          return (
            <div key={`${row.section}-${row.value ?? "none"}-${at}`}>
              {header && (
                <p className="px-2 pt-2 pb-1 text-2xs font-medium tracking-wide text-faint-foreground uppercase">
                  {t(row.section === "recent" ? "speaker.recent" : row.section === "cast" ? "speaker.characters" : "speaker.other")}
                </p>
              )}
              <button
                type="button"
                onMouseEnter={() => setActive(at)}
                onClick={() => choose(row)}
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
                {current !== undefined && (row.value ?? null) === (current ?? null) && <Check className="size-3 text-iris" />}
              </button>
            </div>
          );
        })}
      </div>
    </FloatingPanel>
  );
}
