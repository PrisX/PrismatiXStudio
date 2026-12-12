import {createContext, useContext, type ReactNode} from "react";
import {
  AudioLines, Blend, Clapperboard, Film, Hash, Image, Images, List, Mic, Move, Music, ToggleLeft, Type, UserRound, Waves, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {story, type StoryKey} from "@/lib/i18n/messages/story";
import {fieldLabel, type MacroField, type MacroShape} from "@/lib/story/macro-rows";
import type {StoryMacroParameterType} from "@/lib/story/sdk/story-macro-types.js";

// A custom command's fields where its definition's rows show them: as chips
// with their kind's icon and their label, in the header and wherever a body
// line uses one (`%誰`). Rows inside a definition get its fields from the
// context the block list puts around them; no other row has one.

export interface MacroFieldsInfo {
  /** The command's name. */
  command: string;
  fields: readonly MacroField[];
  /** The whole definition as its forms read it (name, description, labels, fields). */
  shape: MacroShape;
  /** It ends with its `[endmacro]` line. */
  closed: boolean;
}

export const MacroFieldsContext = createContext<MacroFieldsInfo | null>(null);

/** The fields of the definition the row is in, or null outside one. */
export function useMacroFields(): MacroFieldsInfo | null {
  return useContext(MacroFieldsContext);
}

/** The icon of a field's kind. */
export function fieldTypeIcon(type: StoryMacroParameterType | undefined): LucideIcon {
  switch (type?.kind) {
    case "number": return Hash;
    case "flag": return ToggleLeft;
    case "character": return UserRound;
    case "position": return Move;
    case "transition": return Blend;
    case "choice": return List;
    case "asset":
      switch (type.category) {
        case "bg": return Image;
        case "sprite": return Images;
        case "bgm": return Music;
        case "se": return AudioLines;
        case "voice": return Mic;
        case "ambience": return Waves;
        case "rule": return Clapperboard;
        case "video": return Film;
      }
      return Image;
    default: return Type;
  }
}

/** The word for a field's kind in the interface language. */
export function fieldTypeName(t: (key: StoryKey) => string, type: StoryMacroParameterType | undefined): string {
  if (!type || type.kind === "text") return t("macro.type.text");
  if (type.kind === "choice") return t("macro.type.choice");
  if (type.kind === "asset") return t(`macro.type.${type.category}` as StoryKey);
  return t(`macro.type.${type.kind}` as StoryKey);
}

/** A field as a chip: its kind's icon and its label (its name and kind on hover). */
export function FieldChip({field, className, suffix}: {field: MacroField; className?: string; suffix?: ReactNode}) {
  const t = useT(story);
  const locale = useLocale((state) => state.locale);
  const Icon = fieldTypeIcon(field.type);
  const label = fieldLabel(field, locale);
  return (
    <span
      data-field={field.name}
      title={t("macro.fieldTip", {name: field.name, type: fieldTypeName(t, field.type)})}
      className={cn("inline-flex h-5 max-w-[12rem] min-w-0 shrink-0 items-center gap-1 rounded-[5px] border border-dashed border-cat-system/45 bg-cat-system/[0.08] px-1.5 text-sm text-cat-system", className)}
    >
      <Icon className="size-3 shrink-0" strokeWidth={1.75} />
      <span className="truncate">{label}</span>
      {suffix}
    </span>
  );
}

/** A `%name` reference inside a definition as its field's chip (the reference as written when no field has that name). */
export function FieldReference({name, className}: {name: string; className?: string}) {
  const info = useMacroFields();
  const field = info?.fields.find((item) => item.name === name);
  if (!field) return <span className={cn("font-mono text-xs text-warning", className)}>%{name}</span>;
  return <FieldChip field={field} className={className} />;
}
