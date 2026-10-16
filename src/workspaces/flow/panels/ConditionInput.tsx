import {useEffect, useRef, useState} from "react";
import {Variable} from "lucide-react";
import {cn} from "@/lib/utils";
import {inputClass} from "@/components/studio/fields";

// A condition field (`affection > 3 && met_aoi`) that completes variable names
// declared anywhere in the project.

export interface VariableOption {
  name: string;
  type?: string;
}

function wordAt(text: string, caret: number): {start: number; word: string} {
  let start = caret;
  while (start > 0 && /[A-Za-z0-9_.]/u.test(text[start - 1]!)) start -= 1;
  return {start, word: text.slice(start, caret)};
}

export function ConditionInput({value, onCommit, variables, placeholder, live, autoFocus, onEnter, className}: {
  value: string;
  onCommit(value: string): void;
  variables: readonly VariableOption[];
  placeholder?: string;
  /** Commit on every keystroke (inside a form) instead of on blur. */
  live?: boolean;
  autoFocus?: boolean;
  /** Enter with no suggestion open. */
  onEnter?: () => void;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [caret, setCaret] = useState(value.length);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(value), [value]);

  const {start, word} = wordAt(draft, caret);
  const suggestions = open && word.length > 0
    ? variables.filter((item) => item.name.toLowerCase().startsWith(word.toLowerCase()) && item.name !== word).slice(0, 8)
    : open && word.length === 0 && /(^|[\s(!&|=<>+-])$/u.test(draft.slice(0, caret)) ? variables.slice(0, 8) : [];
  useEffect(() => setActive(0), [word]);

  const update = (next: string, nextCaret: number) => {
    setDraft(next);
    setCaret(nextCaret);
    if (live) onCommit(next);
  };

  const accept = (name: string) => {
    const next = `${draft.slice(0, start)}${name}${draft.slice(caret)}`;
    const nextCaret = start + name.length;
    update(next, nextCaret);
    setOpen(false);
    requestAnimationFrame(() => input.current?.setSelectionRange(nextCaret, nextCaret));
  };

  return (
    <div className={cn("relative", className)}>
      <input
        ref={input}
        value={draft}
        autoFocus={autoFocus}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(event) => {
          update(event.target.value, event.target.selectionStart ?? event.target.value.length);
          setOpen(true);
        }}
        onSelect={(event) => setCaret((event.target as HTMLInputElement).selectionStart ?? 0)}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setTimeout(() => setOpen(false), 120);
          if (!live && draft !== value) onCommit(draft);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (suggestions.length > 0 && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setActive((index) => (index + (event.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
            return;
          }
          if (suggestions.length > 0 && (event.key === "Tab" || event.key === "Enter")) {
            event.preventDefault();
            accept(suggestions[active]!.name);
            return;
          }
          if (event.key === "Escape" && open && suggestions.length > 0) {
            event.stopPropagation();
            setOpen(false);
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            if (!live && draft !== value) onCommit(draft);
            onEnter?.();
          }
        }}
        className={cn(inputClass, "font-mono")}
      />
      {suggestions.length > 0 && (
        <div className="glass-strong absolute top-full right-0 left-0 z-50 mt-1 max-h-56 overflow-y-auto rounded-md p-1">
          {suggestions.map((item, index) => (
            <button
              key={item.name}
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                accept(item.name);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn("flex h-6 w-full items-center gap-2 rounded px-1.5 text-left font-mono text-2xs", index === active ? "bg-white/[0.08] text-foreground" : "text-muted-foreground")}
            >
              <Variable className="size-3 shrink-0 text-cat-system" strokeWidth={1.75} />
              <span className="truncate">{item.name}</span>
              {item.type && <span className="ml-auto text-[10px] text-faint-foreground">{item.type}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
