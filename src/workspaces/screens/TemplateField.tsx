import {forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState} from "react";
import {Check, X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {variables, type VariablesKey} from "@/lib/i18n/messages/variables";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {cn, isImeKey} from "@/lib/utils";
import {choiceSample, joinTemplateTokens, placeholderFor, templateTokens, type NumberFormatChoice, type TemplateToken} from "@/lib/variables/format";

// The words of a text with variables in it. The words are typed; each
// variable is a chip with its name (and its number format, when it has
// one), never the placeholder's syntax: a click on a chip changes its
// format or takes it out, Backspace deletes it like a character, and
// 插入變數 puts one where the caret was. What is written is the engine's
// template (lib/variables/format.ts); the field writes only when the
// words or chips really changed, so an untouched template is never
// rewritten.

export interface TemplateFieldHandle {
  /** Puts a placeholder where the caret last was (at the end when it was not in the field) and writes. */
  insert(written: string): void;
}

interface ChipInfo {
  written: string;
  variable?: string;
  choice?: NumberFormatChoice | null;
}

function chipLabel(token: TemplateToken, labelOf: (variable: string) => string): {name: string; badge: string} {
  if (!token.variable) return {name: token.written ?? "", badge: ""};
  return {name: labelOf(token.variable), badge: token.choice ? choiceSample[token.choice] : ""};
}

function chipElement(token: TemplateToken, labelOf: (variable: string) => string): HTMLElement {
  const chip = document.createElement("span");
  chip.contentEditable = "false";
  chip.dataset.written = token.written ?? "";
  if (token.variable) chip.dataset.variable = token.variable;
  if (token.choice) chip.dataset.choice = token.choice;
  chip.className = "mx-px inline-flex h-5 cursor-pointer items-center gap-1 rounded bg-blue/15 px-1.5 align-middle text-sm text-blue ring-1 ring-blue/30 hover:bg-blue/25";
  const {name, badge} = chipLabel(token, labelOf);
  chip.append(document.createTextNode(name));
  if (badge) {
    const small = document.createElement("span");
    small.className = "rounded-sm bg-blue/20 px-1 font-mono text-xs leading-4";
    small.textContent = badge;
    chip.append(small);
  }
  return chip;
}

/** A caret as "after this many chips, this many characters on": it survives the field being drawn again. */
interface CaretPlace {
  chips: number;
  chars: number;
}

const isChip = (node: Node): node is HTMLElement => node instanceof HTMLElement && node.dataset.written !== undefined;
const textLength = (node: Node) => (node.textContent ?? "").replace(/\u200b/gu, "").length;

function placeOf(root: HTMLElement, container: Node, offset: number): CaretPlace | null {
  const children = [...root.childNodes];
  let index = offset;
  let inner = 0;
  if (container !== root) {
    let node: Node | null = container;
    while (node && node.parentNode !== root) node = node.parentNode;
    if (!node) return null;
    index = children.indexOf(node as ChildNode);
    inner = container.nodeType === Node.TEXT_NODE ? offset : 0;
  }
  let chips = 0;
  let chars = 0;
  for (let at = 0; at < index; at += 1) {
    if (isChip(children[at]!)) {
      chips += 1;
      chars = 0;
    } else chars += textLength(children[at]!);
  }
  return {chips, chars: chars + inner};
}

function rangeAt(root: HTMLElement, place: CaretPlace): Range {
  const range = document.createRange();
  const children = [...root.childNodes];
  let at = 0;
  for (let chips = 0; chips < place.chips && at < children.length; at += 1) if (isChip(children[at]!)) chips += 1;
  let left = place.chars;
  for (; at < children.length && !isChip(children[at]!); at += 1) {
    const node = children[at]!;
    const length = textLength(node);
    if (node.nodeType === Node.TEXT_NODE && left <= length) {
      range.setStart(node, left);
      range.collapse(true);
      return range;
    }
    left -= length;
  }
  range.setStart(root, at);
  range.collapse(true);
  return range;
}

/** The field's words and chips, as tokens. */
function readTokens(root: HTMLElement): TemplateToken[] {
  const tokens: TemplateToken[] = [];
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\u200b/gu, "");
      if (text) tokens.push({text});
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.dataset.written !== undefined) {
      tokens.push({written: node.dataset.written});
      return;
    }
    if (node.tagName === "BR") return;
    node.childNodes.forEach(visit);
  };
  root.childNodes.forEach(visit);
  return tokens;
}

