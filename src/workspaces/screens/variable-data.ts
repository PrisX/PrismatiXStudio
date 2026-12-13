import {useMemo} from "react";
import {useProject} from "@/lib/project/store";
import type {JsonValue} from "@/lib/screens/model";
import type {PieceVariables} from "@/lib/screens/variable-pieces";
import {pickText, valueText, type CatalogueItem, type VariableMeta} from "@/lib/variables/meta";
import {fillTemplate, templatePath, variablePath} from "@/lib/variables/paths";
import {decodeValue} from "@/lib/story/args";
import {useStoryData} from "@/lib/variables/store";
import {useProjectScan, type ScannedVariable} from "@/workspaces/story/scan";

// The Story's variables for the screen editor: what the pieces wire to, and
// sample data so a meter, a text with a variable and an inventory show their
// starting values on the canvas, as the Player shows them at the start.

export function useScannedVariables(): ScannedVariable[] {
  return useProjectScan(true).variables;
}

/** The project's variables by kind, for wiring a new piece; a character's sprite for a status page's portrait. */
export function usePieceVariables(): PieceVariables {
  const variables = useScannedVariables();
  const files = useProject((state) => state.files);
  const root = useProject((state) => state.root) ?? "";
  return useMemo(() => {
    // A character's picture: the first image under Assets/Characters.
    const sprite = files.find((file) => file.kind === "file" && /\/Assets\/Characters\/.+\.(?:png|webp|jpe?g)$/iu.test(file.path))?.path;
    return {
      numbers: variables.filter((item) => item.type === "integer" || item.type === "number").map((item) => item.name),
      texts: variables.filter((item) => item.type === "string").map((item) => item.name),
      lists: variables.filter((item) => item.type === "list").map((item) => item.name),
      ...(sprite ? {portrait: sprite.startsWith(`${root}/`) ? sprite.slice(root.length + 1) : sprite} : {}),
    };
  }, [variables, files, root]);
}

function initialValue(variable: ScannedVariable): unknown {
  if (variable.type === "list" || variable.type === "table") {
    try {
      return JSON.parse(variable.value) as unknown;
    } catch {
      return variable.type === "list" ? [] : {};
    }
  }
  if (variable.type === "integer" || variable.type === "number") return Number(variable.value) || 0;
  if (variable.type === "boolean") return variable.value === "true";
  return decodeValue(variable.value);
}

/** Every variable path a screen may bind, with the value it starts at (a template's text too). */
export function variableSamples(variables: readonly ScannedVariable[], meta: Readonly<Record<string, VariableMeta>>, items: readonly CatalogueItem[], templates: readonly string[], locale: string): Record<string, JsonValue> {
  const values: Record<string, JsonValue> = {};
  const texts = new Map<string, string>();
  const name = (id: string) => pickText(items.find((item) => item.id === id)?.name, locale, id);
  for (const variable of variables) {
    const value = initialValue(variable);
    if (Array.isArray(value)) {
      const entries = value.map((entry, index) => {
        const id = String(entry);
        const item = items.find((candidate) => candidate.id === id);
        return {key: index + 1, id, text: name(id), name: name(id), description: pickText(item?.description, locale, ""), picture: item?.picture ?? "", hasPicture: !!item?.picture};
      });
      values[variablePath(variable.name, "items")] = entries;
      values[variablePath(variable.name, "count")] = entries.length;
      values[variablePath(variable.name, "empty")] = entries.length === 0;
      texts.set(variable.name, entries.map((entry) => entry.name).join("、"));
      values[variablePath(variable.name, "text")] = texts.get(variable.name)!;
      continue;
    }
    if (value !== null && typeof value === "object") continue;
    values[variablePath(variable.name, "value")] = value as JsonValue;
    texts.set(variable.name, valueText(value));
    values[variablePath(variable.name, "text")] = valueText(value);
    if (typeof value === "number") {
      const low = meta[variable.name]?.min ?? 0;
      const high = meta[variable.name]?.max ?? 100;
      values[variablePath(variable.name, "percent")] = high === low ? 0 : Math.max(0, Math.min(100, ((value - low) / (high - low)) * 100));
    }
  }
  for (const template of templates) values[templatePath(template)] = fillTemplate(template, (variable) => texts.get(variable) ?? `{${variable}}`);
  return values;
}

/** Sample data for the open screen's variables (its templates included). */
export function useVariableSamples(templates: readonly string[]): Record<string, JsonValue> {
  const variables = useScannedVariables();
  const {meta, items} = useStoryData();
  const locale = useProject((state) => state.manifest?.defaultLocale ?? state.locales[0] ?? "zh-TW");
  const key = templates.join("\u0000");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => variableSamples(variables, meta, items, templates, locale), [variables, meta, items, key, locale]);
}
