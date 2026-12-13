// The Studio page's side of the AI assistant (bridge/mcp-server.ts): turning
// it on and off for the open project, answering the calls it is sent, the
// clients connected, and each client's configuration. These are bridge RPC
// methods: only the Studio's own page (with the bridge token) reaches them,
// never an MCP client.

import {
  allowClient, disableMcp, disconnectClient, enableMcp, launcherCommand, mcpStatus, mcpUrl, receiveReply, rotateMcpToken, type McpReply,
} from "./mcp-server.ts";
import {clientSetups, writeClientConfig, type McpClientId} from "./mcp-clients.ts";

function text(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 4096) throw Object.assign(new Error(`${name} is required`), {code: "bad-request"});
  return value;
}

export const methods = {
  "mcp.status": async () => mcpStatus(),
  "mcp.enable": async (params: {root: string; name?: string; pageId: string}) =>
    enableMcp({root: text(params.root, "root"), name: typeof params.name === "string" ? params.name : "", pageId: text(params.pageId, "pageId")}),
  "mcp.disable": async (params: {pageId?: string}) => disableMcp(typeof params.pageId === "string" ? params.pageId : undefined),
  "mcp.rotateToken": async () => rotateMcpToken(),
  "mcp.disconnect": async (params: {key: string}) => disconnectClient(text(params.key, "key")),
  "mcp.allow": async (params: {key: string}) => allowClient(text(params.key, "key")),
  "mcp.reply": async (params: {id: string; reply: McpReply}) => {
    const reply = params.reply;
    if (!reply || typeof reply !== "object" || typeof reply.ok !== "boolean") throw Object.assign(new Error("reply is required"), {code: "bad-request"});
    return {delivered: receiveReply(text(params.id, "id"), reply)};
  },
  "mcp.setup": async () => {
    const status = mcpStatus();
    return clientSetups(status.host?.root ?? null, launcherCommand(), mcpUrl(), status.token);
  },
  "mcp.writeClientConfig": async (params: {client: McpClientId}) => writeClientConfig(params.client, mcpStatus().host?.root ?? null, launcherCommand()),
};
