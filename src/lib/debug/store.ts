import {create} from "zustand";
import {
  parseStoryDebugMessage, storyDebugExpression,
  type StoryDebugBreakpoint, type StoryDebugBreakpointResult, type StoryDebugError, type StoryDebugFrame, type StoryDebugRequest,
  type StoryDebugStoppedEvent, type StoryDebugValue, type StoryDebugVariable, type StoryDebugWatchResult,
} from "../story/sdk/story-debug-protocol.js";

// The Story debugger as the Studio keeps it: the author's breakpoints and
// watches (per project, on this computer), what the story is doing on each
// channel the Studio plays it through, and where it stopped. One protocol
// (the engine's Engine/Session/StoryDebugger.h, revision 1) on two channels:
// - "game": the game Play runs (`prismatix run --dev`), through the bridge's
//   play.debug (bridge/methods-debug.ts; debug/game-channel.ts);
// - "preview": the engine playing inside the Studio (Play → 即時預覽, the WASM
//   Preview's `debug` control; debug/preview-channel.ts).
// Breakpoints belong to the engine's debugger, not to one story (engine
// 768d773c): sent before the story is loaded they wait (`pending`) and the
// engine binds every one again after each apply and reload, telling the
// Studio in a `breakpoints` event. The game gets them before its first line
// (`run --dev --debug`, debug/start.ts). With no breakpoint and no watch the
// Studio sends nothing at all. No React here.

export type DebugChannel = "game" | "preview";

export interface Breakpoint {
  /** Project-relative, "/"-separated: Story/main.pxstory. */
  file: string;
  /** 1-based, as the author sees it. */
  line: number;
  /** An expression the line must make true to stop (`gold > 10`). */
  condition?: string;
}

/** Sends one request on a channel; answers the messages that came back (the response and any events), or null when nothing answers. */
export type DebugSend = (request: StoryDebugRequest) => Promise<unknown[] | null>;

/** Where breakpoints and watches are kept between sessions (localStorage in the Studio; a map in tests). */
export interface DebugStorage {
  read(key: string): string | null;
  write(key: string, value: string): void;
}

