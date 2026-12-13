// The official MCP TypeScript SDK (@modelcontextprotocol/server), loaded on
// first use. The desktop app carries the bridge without node_modules, so its
// build bundles what the bridge uses into bridge/vendor/mcp-sdk.mjs
// (scripts/bundle-mcp-sdk.mjs); a development bridge loads the package.

import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import type {McpServer, createMcpHandler, fromJsonSchema} from "@modelcontextprotocol/server";
import type {StdioServerTransport, serveStdio} from "@modelcontextprotocol/server/stdio";

export interface McpSdk {
  McpServer: typeof McpServer;
  createMcpHandler: typeof createMcpHandler;
  fromJsonSchema: typeof fromJsonSchema;
  serveStdio: typeof serveStdio;
  StdioServerTransport: typeof StdioServerTransport;
}

/** Where the desktop build puts the bundled SDK. */
export const vendoredSdk = path.join(import.meta.dirname, "vendor", "mcp-sdk.mjs");

let loading: Promise<McpSdk> | null = null;

export function mcpSdk(): Promise<McpSdk> {
  loading ??= (async () => {
    if (existsSync(vendoredSdk) && process.env.PRISMATIX_MCP_SDK !== "package") return await import(pathToFileURL(vendoredSdk).href) as McpSdk;
    const server = await import("@modelcontextprotocol/server");
    const stdio = await import("@modelcontextprotocol/server/stdio");
    return {
      McpServer: server.McpServer,
      createMcpHandler: server.createMcpHandler,
      fromJsonSchema: server.fromJsonSchema,
      serveStdio: stdio.serveStdio,
      StdioServerTransport: stdio.StdioServerTransport,
    };
  })();
  loading.catch(() => (loading = null));
  return loading;
}
