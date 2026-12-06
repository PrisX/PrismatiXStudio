// The Story line each preview produces, written the short way an author
// would type it: positional values first, options that equal the engine
// default left out.

export function formatMs(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded >= 1000 && rounded % 100 === 0) return `${Number((rounded / 1000).toFixed(2))}s`;
  return `${rounded}ms`;
}

function option(name: string, value: string | number | boolean | undefined): string {
  if (value === undefined || value === "") return "";
  return ` ${name}=${value}`;
}

export function motionLine(path: string, options: {await?: boolean; speed?: number} = {}): string {
  return `[motion ${path}${options.await ? " await=true" : ""}${options.speed !== undefined && options.speed !== 1 ? ` speed=${options.speed}` : ""}]`;
}

export function timelineLine(path: string, options: {await?: boolean; speed?: number} = {}): string {
  return `[timeline ${path}${options.await ? " await=true" : ""}${options.speed !== undefined && options.speed !== 1 ? ` speed=${options.speed}` : ""}]`;
}

export type ActTarget = {kind: "character"; alias: string} | {kind: "bg"} | {kind: "image"; name: string} | {kind: "window"};

export function actLine(target: ActTarget, preset: string, options: {size?: number; timeMs?: number; loop?: number; ease?: string}): string {
  const who = target.kind === "character" ? target.alias : target.kind === "bg" ? "bg" : target.kind === "window" ? "window" : `image=${target.name}`;
  const parts = `[act ${who} ${preset}`;
  if (preset === "stop") return `${parts}]`;
  return `${parts}${option("size", options.size || undefined)}${option("duration", options.timeMs ? formatMs(options.timeMs) : undefined)}${
    option("loop", options.loop !== undefined && options.loop !== 1 ? options.loop : undefined)}${option("ease", options.ease || undefined)}]`;
}

/** `[move who where ...]`: the position is only ever the word after the character. */
export function moveLine(alias: string, options: {position?: string; x?: number; y?: number; scale?: number; rotate?: number; durationMs?: number; ease?: string; wait?: boolean}): string {
  const tweened = options.position !== undefined || options.x !== undefined || options.y !== undefined || options.scale !== undefined || options.rotate !== undefined;
  return `[move ${alias}${options.position ? ` ${options.position}` : ""}${option("x", options.x)}${option("y", options.y)}${option("scale", options.scale)}${
    option("rotate", options.rotate)}${tweened && options.durationMs !== undefined && options.durationMs !== 600 ? option("duration", formatMs(options.durationMs)) : ""}${
    tweened && options.ease && options.ease !== "outCubic" ? option("ease", options.ease) : ""}${options.wait ? " wait=true" : ""}]`;
}

export function showLine(alias: string, expression: string | undefined, position: string, transition: boolean): string {
  return `[show ${alias}${expression ? ` ${expression}` : ""} ${position}${transition ? "" : " transition=none"}]`;
}

/** A project effect uniform as Story writes it: `0.5`, `0.5,0.5` or `#RRGGBBAA`. */
export function effectParameter(type: "number" | "vec2" | "color", value: number | number[]): string {
  const values = Array.isArray(value) ? value : [value];
  const round = (number: number) => Number(number.toFixed(4));
  if (type === "color") {
    const hex = values.slice(0, 4).map((channel) => Math.round(Math.min(1, Math.max(0, channel)) * 255).toString(16).padStart(2, "0").toUpperCase()).join("");
    return `#${hex.endsWith("FF") && hex.length === 8 ? hex.slice(0, 6) : hex}`;
  }
  return values.map(round).join(",");
}

function effectParameters(parameters: Record<string, string> | undefined): string {
  return Object.entries(parameters ?? {}).map(([name, value]) => ` ${name}=${value}`).join("");
}

/** A rule's soft edge (the Motion lab's 0–255 `vague`) as the engine's softness (0–1; 0.25 by default, the old 64). */
function softnessOption(vague: number | undefined): string {
  if (vague === undefined || vague === 64) return "";
  return option("softness", Math.round(Math.max(0, Math.min(1, vague / 255)) * 100) / 100);
}

export function transitionLine(options: {durationMs: number; rule?: string; vague?: number; wait?: boolean; effect?: string; parameters?: Record<string, string>}): string {
  if (options.effect) return `[transition ${formatMs(options.durationMs)} effect=${options.effect}${effectParameters(options.parameters)}${options.wait === false ? " wait=false" : ""}]`;
  // A rule image goes with the wipe style (engine b873de50).
  return `[transition ${options.rule ? "wipe " : ""}${formatMs(options.durationMs)}${option("rule", options.rule)}${options.rule ? softnessOption(options.vague) : ""}${options.wait === false ? " wait=false" : ""}]`;
}

/** [effect id duration uniforms…] for a project Stage effect; 500ms is the engine default. */
export function effectLine(id: string, options: {durationMs?: number; parameters?: Record<string, string>} = {}): string {
  return `[effect ${id}${options.durationMs !== undefined && options.durationMs !== 500 ? ` ${formatMs(options.durationMs)}` : ""}${effectParameters(options.parameters)}]`;
}

export function bgLine(asset: string, options: {durationMs?: number; rule?: string; vague?: number}): string {
  return `[bg ${asset}${options.rule ? option("transition", "wipe") : ""}${options.durationMs !== undefined ? option("duration", formatMs(options.durationMs)) : ""}${option("rule", options.rule)}${
    options.rule ? softnessOption(options.vague) : ""}]`;
}

export function shakeLine(options: {durationMs: number; amplitude?: number; dir?: string; count?: number; target?: string}): string {
  return `[shake ${formatMs(options.durationMs)}${options.amplitude !== undefined ? ` ${options.amplitude}` : ""}${option("dir", options.dir)}${
    options.dir && options.count !== undefined && options.count !== 10 ? option("count", options.count) : ""}${options.target === "window" ? " target=window" : ""}]`;
}

export function flashLine(options: {color: string; alpha: number; durationMs: number; loop: number}): string {
  const color = options.color.replace(/^#/u, "").toUpperCase().slice(0, 6);
  return `[flash${color !== "FFFFFF" ? ` color=${color}` : ""}${options.alpha !== 1 ? ` alpha=${options.alpha}` : ""}${
    options.durationMs !== 200 ? ` duration=${formatMs(options.durationMs)}` : ""}${options.loop !== 1 ? ` loop=${options.loop}` : ""}]`;
}

export function toneLine(mode: string): string {
  return `[tone ${mode}]`;
}

export function cameraLine(options: {x?: number; y?: number; zoom?: number; durationMs?: number; ease?: string; wait?: boolean}): string {
  return `[camera${option("x", options.x)}${option("y", options.y)}${option("zoom", options.zoom)}${
    options.durationMs !== undefined && options.durationMs !== 600 ? option("duration", formatMs(options.durationMs)) : ""}${
    options.ease && options.ease !== "outCubic" ? option("ease", options.ease) : ""}${options.wait === false ? " wait=false" : ""}]`;
}
