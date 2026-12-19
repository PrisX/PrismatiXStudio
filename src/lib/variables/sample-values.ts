// The author's sample values for Story variables (beside 範例資料 in the
// Screens editor): each kept only as a value of the variable's own kind, the
// way the engine's screen preview takes them (uiSampleData `variables`).
//
// No React or app imports: node tests run it.

import type {JsonValue} from "../screens/model.ts";

export interface SampledVariable {
  name: string;
  type: "boolean" | "integer" | "number" | "string" | "list" | "table";
}

/**
 * A sample of the author's for a variable, as a value of the variable's own
 * kind (the engine refuses one of another kind); undefined when it is not one.
 */
export function sampleOfKind(variable: Pick<SampledVariable, "type">, value: unknown): JsonValue | undefined {
  switch (variable.type) {
    case "integer":
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? (variable.type === "integer" ? Math.round(value) : value) : undefined;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "string":
      return typeof value === "string" ? value : undefined;
    case "list":
      return Array.isArray(value) && value.every((entry) => typeof entry === "string" || typeof entry === "number") ? value as JsonValue : undefined;
    default:
      return undefined;
  }
}

/** The author's samples that are still a declared variable's, of its kind: what the engine view is sent as `variables`. */
export function variableSampleValues(variables: readonly SampledVariable[], samples: Readonly<Record<string, JsonValue>> | undefined): Record<string, JsonValue> {
  const result: Record<string, JsonValue> = {};
  for (const variable of variables) {
    if (!samples || !(variable.name in samples)) continue;
    const value = sampleOfKind(variable, samples[variable.name]);
    if (value !== undefined) result[variable.name] = value;
  }
  return result;
}