const browserStorage: DebugStorage = {
  read: (key) => {
    try {
      return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write: (key, value) => {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
    } catch {
      // Storage is optional: breakpoints then last for this session.
    }
  },
};

let storage: DebugStorage = browserStorage;

/** Tests: keep breakpoints somewhere else. */
export function setDebugStorage(next: DebugStorage) {
  storage = next;
}

export interface DebugState {
  root: string | null;
  breakpoints: Breakpoint[];
  watches: string[];
  /** What the engine made of each breakpoint (by `file:line` as asked): where it stops, waits for the story (`pending`), or why it cannot. */
  verified: Record<string, StoryDebugBreakpointResult>;
  /** Channels that can be debugged now (a game open, a Preview playing). */
  channels: Partial<Record<DebugChannel, DebugSend>>;
  /** Where the story stands, while it is paused. */
  stopped: {channel: DebugChannel; event: StoryDebugStoppedEvent} | null;
  /** The variables at the stop (read when it stops and after a change). */
  variables: StoryDebugVariable[] | null;
  /** A step or continue was sent and the story has not stopped again yet. */
  running: DebugChannel | null;
  /** The last thing the engine refused (PXDEBUG…), for the author. */
  error: StoryDebugError | null;
}

export const useStoryDebug = create<DebugState>(() => ({
  root: null,
  breakpoints: [],
  watches: [],
  verified: {},
  channels: {},
  stopped: null,
  variables: null,
  running: null,
  error: null,
}));

const key = (root: string) => `prismatix.debug.${root.toLowerCase()}`;
export const breakpointKey = (file: string, line: number) => `${file}:${line}`;

function persist() {
  const {root, breakpoints, watches} = useStoryDebug.getState();
  if (!root) return;
  if (breakpoints.length === 0 && watches.length === 0 && storage.read(key(root)) === null) return;
  storage.write(key(root), JSON.stringify({breakpoints, watches}));
}

/** The project the Studio has open: its breakpoints and watches come back. */
export function openDebugProject(root: string | null) {
  if (useStoryDebug.getState().root === root) return;
  let breakpoints: Breakpoint[] = [];
  let watches: string[] = [];
  if (root) {
    try {
      const saved = JSON.parse(storage.read(key(root)) ?? "null") as {breakpoints?: unknown; watches?: unknown} | null;
      if (Array.isArray(saved?.breakpoints)) {
        breakpoints = saved.breakpoints.filter((item): item is Breakpoint =>
          !!item && typeof item === "object" && typeof (item as Breakpoint).file === "string" && Number.isInteger((item as Breakpoint).line) && (item as Breakpoint).line > 0)
          .map((item) => ({file: item.file, line: item.line, ...(typeof item.condition === "string" && item.condition.trim() ? {condition: item.condition} : {})}));
      }
      if (Array.isArray(saved?.watches)) watches = saved.watches.filter((item): item is string => typeof item === "string" && item.trim() !== "");
    } catch {
      // A damaged entry: start empty.
    }
  }
  useStoryDebug.setState({root, breakpoints, watches, verified: {}, stopped: null, variables: null, running: null, error: null});
}

/** Whether the author uses the debugger at all: otherwise nothing is ever sent. */
export function debugInUse(state: DebugState = useStoryDebug.getState()): boolean {
  return state.breakpoints.length > 0 || state.watches.length > 0 || state.stopped !== null;
}

/** A condition or watch in the form the engine reads (compiled as [if] is); null when it cannot be read. */
export function encodedExpression(text: string): {expression: string; encoded?: unknown} | null {
  const compiled = storyDebugExpression(text.trim());
  return "error" in compiled ? null : compiled;
}

/** The breakpoints as the engine takes them; a condition it cannot read is left off (the gutter says so). */
export function breakpointRequests(breakpoints: readonly Breakpoint[]): StoryDebugBreakpoint[] {
  return breakpoints.map((point) => {
    const condition = point.condition ? encodedExpression(point.condition) : null;
    return {file: point.file, line: point.line, ...(condition ? {condition} : {})};
  });
}

/** What a channel sends after the engine forgot everything (a reload, an apply): nothing when the author has set nothing. */
export function setupRequests(state: DebugState = useStoryDebug.getState()): StoryDebugRequest[] {
  if (state.breakpoints.length === 0 && state.watches.length === 0) return [];
  return [
    {command: "initialize", protocol: 1},
    {command: "setBreakpoints", breakpoints: breakpointRequests(state.breakpoints)},
    ...(state.watches.length > 0 ? [{command: "setWatches" as const, watches: state.watches.map((watch) => encodedExpression(watch) ?? watch)}] : []),
  ];
}

// Channels -------------------------------------------------------------------------------------

/** A channel can be debugged (the game started, the Preview applied); false when its setup found nothing answering. */
export async function attachChannel(channel: DebugChannel, transport: DebugSend, options: {setupSent?: boolean} = {}): Promise<boolean> {
  if (options.setupSent) initialized.add(channel);
  else initialized.delete(channel);
  useStoryDebug.setState((state) => ({channels: {...state.channels, [channel]: transport}}));
  // Stopped before it could be asked anything (a breakpoint on the story's first line): its variables now.
  const {stopped, variables} = useStoryDebug.getState();
  if (stopped?.channel === channel && variables === null) void send(channel, {command: "variables"});
  return options.setupSent ? true : sendSetup(channel);
}

/** The channel went away (the game closed, the Preview stopped). */
export function detachChannel(channel: DebugChannel) {
  initialized.delete(channel);
  initializing.delete(channel);
  if (!useStoryDebug.getState().channels[channel]) return;
  useStoryDebug.setState((state) => {
    const channels = {...state.channels};
    delete channels[channel];
    const stopped = state.stopped?.channel === channel ? null : state.stopped;
    // What a game that has closed made of the breakpoints says nothing any more.
    const verified = Object.keys(channels).length === 0 ? {} : state.verified;
    return {channels, stopped, verified, variables: stopped ? state.variables : null, running: state.running === channel ? null : state.running};
  });
}

/** Sends the setup on a channel (after it reloaded); nothing when nothing is set. */
export async function sendSetup(channel: DebugChannel): Promise<boolean> {
  for (const request of setupRequests()) if (!(await send(channel, request))) return false;
  return true;
}

/** Channels told `initialize` since they were attached (a request before it starts the session first). */
const initialized = new Set<DebugChannel>();
/** An `initialize` on its way, which requests sent meanwhile wait for. */
const initializing = new Map<DebugChannel, Promise<boolean>>();

async function send(channel: DebugChannel, request: StoryDebugRequest): Promise<unknown[] | null> {
  const transport = useStoryDebug.getState().channels[channel];
  if (!transport) return null;
  if (request.command !== "initialize" && !initialized.has(channel)) {
    let opening = initializing.get(channel);
    if (!opening) {
      opening = transport({command: "initialize", protocol: 1}).then((opened) => {
        initializing.delete(channel);
        if (!opened) return false;
        initialized.add(channel);
        receive(channel, opened);
        return true;
      });
      initializing.set(channel, opening);
    }
    if (!(await opening)) return null;
  }
  const messages = await transport(request);
  if (request.command === "initialize" && messages) initialized.add(channel);
  if (messages) receive(channel, messages);
  return messages;
}

/**
 * The breakpoints again, on one channel: a game asked while its story was
 * still loading answers that no line is known yet (and never looks again),
 * so a channel just attached repeats them until they are verified.
 */
export function resendBreakpoints(channel: DebugChannel): Promise<unknown[] | null> {
  return send(channel, {command: "setBreakpoints", breakpoints: breakpointRequests(useStoryDebug.getState().breakpoints)});
}

/** Whether some breakpoint is not placed yet (a Player older than pending breakpoints refused it, asked too early). */
export function breakpointsPending(state: DebugState = useStoryDebug.getState()): boolean {
  return state.breakpoints.some((point) => {
    const result = state.verified[breakpointKey(point.file, point.line)];
    return !result || !result.verified;
  });
}

/** Asks a channel whether the story stopped (the game's events come only with an answer). */
export function poll(channel: DebugChannel): Promise<unknown[] | null> {
  return send(channel, {command: "state"});
}

/** Sends to every channel that is open (breakpoints, watches). */
async function broadcast(request: StoryDebugRequest) {
  const channels = Object.keys(useStoryDebug.getState().channels) as DebugChannel[];
  await Promise.all(channels.map((channel) => send(channel, request)));
}

/**
 * What the engine made of the breakpoints (a setBreakpoints answer, a
 * `breakpoints` event after it bound them again, a `state`), by the line the
 * Studio asked for: each result names its file and the line asked
 * (`requestedLine` when it stops elsewhere); one without a file goes by its
 * place in the list, the order asked.
 */
export function bindingsOf(results: readonly StoryDebugBreakpointResult[], breakpoints: readonly Breakpoint[]): Record<string, StoryDebugBreakpointResult> {
  const verified: Record<string, StoryDebugBreakpointResult> = {};
  const asked = new Set(breakpoints.map((point) => breakpointKey(point.file, point.line)));
  results.forEach((result, at) => {
    const line = result.requestedLine ?? result.line;
    const named = typeof result.file === "string" && typeof line === "number" ? breakpointKey(result.file, line) : null;
    const key = named && asked.has(named) ? named : breakpoints[at] ? breakpointKey(breakpoints[at]!.file, breakpoints[at]!.line) : null;
    if (key) verified[key] = result;
  });
  return verified;
}

function bind(results: unknown) {
  if (!Array.isArray(results)) return;
  useStoryDebug.setState((state) => ({verified: bindingsOf(results as StoryDebugBreakpointResult[], state.breakpoints)}));
}

/**
 * A `state` answer from a Player before engine 56bab074 counts its
 * breakpoints and watches instead of listing them, which the SDK no longer
 * reads: kept for whether it is paused and where, with no bindings.
 */
function countedState(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const answer = raw as {command?: unknown; ok?: unknown; breakpoints?: unknown; watches?: unknown};
  if (answer.ok !== true || answer.command !== "state" || Array.isArray(answer.breakpoints)) return raw;
  return {...answer, breakpoints: [], watches: typeof answer.watches === "number" ? answer.watches : 0, counted: true};
}

/** Whether a channel's answers include a `state` that lists every breakpoint as bound (engine 56bab074 and later). */
export function stateListsBreakpoints(messages: readonly unknown[] | null): boolean {
  return !!messages?.some((raw) => {
    const answer = raw as {ok?: unknown; command?: unknown; breakpoints?: unknown} | null;
    return !!answer && answer.ok === true && answer.command === "state" && Array.isArray(answer.breakpoints);
  });
}

/** Answers and events from a channel: a stop shows where, an end clears it, a refusal is kept for the author. */
export function receive(channel: DebugChannel, messages: readonly unknown[]) {
  for (const raw of messages) {
    const counted = countedState(raw);
    const message = parseStoryDebugMessage(counted);
    if (!message) continue;
    if ("event" in message && !("ok" in message)) {
      if (message.event === "stopped") stop(channel, message);
      // Bound again (the story loaded, an apply, a reload): where each one stops now.
      else if (message.event === "breakpoints") bind(message.breakpoints);
      else if (useStoryDebug.getState().stopped?.channel === channel || useStoryDebug.getState().running === channel) {
        useStoryDebug.setState({stopped: null, variables: null, running: null});
      }
      continue;
    }
    if (!message.ok) {
      // Asking whether it stopped while the story is not running (or not loaded yet) is not the author's problem.
      const notRunning = message.error.code === "PXDEBUG1102" || message.error.code === "PXDEBUG1103";
      if (message.command === "state" || (notRunning && message.command !== "setVariable" && message.command !== "pause")) continue;
      useStoryDebug.setState({error: message.error});
      continue;
    }
    switch (message.command) {
      case "setBreakpoints":
        bind(message.breakpoints);
        break;
      case "variables":
        if (Array.isArray(message.variables)) useStoryDebug.setState({variables: message.variables as StoryDebugVariable[]});
        break;
      case "state": {
        // Every breakpoint as the engine has it bound now: a Studio that connects late draws them at once.
        if (counted === raw) bind(message.breakpoints);
        // A stop this Studio missed (it opened after the stop, or the event went to another request).
        const stopEvent = message.stop as StoryDebugStoppedEvent | undefined;
        if (message.paused === true && stopEvent?.event === "stopped" && !useStoryDebug.getState().stopped) stop(channel, stopEvent);
        if (message.paused === false && useStoryDebug.getState().stopped?.channel === channel && useStoryDebug.getState().running !== channel) {
          useStoryDebug.setState({stopped: null, variables: null});
        }
        break;
      }
      case "setWatches": {
        const stopped = useStoryDebug.getState().stopped;
        if (stopped && Array.isArray(message.watches)) {
          useStoryDebug.setState({stopped: {...stopped, event: {...stopped.event, watches: message.watches as StoryDebugWatchResult[]}}});
        }
        break;
      }
      default:
        break;
    }
  }
}

/** Listeners told of each new stop (the editor shows the line, the window comes forward). */
const stopListeners = new Set<(channel: DebugChannel, frame: StoryDebugFrame | undefined) => void>();

export function onDebugStop(listener: (channel: DebugChannel, frame: StoryDebugFrame | undefined) => void): () => void {
  stopListeners.add(listener);
  return () => void stopListeners.delete(listener);
}

function stop(channel: DebugChannel, event: StoryDebugStoppedEvent) {
  useStoryDebug.setState({stopped: {channel, event}, running: null, variables: null, error: null});
  for (const listener of stopListeners) listener(channel, event.frames[0]);
  void send(channel, {command: "variables"});
}

// What the author does --------------------------------------------------------------------------

/** Sets or removes the breakpoint on a line. */
export function toggleBreakpoint(file: string, line: number) {
  const {breakpoints} = useStoryDebug.getState();
  const exists = breakpoints.some((point) => point.file === file && point.line === line);
  setBreakpoints(exists ? breakpoints.filter((point) => !(point.file === file && point.line === line)) : [...breakpoints, {file, line}]);
}

/** A breakpoint's condition (empty: none); sets the breakpoint when the line had none. */
export function setBreakpointCondition(file: string, line: number, condition: string | undefined) {
  const {breakpoints} = useStoryDebug.getState();
  const text = condition?.trim() || undefined;
  const others = breakpoints.filter((point) => !(point.file === file && point.line === line));
  setBreakpoints([...others, {file, line, ...(text ? {condition: text} : {})}]);
}

export function removeBreakpoint(file: string, line: number) {
  setBreakpoints(useStoryDebug.getState().breakpoints.filter((point) => !(point.file === file && point.line === line)));
}

export function clearBreakpoints() {
  setBreakpoints([]);
}

function setBreakpoints(next: Breakpoint[]) {
  const sorted = [...next].sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line);
  useStoryDebug.setState({breakpoints: sorted});
  persist();
  void broadcast({command: "setBreakpoints", breakpoints: breakpointRequests(sorted)});
}

