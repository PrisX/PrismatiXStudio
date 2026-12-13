import {create} from "zustand";
import {call, on, onBridgeConnection} from "@/lib/host/bridge";
import {getPref, setPrefEntry} from "@/lib/prefs";
import {useProject} from "@/lib/project/store";
import {batchFor, clearChanges, revertAll, useAiChanges} from "./changes";
import {useNav} from "@/lib/nav";
import {McpToolError} from "./errors";
import {toolHandlers} from "./tools";

// The Studio page's side of the AI assistant (bridge/mcp-server.ts): turning
// it on and off for the open project (remembered per project folder in the
// Studio's settings, off unless the author turns it on), running the tool
// calls the bridge carries here one at a time, and what the activity strip
// and the AI assistant panel show: who is connected, what is running now.

export interface AssistantClient {
  key: string;
  name: string;
  version?: string;
  transport: "http" | "stdio";
  firstSeen: number;
  lastSeen: number;
  calls: number;
  connections: number;
}

export interface AssistantStatus {
  enabled: boolean;
  host: {root: string; name: string; pageId: string; since: number} | null;
  url: string;
  token: string | null;
  launcher: {command: string; args: string[]};
  endpointFile: string;
  clients: AssistantClient[];
  blocked: string[];
}

export interface Activity {
  id: string;
  client: string;
  tool: string;
  started: number;
  ended?: number;
  outcome?: "ok" | "refused" | "failed";
  detail?: string;
}

interface AssistantState {
  status: AssistantStatus | null;
  /** The call running now, if any. */
  current: Activity | null;
  /** The last calls, newest last. */
  recent: Activity[];
  /** The bridge could not be asked (an old bridge, or it is restarting). */
  unavailable: boolean;
}

export const useAssistant = create<AssistantState>(() => ({status: null, current: null, recent: [], unavailable: false}));

/** This page, as the bridge knows it (calls name the page that runs them). */
export const pageId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `page-${Date.now()}-${Math.random()}`;

export function assistantOnFor(root: string | null): boolean {
  if (!root) return false;
  const projects = getPref("assistantProjects");
  return !!(projects && typeof projects === "object" && (projects as Record<string, unknown>)[root]);
}

async function refreshStatus() {
  try {
    const status = await call<AssistantStatus>("mcp.status");
    useAssistant.setState({status, unavailable: false});
  } catch {
    useAssistant.setState({unavailable: true});
  }
}

export async function turnAssistantOn() {
  const state = useProject.getState();
  if (!state.root) return;
  await setPrefEntry("assistantProjects", state.root, true, 200);
  const status = await call<AssistantStatus>("mcp.enable", {root: state.root, name: state.manifest?.name ?? "", pageId});
  useAssistant.setState({status, unavailable: false});
}

export async function turnAssistantOff(options: {remember?: boolean} = {}) {
  const root = useProject.getState().root;
  if (root && options.remember !== false) await setPrefEntry("assistantProjects", root, undefined);
  try {
    const status = await call<AssistantStatus>("mcp.disable", {pageId});
    useAssistant.setState({status});
  } catch {
    // The bridge is gone: nothing is connected either.
  }
}

export async function disconnectClient(key: string) {
  useAssistant.setState({status: await call<AssistantStatus>("mcp.disconnect", {key})});
}

export async function allowClient(key: string) {
  useAssistant.setState({status: await call<AssistantStatus>("mcp.allow", {key})});
}

export async function newToken() {
  useAssistant.setState({status: await call<AssistantStatus>("mcp.rotateToken")});
}

// Running calls ----------------------------------------------------------------------------

interface IncomingCall {
  id: string;
  pageId: string;
  tool: string;
  args: Record<string, unknown>;
  client: {key: string; name: string};
}

let queue: Promise<unknown> = Promise.resolve();

function noteActivity(activity: Activity) {
  useAssistant.setState((state) => {
    const finished = activity.ended !== undefined;
    return {
      current: finished ? (state.current?.id === activity.id ? null : state.current) : activity,
      recent: finished ? [...state.recent.slice(-29), activity] : state.recent,
    };
  });
}

