// Where a save will go on when it is loaded into today's Story, by the
// engine's rule (e3233a78, docs/story-reference.md "A save inside an option's
// lines"; SaveResume.cpp): its own line when that is still there; else, for
// a save inside an option's lines, the nearest following line of those lines
// that is still there; else the menu, when nothing before the saved line in
// the option's lines changed a variable; else after the choice. Any other
// save whose line is gone goes back to an earlier line the player read
// (not worked out here). No React: node tests run it.

type Json = null | boolean | number | string | Json[] | {[key: string]: Json};

export type LandingKind = "exact" | "nextLine" | "menu" | "afterChoice" | "earlier";

export interface Landing {
  kind: LandingKind;
  /** The identity whose line the Story should show (the saved line, the next line, or the option). */
  id?: string;
}

/** The save's option-body record (`vm.optionBody`), when it was made inside an option's lines. */
interface OptionBody {
  option: string;
  following: string[];
  effectsBefore: boolean;
  after: string;
}

/** The first object under `key`, at any depth (a save nests its state: `…vm.optionBody`). */
function objectAt(value: Json | undefined, key: string, depth = 0): {[key: string]: Json} | undefined {
  if (!value || typeof value !== "object" || depth > 6) return undefined;
  if (!Array.isArray(value)) {
    const found = value[key];
    if (found && typeof found === "object" && !Array.isArray(found)) return found;
  }
  for (const item of Array.isArray(value) ? value : Object.values(value)) {
    const found = objectAt(item, key, depth + 1);
    if (found) return found;
  }
  return undefined;
}

/** The saved line's identity (`anchor.sourceId`), if the save has one. */
export function savedLineId(save: Json): string | undefined {
  const anchor = objectAt(save, "anchor");
  return typeof anchor?.sourceId === "string" && anchor.sourceId !== "" ? anchor.sourceId : undefined;
}

export function optionBodyOf(save: Json): OptionBody | undefined {
  const body = objectAt(save, "optionBody");
  if (!body) return undefined;
  const following = Array.isArray(body.following)
    ? body.following.flatMap((line) => (Array.isArray(line) && typeof line[0] === "string" ? [line[0]] : []))
    : [];
  return {
    option: typeof body.option === "string" ? body.option : "",
    following,
    // The engine reads a missing flag as "something changed a variable" (the safe side).
    effectsBefore: body.effectsBefore !== false,
    after: typeof body.after === "string" ? body.after : "",
  };
}

/** Every identity the landing may need found in today's Story. */
export function landingIds(save: Json): string[] {
  const body = optionBodyOf(save);
  return [savedLineId(save), ...(body?.following ?? []), body?.option].filter((id): id is string => !!id);
}

/** Where the save goes on, given which identities today's Story still has. */
export function saveLanding(save: Json, present: (id: string) => boolean): Landing {
  const saved = savedLineId(save);
  if (saved && present(saved)) return {kind: "exact", id: saved};
  const body = optionBodyOf(save);
  if (body) {
    const next = body.following.find(present);
    if (next) return {kind: "nextLine", id: next};
    if (!body.effectsBefore && body.option && present(body.option)) return {kind: "menu", id: body.option};
    if (body.after) return {kind: "afterChoice", ...(body.option && present(body.option) ? {id: body.option} : {})};
  }
  return {kind: "earlier"};
}

/**
 * How many rollback steps a save carries (`inspect-save --json` prints the
 * whole save; its state.rollback lists them, and a save that keeps none has
 * no list: engine docs/shipping.md "Rolling back after a load"). Null when
 * the report has no state to tell.
 */
export function savedRollbackSteps(save: Json): number | null {
  const state = save && typeof save === "object" && !Array.isArray(save) ? save.state : undefined;
  if (!state || typeof state !== "object" || Array.isArray(state)) return null;
  return Array.isArray(state.rollback) ? state.rollback.length : 0;
}
