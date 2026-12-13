// A refusal a tool answers the assistant with: a short code it can act on
// (`conflict`: read again; `bad-path`; `declined`...) and one sentence.

export class McpToolError extends Error {
  readonly code: string;
  readonly data?: unknown;
  constructor(code: string, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

export function toolError(code: string, message: string, data?: unknown): never {
  throw new McpToolError(code, message, data);
}
