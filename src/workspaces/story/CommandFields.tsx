import type {ReactNode} from "react";
import {ChevronDown, MessageSquareText, Trash2} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story, type StoryKey} from "@/lib/i18n/messages/story";
import {Picker, TextInput} from "@/components/studio/fields";
import {Checkbox} from "@/components/ui/checkbox";
import {IconButton} from "@/components/studio/primitives";
import {locales} from "@/lib/i18n/locale";
import {fieldTypeOf, macroLabelLanguages, type MacroLabels} from "@/lib/story/macro-rows";
import {storyMacroParameterTypes} from "@/lib/story/sdk/story-macro-types.js";
import {fieldTypeIcon} from "./macro-fields";

// How a custom command's fields are shaped, the same in the 存成自訂指令
// dialog and in the inspector of a definition: each field's name, its kind,
// whether every use fills it in (else its default), and behind a button what
// it is and what it is called in each language.

/** The name of a kind's picker entry. */
export function kindLabel(t: (key: StoryKey) => string, written: string): string {
  if ((storyMacroParameterTypes as readonly string[]).includes(written)) return t(`macro.type.${written}` as StoryKey);
  return written.includes("|") ? `${t("macro.type.choice")} (${written.split("|").join(" / ")})` : written;
}

/** The kinds a field may take; a choice list keeps its own entry. */
function kindOptions(t: (key: StoryKey) => string, written: string) {
  const options = (storyMacroParameterTypes as readonly string[]).map((value) => ({value, label: kindLabel(t, value)}));
  if (written.includes("|")) options.push({value: written, label: kindLabel(t, written)});
  return options;
}

/** One field: name, kind, every use or a default, and its words behind a button. */
export function FieldRow({name, onName, type, onType, required, onRequired, value, below, problem, details, open, onToggle, onRemove, removeLabel, removeDisabled}: {
  name: string;
  onName(name: string): void;
  /** As written on the `[macro]` line (`character`, `a|b`). */
  type: string;
  onType(type: string): void;
  required: boolean;
  onRequired(required: boolean): void;
  /** The value, shown on the field's line (the dialog: what the selected lines use). */
  value?: ReactNode;
  /** Under the field's line (the inspector: its default). */
  below?: ReactNode;
  problem?: string | null;
  /** What opens with the words button. */
  details: ReactNode;
  open: boolean;
  onToggle(): void;
  onRemove?(): void;
  removeLabel?: string;
  removeDisabled?: boolean;
}) {
  const t = useT(story);
  const Icon = fieldTypeIcon(fieldTypeOf(type));
  return (
    <div className="group/field rounded-md px-1 py-0.5 hover:bg-white/[0.03]">
      <div className="flex items-center gap-2">
        <Icon className="size-3.5 shrink-0 text-cat-system" strokeWidth={1.75} aria-hidden />
        <span className="w-28 shrink-0"><TextInput value={name} onCommit={onName} placeholder={t("macro.field")} aria-label={t("macro.field")} /></span>
        <span className="w-24 shrink-0">
          <Picker value={type} options={kindOptions(t, type)} onCommit={(next) => next && onType(next)} />
        </span>
        {value !== undefined ? <span className="min-w-0 flex-1 truncate text-sm text-foreground">{value}</span> : <span className="flex-1" />}
        <label className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground" title={t("macro.eachHint")}>
          <Checkbox checked={required} onCheckedChange={(checked) => onRequired(checked === true)} />
          {t("macro.each")}
        </label>
        <IconButton icon={MessageSquareText} label={t("macro.describeField")} aria-expanded={open} className={cn(open && "text-blue")} onClick={onToggle} />
        {onRemove && (
          <IconButton
            icon={Trash2}
            label={removeLabel ?? t("macro.removeField")}
            disabled={removeDisabled}
            className="opacity-0 transition-opacity group-hover/field:opacity-100 focus-visible:opacity-100 disabled:opacity-0"
            onClick={onRemove}
          />
        )}
      </div>
      {below && <div className="pt-1 pl-5.5">{below}</div>}
      {problem && <p className="pt-0.5 pl-5.5 text-sm text-warning">{problem}</p>}
      {open && <div className="space-y-1.5 pt-1.5 pb-1 pl-5.5">{details}</div>}
    </div>
  );
}


/** A label in each language, each with its language's own name. */
export function LabelInputs({labels, onChange, placeholder}: {labels: MacroLabels; onChange(labels: MacroLabels): void; placeholder: string}) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
      {macroLabelLanguages.map((language) => (
        <label key={language} className="contents">
          <span className="text-sm text-muted-foreground" lang={language}>{locales.find((item) => item.locale === language)?.name ?? language}</span>
          <TextInput
            value={labels[language] ?? ""}
            placeholder={placeholder}
            lang={language}
            onCommit={(value) => {
              const next = {...labels};
              if (value.trim()) next[language] = value.trim();
              else delete next[language];
              onChange(next);
            }}
          />
        </label>
      ))}
    </div>
  );
}

/** A disclosure with a visible chevron: what it holds shows when opened. */
export function Disclosure({label, open, onToggle, children}: {label: ReactNode; open: boolean; onToggle(): void; children: ReactNode}) {
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-7 items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
        <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} strokeWidth={2} />
        {label}
      </button>
      {open && <div className="pt-1">{children}</div>}
    </div>
  );
}
