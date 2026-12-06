import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
const CLIENT_INFO = { name: 'zhi-huddy', version: '0.0.0' };
/**
 * Thin wrapper over the official `@modelcontextprotocol/sdk` client.
 * The server is spawned lazily and restarted after a crash, so a long-running
 * desktop process survives the child dying.
 */
export class MediaUploadClient {
    options;
    connection;
    constructor(options) {
        this.options = options;
    }
    async listTools() {
        const client = await this.connect();
        const { tools } = await client.listTools();
        return tools.map(tool => ({
            name: tool.name,
            description: tool.description ?? '',
            inputSchema: (tool.inputSchema ?? { type: 'object', properties: {} }),
        }));
    }
    async callTool(name, args) {
        let client;
        try {
            client = await this.connect();
        }
        catch (error) {
            return { ok: false, error: { code: 'MCP_UNAVAILABLE', message: messageOf(error) } };
        }
        try {
            const result = await client.callTool({ name, arguments: args });
            const payload = normalizeToolResult(result);
            if (payload === undefined) {
                return { ok: false, error: { code: 'MCP_BAD_RESULT', message: 'uploader returned an unreadable result' } };
            }
            return payload;
        }
        catch (error) {
            // Drop the cached connection so the next call starts a fresh server process.
            this.connection = undefined;
            return { ok: false, error: { code: 'MCP_CALL_FAILED', message: messageOf(error) } };
        }
    }
    async close() {
        const pending = this.connection;
        this.connection = undefined;
        if (pending === undefined)
            return;
        try {
            const client = await pending;
            await client.close();
        }
        catch {
            // Closing a dead connection is not an error worth surfacing.
        }
    }
    connect() {
        if (this.connection !== undefined)
            return this.connection;
        this.connection = this.start().catch(error => {
            this.connection = undefined;
            throw error;
        });
        return this.connection;
    }
    async start() {
        const transport = new StdioClientTransport({
            command: this.options.command,
            args: [...this.options.args],
            ...(this.options.cwd === undefined ? {} : { cwd: this.options.cwd }),
            ...(this.options.env === undefined ? {} : { env: this.options.env }),
            stderr: 'ignore',
        });
        const client = new Client(CLIENT_INFO);
        await client.connect(transport);
        return client;
    }
}
/**
 * The uploader signals failure twice: sometimes through MCP's `isError` flag, and sometimes
 * with a `success:false` payload while `isError` stays false. Both must become tool errors,
 * otherwise the model reports a failed upload as a success.
 */
export function normalizeToolResult(result) {
    if (typeof result !== 'object' || result === null)
        return undefined;
    const record = result;
    const isError = record.isError === true;
    if (record.structuredContent !== undefined) {
        const structured = failureOf(record.structuredContent);
        if (structured !== undefined)
            return structured;
        if (!isError)
            return { ok: true, data: record.structuredContent };
    }
    const text = firstText(record.content);
    if (text === undefined) {
        return isError
            ? { ok: false, error: { code: 'MCP_TOOL_ERROR', message: 'uploader reported an error without detail' } }
            : undefined;
    }
    const parsed = parseJson(text);
    const failure = failureOf(parsed);
    if (failure !== undefined)
        return failure;
    if (isError) {
        return { ok: false, error: { code: 'MCP_TOOL_ERROR', message: text.slice(0, 400) } };
    }
    return { ok: true, data: parsed ?? text };
}
/** Recognises the uploader's in-payload failure shape. */
function failureOf(value) {
    if (!isRecord(value))
        return undefined;
    const flagged = value.success === false || typeof value.error_type === 'string';
    if (!flagged)
        return undefined;
    return {
        ok: false,
        error: {
            code: typeof value.error_type === 'string' ? value.error_type : 'MCP_TOOL_ERROR',
            message: typeof value.message === 'string' ? value.message : 'uploader reported a failure',
        },
    };
}
function firstText(content) {
    if (!Array.isArray(content))
        return undefined;
    for (const block of content) {
        if (isRecord(block) && block.type === 'text' && typeof block.text === 'string')
            return block.text;
    }
    return undefined;
}
function parseJson(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return undefined;
    }
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function messageOf(error) {
    return error instanceof Error ? error.message : String(error);
}
//# sourceMappingURL=mcp-client.js.map