export const TemplateField = forwardRef<TemplateFieldHandle, {
  value: string;
  onCommit(next: string): void;
  /** A variable's shown name. */
  labelOf?(variable: string): string;
  /** Whether a number variable has a range (its share of it can be shown). */
  ranged(variable: string): boolean;
  /** Whether a variable is a number (it has formats). */
  numeric(variable: string): boolean;
  formats: readonly NumberFormatChoice[];
  placeholder?: string;
}>(function TemplateField({value, onCommit, labelOf = (name) => name, ranged, numeric, formats, placeholder}, ref) {
  const t = useT(variables);
  const root = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const caret = useRef<CaretPlace | null>(null);
  const [focused, setFocused] = useState(false);
  const [empty, setEmpty] = useState(value === "");
  const [menu, setMenu] = useState<{chip: number; info: ChipInfo; box: {left: number; top: number; width: number; height: number}} | null>(null);
  const normalised = joinTemplateTokens(templateTokens(value));

  const build = () => {
    const element = root.current;
    if (!element) return;
    element.replaceChildren(...templateTokens(value).map((token) => token.written !== undefined ? chipElement(token, labelOf) : document.createTextNode(token.text ?? "")));
    setEmpty(value === "");
  };
  // The field shows the template whenever it is not being typed in (an undo shows at once).
  useLayoutEffect(() => {
    if (!focused) build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);

  const written = () => (root.current ? joinTemplateTokens(readTokens(root.current)) : normalised);
  const commit = () => {
    const next = written();
    if (next !== normalised) onCommit(next);
  };

  useImperativeHandle(ref, () => ({
    insert(placeholderText) {
      const element = root.current;
      if (!element) return;
      const [token] = templateTokens(placeholderText);
      if (!token || token.written === undefined) return;
      const chip = chipElement(token, labelOf);
      if (caret.current) rangeAt(element, caret.current).insertNode(chip);
      else element.append(chip);
      caret.current = placeOf(element, element, [...element.childNodes].indexOf(chip) + 1);
      onCommit(written());
      setEmpty(false);
    },
  }));

  // Where the caret is, for 插入變數 (which takes the focus away first): read when the caret moves and when the
  // field is left, while the selection is still in it.
  const keepCaret = () => {
    const selection = document.getSelection();
    const element = root.current;
    if (!selection || selection.rangeCount === 0 || !element) return;
    const range = selection.getRangeAt(0);
    if (element.contains(range.startContainer)) caret.current = placeOf(element, range.startContainer, range.startOffset);
  };

  // A chip by its place among the field's chips (the field is drawn again when it loses the focus to the menu).
  const replaceChip = (at: number, next: string | null) => {
    const chip = root.current?.querySelectorAll<HTMLElement>("[data-written]")[at];
    if (!chip) return;
    if (next === null) chip.remove();
    else {
      const [token] = templateTokens(next);
      if (token) chip.replaceWith(chipElement(token, labelOf));
    }
    const out = written();
    if (out !== normalised) onCommit(out);
    setEmpty(out === "");
  };

  return (
    <div ref={wrapper} className="relative">
      <div
        ref={root}
        role="textbox"
        aria-multiline="false"
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        data-testid="template-field"
        className={cn("field min-h-7 w-full min-w-0 rounded-md px-2 py-1 text-sm leading-5 text-foreground outline-none break-words whitespace-pre-wrap")}
        onFocus={() => setFocused(true)}
        onKeyUp={keepCaret}
        onMouseUp={keepCaret}
        onBlur={() => {
          keepCaret();
          commit();
          setFocused(false);
        }}
        onInput={() => setEmpty(root.current ? readTokens(root.current).length === 0 : false)}
        onKeyDown={(event) => {
          if (isImeKey(event)) return;
          if (event.key === "Enter") {
            event.preventDefault();
            root.current?.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            build();
            setFocused(false);
            root.current?.blur();
          }
        }}
        onPaste={(event) => {
          // Words only: a pasted placeholder stays words (braces kept as typed).
          event.preventDefault();
          const text = event.clipboardData.getData("text/plain").replace(/[\r\n]+/gu, " ");
          document.execCommand("insertText", false, text);
        }}
        onClick={(event) => {
          const chip = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-written]") : null;
          if (!chip || !wrapper.current) return;
          const outer = wrapper.current.getBoundingClientRect();
          const rect = chip.getBoundingClientRect();
          setMenu({
            chip: [...root.current!.querySelectorAll("[data-written]")].indexOf(chip),
            info: {written: chip.dataset.written ?? "", variable: chip.dataset.variable, choice: (chip.dataset.choice as NumberFormatChoice | undefined) ?? (chip.dataset.variable ? "plain" : null)},
            box: {left: rect.left - outer.left, top: rect.top - outer.top, width: rect.width, height: rect.height},
          });
        }}
      />
      {empty && !focused && placeholder && <span className="pointer-events-none absolute top-1 left-2 text-sm text-faint-foreground">{placeholder}</span>}
      <DropdownMenu open={menu !== null} onOpenChange={(open) => !open && setMenu(null)}>
        <DropdownMenuTrigger asChild>
          <span aria-hidden className="pointer-events-none absolute" style={menu ? {left: menu.box.left, top: menu.box.top, width: menu.box.width, height: menu.box.height} : {left: 0, top: 0}} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-44">
          {menu?.info.variable && numeric(menu.info.variable) && formats.filter((choice) => choice !== "percent" || ranged(menu.info.variable!)).map((choice) => (
            <DropdownMenuItem key={choice} onSelect={() => replaceChip(menu.chip, placeholderFor(menu.info.variable!, choice, ranged(menu.info.variable!)))}>
              <Check className={cn("size-3.5", menu.info.choice === choice ? "opacity-100" : "opacity-0")} strokeWidth={2} />
              {t(`format.${choice}` as VariablesKey)}
            </DropdownMenuItem>
          ))}
          {menu?.info.variable && numeric(menu.info.variable) && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={() => menu && replaceChip(menu.chip, null)}>
            <X className="size-3.5" strokeWidth={2} />{t("screen.removeVariable")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
});
