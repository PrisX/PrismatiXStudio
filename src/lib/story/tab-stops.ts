import type {CommandSpec, ParamSpec} from "./catalog.ts";

// The order Tab walks a command's parameters in the block editor, the same
// for every command (built-in, extension or macro):
//
// - the positional parameters first, in the order the short form writes them,
//   then the other required ones, then the optional ones as the catalog lists
//   them. Each is a stop even while empty (its default shows as a hint).
// - advanced parameters (framing, from-values...) wait behind one last
//   "more" stop that lists them; one picked there, or one already written,
//   becomes an ordinary stop in its place.
// - Tab past the last stop leaves the command; Shift+Tab before the first too.
//
// No React or app imports so node can run it in tests.

export type ParamStop = {kind: "param"; name: string} | {kind: "more"};

/** Every parameter in Tab order (advanced ones included, where they would stand). */
export function paramOrder(spec: Pick<CommandSpec, "params">): ParamSpec[] {
  const rank = (param: ParamSpec) => (param.positional !== undefined ? 0 : param.required ? 1 : 2);
  return spec.params
    .map((param, index) => ({param, index}))
    .sort((a, b) => rank(a.param) - rank(b.param) ||
      (a.param.positional ?? 0) - (b.param.positional ?? 0) ||
      a.index - b.index)
    .map((entry) => entry.param);
}

/** Whether a parameter is a stop of its own: not advanced, written, or picked from "more" during this edit. */
function shown(param: ParamSpec, written: (name: string) => boolean, added: readonly string[]): boolean {
  return !param.advanced || written(param.name) || added.includes(param.name);
}

/** The stops of a command, in order. */
export function paramStops(spec: Pick<CommandSpec, "params">, written: (name: string) => boolean, added: readonly string[] = []): ParamStop[] {
  const order = paramOrder(spec);
  const stops: ParamStop[] = order.filter((param) => shown(param, written, added)).map((param) => ({kind: "param", name: param.name}));
  if (order.some((param) => !shown(param, written, added))) stops.push({kind: "more"});
  return stops;
}

/** What the "more" stop offers: the parameters not yet stops, in Tab order. */
export function moreParams(spec: Pick<CommandSpec, "params">, written: (name: string) => boolean, added: readonly string[] = []): ParamSpec[] {
  return paramOrder(spec).filter((param) => !shown(param, written, added));
}

export function sameStop(a: ParamStop, b: ParamStop): boolean {
  return a.kind === b.kind && (a.kind === "more" || a.name === (b as {name: string}).name);
}

/** The stop after (1) or before (-1) `current`; null leaves the command. */
export function neighbourStop(stops: readonly ParamStop[], current: ParamStop, direction: 1 | -1): ParamStop | null {
  const at = stops.findIndex((stop) => sameStop(stop, current));
  if (at < 0) return stops[direction > 0 ? 0 : stops.length - 1] ?? null;
  return stops[at + direction] ?? null;
}

/** Where editing a command starts: its first stop, past any `skip` names a template already filled (`[auto on]`'s mode). */
export function firstStop(stops: readonly ParamStop[], skip: readonly string[] = []): ParamStop | null {
  return stops.find((stop) => stop.kind === "more" || !skip.includes(stop.name)) ?? null;
}

/** The stops kept when only some parameters are asked for (換表情: the character, then the expression); `only` absent keeps all. */
export function onlyStops(stops: readonly ParamStop[], only?: readonly string[]): ParamStop[] {
  if (!only) return stops.slice();
  return stops.filter((stop) => stop.kind === "param" && only.includes(stop.name));
}

/**
 * The parameters a command inserted from the menu still lacks: the required
 * ones not written, and of `only` (the ones its entry asks for) those not
 * written. Empty when the command can stand as it is.
 */
export function missingParams(spec: Pick<CommandSpec, "params">, written: (name: string) => boolean, only?: readonly string[]): string[] {
  const wanted = spec.params.filter((param) => param.required || only?.includes(param.name)).map((param) => param.name);
  return wanted.filter((name) => !written(name));
}
