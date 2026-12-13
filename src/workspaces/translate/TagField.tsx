import * as React from "react";
import {codesOf, insideCode, keepsCodesWhole, wholeCodeRange} from "@/lib/l10n/text";
import {cn} from "@/lib/utils";

// A translation field whose tags and placeholders cannot be broken by typing:
// they are drawn as chips behind the text, typing inside one is refused,
// Backspace and Delete take a whole one, and only the source line's codes can
// be pasted or inserted (Alt+1…9 inserts the source's first nine). Enter
// saves; the field never holds a line break.

export interface TagFieldHandle {
  focus(): void;
  insert(code: string): void;
}

export const TagField = React.forwardRef<TagFieldHandle, {
  value: string;
  /** The source line's codes, in order (what may be inserted). */
  codes: readonly string[];
  onChange(value: string): void;
  onKeyDown?(event: React.KeyboardEvent<HTMLTextAreaElement>): void;
  onFocus?(): void;
  onBlur?(): void;
  placeholder?: string;
  lang?: string;
  invalid?: boolean;
  className?: string;
  "aria-label"?: string;
}>(function TagField({value, codes, onChange, onKeyDown, onFocus, onBlur, placeholder, lang, invalid, className, ...aria}, ref) {
  const area = React.useRef<HTMLTextAreaElement>(null);
  const caret = React.useRef<number | null>(null);
  const allowed = React.useMemo(() => [...new Set([...codes, ...codesOf(value).map((code) => code.text)])], [codes, value]);

  const commit = React.useCallback((next: string, at: number) => {
    caret.current = at;
    onChange(next);
  }, [onChange]);

  const insert = React.useCallback((code: string) => {
    const element = area.current;
    if (!element) return;
    let start = element.selectionStart;
    let end = element.selectionEnd;
    // Never inside another code: after it.
    for (const other of codesOf(value)) {
      if (other.start < start && other.end > start) start = other.end;
      if (other.start < end && other.end > end) end = other.end;
    }
    end = Math.max(start, end);
    commit(value.slice(0, start) + code + value.slice(end), start + code.length);
  }, [value, commit]);

  React.useImperativeHandle(ref, () => ({focus: () => area.current?.focus(), insert}), [insert]);

  // Keep the caret where an edit put it (a controlled value moves it to the end).
  React.useLayoutEffect(() => {
    const at = caret.current;
    if (at === null || !area.current) return;
    caret.current = null;
    area.current.setSelectionRange(at, at);
  }, [value]);

  // Grows with its text.
  React.useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    element.style.height = "0px";
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);

  const pieces = React.useMemo(() => {
    const out: {text: string; code: boolean}[] = [];
    let at = 0;
    for (const code of codesOf(value)) {
      if (code.start > at) out.push({text: value.slice(at, code.start), code: false});
      out.push({text: code.text, code: true});
      at = code.end;
    }
    out.push({text: value.slice(at), code: false});
    return out;
  }, [value]);

  const shared = "col-start-1 row-start-1 m-0 w-full whitespace-pre-wrap break-words px-2 py-1.5 text-prose leading-relaxed";
  return (
    // The language on the box, so the text and the chips behind it take the same CJK face.
    <div lang={lang} className={cn("field relative grid rounded-md", invalid && "border-danger!", className)}>
      {/* The chips behind the text: the same box, font and wrapping as the field. */}
      <div aria-hidden className={cn(shared, "pointer-events-none text-transparent")}>
        {pieces.map((piece, index) => piece.code
          ? <span key={index} className="rounded-[4px] bg-white/[0.1] shadow-[0_0_0_1px_rgb(255_255_255/0.18)]">{piece.text}</span>
          : <span key={index}>{piece.text}</span>)}
        {"​"}
      </div>
      <textarea
        ref={area}
        {...aria}
        rows={1}
        value={value}
        spellCheck={false}
        placeholder={placeholder}
        onFocus={onFocus}
        onBlur={onBlur}
        className={cn(shared, "resize-none overflow-hidden bg-transparent text-foreground outline-none placeholder:text-faint-foreground")}
        onChange={(event) => {
          const next = event.target.value.replace(/\r?\n/gu, " ");
          // Pasted or typed text that breaks a code, or brings one the source does not have: refused.
          if (!keepsCodesWhole(next, allowed)) return;
          commit(next, event.target.selectionStart);
        }}
        onBeforeInput={(event) => {
          const element = event.currentTarget;
          if (element.selectionStart === element.selectionEnd && insideCode(value, element.selectionStart)) event.preventDefault();
        }}
        onKeyDown={(event) => {
          const element = event.currentTarget;
          if ((event.key === "Backspace" || event.key === "Delete") && !event.nativeEvent.isComposing) {
            const range = wholeCodeRange(value, element.selectionStart, element.selectionEnd, event.key);
            if (range) {
              event.preventDefault();
              commit(value.slice(0, range.start) + value.slice(range.end), range.start);
              return;
            }
          }
          if (event.altKey && !event.ctrlKey && !event.metaKey && /^Digit[1-9]$/u.test(event.code)) {
            const code = codes[Number(event.code.slice(5)) - 1];
            event.preventDefault();
            if (code) insert(code);
            return;
          }
          onKeyDown?.(event);
        }}
      />
    </div>
  );
});