/** Runs one call and answers it: the tool's result, or its refusal as a code and a sentence. */
export async function runCall(incoming: IncomingCall): Promise<{ok: true; result: unknown} | {ok: false; code: string; message: string; data?: unknown}> {
  const handler = toolHandlers[incoming.tool];
  if (!handler) return {ok: false, code: "unknown-tool", message: `PrismatiX Studio has no tool ${incoming.tool}.`};
  if (!useProject.getState().root) return {ok: false, code: "no-project", message: "No project is open in PrismatiX Studio."};
  const args = incoming.args && typeof incoming.args === "object" && !Array.isArray(incoming.args) ? incoming.args : {};
  const client = {key: String(incoming.client?.key ?? "unknown").slice(0, 200), name: String(incoming.client?.name ?? "AI").slice(0, 120)};
  const batch = batchFor(client);
  const activity: Activity = {id: incoming.id, client: client.name, tool: incoming.tool, started: Date.now()};
  noteActivity(activity);
  try {
    const result = await handler(args, {batch, tool: incoming.tool, client});
    noteActivity({...activity, ended: Date.now(), outcome: "ok"});
    return {ok: true, result};
  } catch (error) {
    const code = error instanceof McpToolError ? error.code : typeof (error as {code?: unknown})?.code === "string" ? (error as {code: string}).code : "failed";
    const message = error instanceof Error ? error.message : String(error);
    const refused = error instanceof McpToolError;
    noteActivity({...activity, ended: Date.now(), outcome: refused ? "refused" : "failed", detail: message});
    if (!refused) console.error(`[assistant] ${incoming.tool}:`, error);
    return {ok: false, code, message, ...(error instanceof McpToolError && error.data !== undefined ? {data: error.data} : {})};
  }
}

function receive(incoming: IncomingCall) {
  if (incoming.pageId !== pageId) return;
  // One call at a time: a write never runs beside another call of the assistant's.
  const run = queue.then(() => runCall(incoming));
  queue = run.catch(() => undefined);
  void run.then((reply) => call("mcp.reply", {id: incoming.id, reply}).catch(() => undefined));
}

let started = false;

/** Listens for calls and keeps the assistant on for projects the author turned it on for (main.tsx, once). */
export function startAssistantHost() {
  if (started) return;
  started = true;
  on<IncomingCall>("mcp.call", receive);
  // A development page lets the end-to-end run (scripts/mcp-e2e.mjs) reach these stores as the page holds them.
  if (import.meta.env?.DEV && typeof window !== "undefined") {
    (window as unknown as Record<string, unknown>).__pxAssistantDev = {
      useNav, useProject, revertAll, useAiChanges,
      // Loaded when asked: the Screens editor and Play are page code of their own.
      screenEditor: () => import("@/lib/screens/editor").then((module) => module.useScreenEditor.getState()),
      play: () => import("@/lib/play").then((module) => module.usePlay),
    };
  }
  on<AssistantStatus>("mcp.status", (status) => {
    // Another page took over, or the bridge restarted: this page's own answer stands.
    useAssistant.setState({status});
  });
  let lastRoot: string | null = null;
  const follow = () => {
    const {root, loading} = useProject.getState();
    if (loading || root === lastRoot) return;
    const previous = lastRoot;
    lastRoot = root;
    clearChanges();
    if (previous && !root) void turnAssistantOff({remember: false});
    else if (root && assistantOnFor(root)) void turnAssistantOn().catch(() => refreshStatus());
    else if (root) void turnAssistantOff({remember: false}).then(refreshStatus);
  };
  useProject.subscribe(follow);
  follow();
  void refreshStatus();
  // A restarted bridge knows nothing of the assistant: turn it on again where it was on.
  onBridgeConnection((connection) => {
    if (connection !== "reconnected") return;
    const root = useProject.getState().root;
    if (root && assistantOnFor(root)) void turnAssistantOn().catch(() => refreshStatus());
    else void refreshStatus();
  });
}