/**
 * Breakpoints follow their lines when the file is edited: lines added or
 * removed above one move it; a breakpoint on lines that were replaced stays
 * within what replaced them, and goes when they were deleted outright. The
 * engine is told at once.
 */
export function followEdit(file: string, before: string, after: string) {
  const {breakpoints} = useStoryDebug.getState();
  if (before === after || !breakpoints.some((point) => point.file === file)) return;
  const old = before.split(/\r?\n/u);
  const now = after.split(/\r?\n/u);
  let prefix = 0;
  while (prefix < old.length && prefix < now.length && old[prefix] === now[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < old.length - prefix && suffix < now.length - prefix && old[old.length - 1 - suffix] === now[now.length - 1 - suffix]) suffix += 1;
  const oldEnd = old.length - suffix;
  const newEnd = now.length - suffix;
  const delta = now.length - old.length;
  let changed = false;
  const moved = breakpoints.flatMap((point) => {
    if (point.file !== file || point.line <= prefix) return [point];
    changed = true;
    if (point.line > oldEnd) return [{...point, line: point.line + delta}];
    // On the replaced lines: kept on the last line that replaced them, gone when none did.
    return newEnd > prefix ? [{...point, line: Math.min(point.line, newEnd)}] : [];
  });
  if (!changed) return;
  const seen = new Set<string>();
  setBreakpoints(moved.filter((point) => !seen.has(breakpointKey(point.file, point.line)) && !!seen.add(breakpointKey(point.file, point.line))));
}

export function addWatch(expression: string) {
  const text = expression.trim();
  const {watches} = useStoryDebug.getState();
  if (!text || watches.includes(text)) return;
  setWatches([...watches, text]);
}

export function removeWatch(expression: string) {
  setWatches(useStoryDebug.getState().watches.filter((watch) => watch !== expression));
}

function setWatches(next: string[]) {
  useStoryDebug.setState({watches: next});
  persist();
  void broadcast({command: "setWatches", watches: next.map((watch) => encodedExpression(watch) ?? watch)});
}

/** 繼續 / 下一行 / 進入 / 跳出 on the channel that stopped. */
export async function step(command: "continue" | "next" | "stepIn" | "stepOut") {
  const stopped = useStoryDebug.getState().stopped;
  if (!stopped) return;
  useStoryDebug.setState({stopped: null, variables: null, running: stopped.channel});
  await send(stopped.channel, {command});
}

/** Stops the story where it is (a running channel: the game's, else the Preview's). */
export async function pause() {
  const {channels} = useStoryDebug.getState();
  const channel: DebugChannel | undefined = channels.game ? "game" : channels.preview ? "preview" : undefined;
  if (channel) await send(channel, {command: "pause"});
}

/** Changes a variable while paused; the engine keeps its type and stops again (so watches show the new value). */
export async function setVariable(variable: Pick<StoryDebugVariable, "name" | "scope" | "level">, value: StoryDebugValue) {
  const stopped = useStoryDebug.getState().stopped;
  if (!stopped) return;
  const messages = await send(stopped.channel, {
    command: "setVariable", name: variable.name, value,
    ...(variable.scope === "local" ? {scope: "local" as const, ...(variable.level !== undefined ? {level: variable.level} : {})} : {scope: variable.scope}),
  });
  if (messages) await send(stopped.channel, {command: "variables"});
}

/** The author read the refusal. */
export function clearDebugError() {
  useStoryDebug.setState({error: null});
}

/** A value typed in the variables panel, read as the variable's type: null when it does not fit. */
export function parseTypedValue(type: StoryDebugVariable["type"], text: string): {value: StoryDebugValue} | null {
  const trimmed = text.trim();
  switch (type) {
    case "boolean":
      if (/^(true|1|on|是|開|开|オン)$/iu.test(trimmed)) return {value: true};
      if (/^(false|0|off|否|關|关|オフ)$/iu.test(trimmed)) return {value: false};
      return null;
    case "integer":
      return /^[+-]?\d+$/u.test(trimmed) ? {value: Number(trimmed)} : null;
    case "number":
      return trimmed !== "" && Number.isFinite(Number(trimmed)) ? {value: Number(trimmed)} : null;
    case "text":
      return {value: text};
    case "list":
    case "table":
      try {
        const parsed = JSON.parse(trimmed) as StoryDebugValue;
        return (type === "list") === Array.isArray(parsed) && parsed !== null && typeof parsed === "object" ? {value: parsed} : null;
      } catch {
        return null;
      }
    default:
      return null;
  }
}

/** A value as the panel shows it. */
export function shownValue(value: StoryDebugValue): string {
  if (typeof value === "string") return value;
  if (value === null) return "—";
  return JSON.stringify(value);
}
