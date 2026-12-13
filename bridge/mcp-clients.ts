// Connecting an AI assistant to the Studio (bridge/mcp-server.ts): the
// configuration each client needs and the one file it reads it from. The
// paths are decided here, never by the page, so "Write to config" can only
// ever touch these files: Claude Desktop's, Cursor's and VS Code's user
// configuration, and Claude Code's `.mcp.json` in the open project. The
// entry starts the Studio's launcher (bridge/mcp-launcher.ts), which finds
// the running Studio by itself, so the file holds no token.

import {existsSync} from "node:fs";
import {mkdir, readFile} from "node:fs/promises";
import {homedir, platform} from "node:os";
import path from "node:path";
import {writeAtomic} from "./atomic.ts";

export type McpClientId = "claude-desktop" | "claude-code" | "cursor" | "vscode";

export const mcpClientIds: McpClientId[] = ["claude-desktop", "claude-code", "cursor", "vscode"];

/** The name the Studio's entry has in every client's configuration. */
export const entryName = "prismatix-studio";

export interface McpClientSetup {
  id: McpClientId;
  /** The file "Write to config" changes; null when there is none to write. */
  path: string | null;
  exists: boolean;
  /** Whether the file already has the Studio's entry, as written now. */
  configured: boolean;
  /** What to paste: a JSON snippet, or a command line (Claude Code). */
  snippet: string;
  snippetKind: "json" | "command";
  /** The same for a connection over HTTP with this session's token (valid until the Studio restarts); null for a client that only starts programs. */
  httpSnippet: string | null;
}

interface Launch {
  command: string;
  args: string[];
}

function appData(): string {
  return process.env.APPDATA || path.join(homedir(), "AppData", "Roaming");
}

/** Each client's configuration file on this system (the project's for Claude Code). */
export function clientConfigPath(id: McpClientId, projectRoot: string | null, system = platform()): string | null {
  const home = homedir();
  switch (id) {
    case "claude-desktop":
      if (system === "win32") return path.join(appData(), "Claude", "claude_desktop_config.json");
      if (system === "darwin") return path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
      return path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "Claude", "claude_desktop_config.json");
    case "claude-code":
      return projectRoot ? path.join(projectRoot, ".mcp.json") : null;
    case "cursor":
      return path.join(home, ".cursor", "mcp.json");
    case "vscode":
      if (system === "win32") return path.join(appData(), "Code", "User", "mcp.json");
      if (system === "darwin") return path.join(home, "Library", "Application Support", "Code", "User", "mcp.json");
      return path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "Code", "User", "mcp.json");
  }
}

/** The top-level key a client lists its servers under. */
function listKey(id: McpClientId): "mcpServers" | "servers" {
  return id === "vscode" ? "servers" : "mcpServers";
}

export function stdioEntry(id: McpClientId, launch: Launch): Record<string, unknown> {
  return id === "vscode" ? {type: "stdio", command: launch.command, args: launch.args} : {command: launch.command, args: launch.args};
}

function httpEntry(url: string, token: string): Record<string, unknown> {
  return {type: "http", url, headers: {Authorization: `Bearer ${token}`}};
}

function quote(value: string): string {
  return /^[\w./:@\\-]+$/u.test(value) ? value : `"${value.replaceAll("\"", "\\\"")}"`;
}

export function clientSnippets(id: McpClientId, launch: Launch, url: string, token: string): {snippet: string; snippetKind: "json" | "command"; httpSnippet: string | null} {
  if (id === "claude-code") {
    return {
      snippet: `claude mcp add --scope user ${entryName} -- ${[launch.command, ...launch.args].map(quote).join(" ")}`,
      snippetKind: "command",
      httpSnippet: `claude mcp add --transport http ${entryName} ${url} --header "Authorization: Bearer ${token}"`,
    };
  }
  const wrap = (entry: Record<string, unknown>) => JSON.stringify({[listKey(id)]: {[entryName]: entry}}, null, 2);
  // Claude Desktop's file starts programs only (remote servers are added in its settings, and need a public address).
  return {snippet: wrap(stdioEntry(id, launch)), snippetKind: "json", httpSnippet: id === "claude-desktop" ? null : wrap(httpEntry(url, token))};
}

async function readConfig(file: string): Promise<Record<string, unknown> | null> {
  if (!existsSync(file)) return {};
  const text = await readFile(file, "utf8");
  if (text.trim() === "") return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function clientSetups(projectRoot: string | null, launch: Launch, url: string, token: string | null): Promise<McpClientSetup[]> {
  const out: McpClientSetup[] = [];
  for (const id of mcpClientIds) {
    const file = clientConfigPath(id, projectRoot);
    let configured = false;
    if (file) {
      const config = await readConfig(file).catch(() => null);
      const entry = (config?.[listKey(id)] as Record<string, unknown> | undefined)?.[entryName];
      configured = JSON.stringify(entry) === JSON.stringify(stdioEntry(id, launch));
    }
    out.push({id, path: file, exists: file !== null && existsSync(file), configured, ...clientSnippets(id, launch, url, token ?? "<token>")});
  }
  return out;
}

/**
 * Adds (or updates) the Studio's entry in a client's configuration file and
 * keeps everything else in it. A file that is not plain JSON (comments) is
 * left alone: the author pastes the snippet instead.
 */
export async function writeClientConfig(id: McpClientId, projectRoot: string | null, launch: Launch): Promise<{path: string}> {
  if (!mcpClientIds.includes(id)) throw Object.assign(new Error(`Unknown client ${String(id)}`), {code: "bad-request"});
  const file = clientConfigPath(id, projectRoot);
  if (!file) throw Object.assign(new Error("Open a project first: Claude Code reads the project's .mcp.json"), {code: "no-project"});
  const config = await readConfig(file);
  if (config === null) throw Object.assign(new Error(`${file} is not plain JSON (it may have comments); paste the snippet into it instead`), {code: "not-json"});
  const key = listKey(id);
  const list = config[key] && typeof config[key] === "object" && !Array.isArray(config[key]) ? config[key] as Record<string, unknown> : {};
  const next = {...config, [key]: {...list, [entryName]: stdioEntry(id, launch)}};
  await mkdir(path.dirname(file), {recursive: true});
  await writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
  return {path: file};
}
