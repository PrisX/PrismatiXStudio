import * as React from "react";
import {Bookmark, type LucideIcon} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {commandLabel, paramLabel, story, valueLabel} from "@/lib/i18n/messages/story";
import {commandSpec} from "@/lib/story/catalog";
import {readParam} from "@/lib/story/edit";
import {pickWords, type Performance} from "@/lib/story/performances";
import {useProject} from "@/lib/project/store";
import {findCharacter} from "@/components/stage/StageView";
import {fieldReference} from "@/lib/story/macro-rows";
import {parseStep} from "./model";

// How a step reads in the editor: its command's Studio name and icon, and
// what it does in a few words (who, how far, which look), never its syntax.

export function stepIcon(command: string): LucideIcon {
  return commandSpec(command)?.icon ?? Bookmark;
}

/** Bar colours by the command's family, as the Story colours its rows. */
export function stepTone(command: string): {bar: string; text: string} {
  switch (commandSpec(command)?.category) {
    case "effect": return {bar: "border-cat-effect/60 bg-cat-effect/25", text: "text-cat-effect"};
    case "audio": return {bar: "border-cat-audio/60 bg-cat-audio/25", text: "text-cat-audio"};
    default: return {bar: "border-cat-stage/60 bg-cat-stage/25", text: "text-cat-stage"};
  }
}

export function useStepWords(performance: Pick<Performance, "parameters"> | null) {
  const ts = useT(story);
  const locale = useLocale((state) => state.locale);
  const characters = useProject((state) => state.characters);
  return React.useMemo(() => {
    /** Someone a step names: a field by its label, a character by its name, `bg` and the like by the Story's words. */
    const who = (value: string | undefined, command: string, param: string): string | undefined => {
      if (value === undefined || value === "") return undefined;
      const field = fieldReference(value);
      if (field) {
        const parameter = performance?.parameters.find((item) => item.name === field);
        return parameter ? pickWords(parameter.labels, locale) ?? field : `%${field}`;
      }
      const character = findCharacter(characters, value);
      return character?.displayName ?? valueLabel(ts, value, command, param);
    };
    const name = (command: string) => commandLabel(ts, command);
    const summary = (text: string): string => {
      const block = parseStep(text);
      if (!block) return "";
      const read = (param: string) => readParam(block, param);
      const value = (param: string) => {
        const written = read(param);
        return written === undefined ? undefined : fieldReference(written) ? who(written, block.name, param) : valueLabel(ts, written, block.name, param);
      };
      const parts: (string | undefined)[] = [];
      switch (block.name) {
        case "camera": {
          const move = read("move");
          if (move) parts.push(value("move"), who(read("target"), "camera", "target"));
          else for (const param of ["zoom", "x", "y", "rotate", "focus", "blur", "sway"]) {
            const written = read(param);
            if (written !== undefined) parts.push(`${paramLabel(ts, param, "camera")} ${param === "focus" ? who(written, "camera", "focus") ?? written : written}`);
          }
          break;
        }
        case "depth": parts.push(who(read("target"), "depth", "target"), value("value")); break;
        case "shake": parts.push(read("amplitude") ? `${read("amplitude")} px` : undefined, value("dir")); break;
        case "flash": parts.push(read("color") ? `#${read("color")!.replace(/^#/u, "").toUpperCase()}` : undefined); break;
        case "act": parts.push(who(read("character"), "act", "character"), value("preset")); break;
        case "move": parts.push(who(read("character"), "move", "character"), value("position")); break;
        case "tone": parts.push(read("mode") ? value("mode") : read("color") ? `#${read("color")!.replace(/^#/u, "").toUpperCase()}` : undefined); break;
        case "mask": parts.push(value("kind")); break;
        case "letterbox": parts.push(value("mode")); break;
        case "particles": parts.push(value("kind")); break;
        case "se": parts.push(read("asset")); break;
      }
      return parts.filter((part): part is string => Boolean(part)).join(" · ");
    };
    return {name, summary, who};
  }, [ts, locale, characters, performance]);
}
