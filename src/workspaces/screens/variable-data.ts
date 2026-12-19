import {useMemo} from "react";
import {useProject} from "@/lib/project/store";
import type {JsonValue} from "@/lib/screens/model";
import type {PieceVariables} from "@/lib/screens/variable-pieces";
import {pickText, valueText, type CatalogueItem, type VariableMeta} from "@/lib/variables/meta";
import {formatNumber} from "@/lib/variables/format";
import {variablePath} from "@/lib/variables/paths";
import {decodeValue} from "@/lib/story/args";
import {useStoryData} from "@/lib/variables/store";
import {useScreenEditor} from "@/lib/screens/editor";
import {variableSampleValues} from "@/lib/variables/sample-values";
import {useProjectScan, type ScannedVariable} from "@/workspaces/story/scan";

// The Story's variables for the screen editor: what the pieces wire to, and
// sample data so a meter, a text with a variable and an inventory show their
// starting values on the canvas, as the Player shows them at the start
// (the engine's vars.<name>… data, engine 87a60996).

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
      ranged: variables.filter((item) => item.meta?.min !== undefined && item.meta?.max !== undefined).map((item) => item.name),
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

/**
 * Every vars.<name>… path a screen may bind, with the value it starts at, as
 * the engine fills them (Player: a list declared with a catalogue lists its
 * records, a ranged number its ends and share of the range).
 */
export function variableSamples(variables: readonly ScannedVariable[], meta: Readonly<Record<string, VariableMeta>>, catalogues: Readonly<Record<string, readonly CatalogueItem[]>>, locale: string,
  samples?: Readonly<Record<string, JsonValue>>): Record<string, JsonValue> {
  const values: Record<string, JsonValue> = {"ui.locale": locale};
  const chosen = variableSampleValues(variables, samples);
  for (const variable of variables) {
    const value = variable.name in chosen ? chosen[variable.name] : initialValue(variable);
    const own = {...meta[variable.name], ...variable.meta};
    if (Array.isArray(value)) {
      const records = own.catalog ? catalogues[own.catalog] ?? [] : [];
      const entries = value.map((entry, index) => {
        const id = String(entry);
        const item = records.find((candidate) => candidate.id === id);
        const name = pickText(item?.name, locale, id);
        return {key: index + 1, value: id, id, text: name, name, description: pickText(item?.description, locale, ""), picture: item?.picture ?? "", hasPicture: !!item?.picture, known: !!item,
          fields: sampleFields(item?.fields, locale)};
      });
      values[variablePath(variable.name, "items")] = entries;
      values[variablePath(variable.name, "count")] = entries.length;
      values[variablePath(variable.name, "empty")] = entries.length === 0;
      values[variablePath(variable.name, "text")] = entries.map((entry) => entry.name).join(", ");
      continue;
    }
    if (value !== null && typeof value === "object") continue;
    values[variablePath(variable.name, "value")] = value as JsonValue;
    values[variablePath(variable.name, "text")] = typeof value === "number" ? formatNumber(value, {}, locale) : valueText(value);
    if (typeof value === "string") values[variablePath(variable.name, "empty")] = value === "";
    if (typeof value === "number" && own.min !== undefined && own.max !== undefined) {
      values[variablePath(variable.name, "minimum")] = own.min;
      values[variablePath(variable.name, "maximum")] = own.max;
      values[variablePath(variable.name, "percent")] = own.max === own.min ? 0 : Math.max(0, Math.min(1, (value - own.min) / (own.max - own.min)));
    }
  }
  return values;
}

/** A catalogue record's own fields as the Player gives them (item.fields.<name>): text per language in the sample language. */
function sampleFields(fields: CatalogueItem["fields"], locale: string): Record<string, JsonValue> {
  const result: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    result[key] = value !== null && typeof value === "object" && !Array.isArray(value) ? pickText(value as never, locale, "") : value as JsonValue;
  }
  return result;
}

/** Sample data for the open screen's variables: their starting values, or the author's samples (in the sample language). */
export function useVariableSamples(locale?: string): Record<string, JsonValue> {
  const variables = useScannedVariables();
  const {meta, catalogues} = useStoryData();
  const samples = useScreenEditor((state) => state.sample.variables);
  const fallback = useProject((state) => state.manifest?.defaultLocale ?? state.locales[0] ?? "zh-TW");
  const language = locale ?? fallback;
  return useMemo(() => variableSamples(variables, meta, catalogues, language, samples), [variables, meta, catalogues, language, samples]);
}
