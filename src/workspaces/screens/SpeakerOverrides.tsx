import {Users} from "lucide-react";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import type {NameStyle} from "@/lib/project/types";

// The HUD's Speaker label is every name's look; a character's name style in
// Cast overrides some of it while that character speaks. Selecting the label
// says so, and lists who overrides what, so the two places never compete.

const fieldKeys: Record<string, string> = {
  color: "speaker.field.color", gradient: "speaker.field.gradient", outlineColor: "speaker.field.outline", outlineSize: "speaker.field.outline",
  shadow: "speaker.field.shadow", font: "speaker.field.font", bold: "speaker.field.bold", italic: "speaker.field.italic", plate: "speaker.field.plate",
};

export function SpeakerOverrides() {
  const t = useT(screens);
  const characters = useProject((state) => state.characters);
  const styled = characters.flatMap((character) => {
    const style = character.doc?.nameStyle ?? {};
    const fields = [...new Set(Object.keys(style).filter((key) => style[key as keyof NameStyle] !== undefined)
      .map((key) => fieldKeys[key]).filter((key): key is string => key !== undefined))];
    if (character.doc?.nameColor !== undefined && style.color === undefined) fields.unshift("speaker.field.color");
    return fields.length > 0 ? [{alias: character.alias, name: character.displayName, fields}] : [];
  });
  return (
    <div className="space-y-1.5 rounded-md border border-edge bg-surface px-2.5 py-2 text-2xs leading-relaxed">
      <p className="flex items-start gap-1.5 text-muted-foreground"><Users className="mt-0.5 size-3 shrink-0" strokeWidth={1.75} />{t("speaker.base")}</p>
      {styled.length === 0 ? <p className="text-faint-foreground">{t("speaker.none")}</p> : (
        <ul className="space-y-0.5">
          {styled.map((item) => (
            <li key={item.alias} className="flex items-baseline gap-1.5">
              <button type="button" className="text-blue hover:underline" onClick={() => useNav.getState().show({workspace: "cast", item: item.alias})}>{item.name}</button>
              <span className="text-faint-foreground">{item.fields.map((key) => t(key as "speaker.field.color")).join("、")}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
