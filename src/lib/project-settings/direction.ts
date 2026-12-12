// `player.direction` in prismatix.json's settings (engine 923dc056,
// DirectionSettings.h): true or left out for all of automatic direction,
// false for none of it, or an object turning parts off ({"camera": false});
// a part left out stays on. The Studio writes the shortest form. No React.

export type DirectionPart = "focus" | "camera" | "motion";
export type DirectionParts = Record<DirectionPart, boolean>;

/** Which parts are on for a `player.direction` value (anything else reads as on, as the Player's default). */
export function directionParts(value: unknown): DirectionParts {
  if (value === false) return {focus: false, camera: false, motion: false};
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return {focus: record.focus !== false, camera: record.camera !== false, motion: record.motion !== false};
  }
  return {focus: true, camera: true, motion: true};
}

/**
 * The value to write after turning `part` (or "all") on or off: left out
 * when everything is on, false when nothing is, else the parts that are off.
 */
export function directionSetting(parts: DirectionParts, part: DirectionPart | "all", on: boolean): false | Partial<Record<DirectionPart, false>> | undefined {
  const next: DirectionParts = part === "all" ? {focus: on, camera: on, motion: on} : {...parts, [part]: on};
  if (next.focus && next.camera && next.motion) return undefined;
  if (!next.focus && !next.camera && !next.motion) return false;
  const off: Partial<Record<DirectionPart, false>> = {};
  for (const key of ["focus", "camera", "motion"] as const) if (!next[key]) off[key] = false;
  return off;
}
