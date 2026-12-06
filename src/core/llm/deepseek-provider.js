export class ProviderError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.status = status;
        this.name = 'ProviderError';
    }
}
export class DeepSeekProvider {
    options;
    baseUrl;
    fetchImpl;
    constructor(options) {
        this.options = options;
        if (options.apiKey.trim().length === 0)
            throw new TypeError('DeepSeek API key is required');
        this.baseUrl = normalizeBaseUrl(options.baseUrl ?? 'https://api.deepseek.com');
        this.fetchImpl = options.fetchImpl ?? fetch;
    }
    async complete(request, options = {}) {
        const body = {
            ...(this.options.requestBodyOptions ?? {}),
            model: request.model,
            messages: request.messages.map(toApiMessage),
        };
        if (request.tools.length > 0)
            body.tools = request.tools;
        let response;
        try {
            response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${this.options.apiKey}`,
                    'content-type': 'application/json',
                },
                body: JSON.stringify(body),
                ...(options.signal === undefined ? {} : { signal: options.signal }),
            });
        }
        catch (error) {
            if (options.signal?.aborted === true)
                throw options.signal.reason ?? error;
            throw new ProviderError('Could not reach the DeepSeek API');
        }
        if (!response.ok) {
            throw new ProviderError(`DeepSeek API request failed with HTTP ${response.status}`, response.status);
        }
        let payload;
        try {
            payload = await response.json();
        }
        catch {
            throw new ProviderError('DeepSeek API returned malformed JSON', response.status);
        }
        return parseAssistantMessage(payload, response.status);
    }
}
function normalizeBaseUrl(baseUrl) {
    let parsed;
    try {
        parsed = new URL(baseUrl);
    }
    catch (error) {
        throw new TypeError('DeepSeek base URL must be an absolute HTTP(S) URL', { cause: error });
    }
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
        || parsed.username.length > 0 || parsed.password.length > 0 || parsed.search.length > 0 || parsed.hash.length > 0) {
        throw new TypeError('DeepSeek base URL must be an HTTP(S) origin/path without credentials or query');
    }
    return baseUrl.replace(/\/+$/u, '');
}
function toApiMessage(message) {
    switch (message.role) {
        case 'system':
        case 'user':
            return { role: message.role, content: message.content };
        case 'assistant':
            return {
                role: 'assistant',
                content: message.content,
                ...(message.toolCalls === undefined ? {} : {
                    tool_calls: message.toolCalls.map(call => ({
                        id: call.id,
                        type: 'function',
                        function: { name: call.name, arguments: call.arguments },
                    })),
                }),
            };
        case 'tool':
            return {
                role: 'tool',
                content: message.content,
                tool_call_id: message.toolCallId,
                name: message.name,
            };
        default:
            return assertNever(message);
    }
}
function parseAssistantMessage(payload, status) {
    if (!isRecord(payload) || !Array.isArray(payload.choices) || payload.choices.length === 0) {
        throw new ProviderError('DeepSeek API returned a malformed response', status);
    }
    const firstChoice = payload.choices[0];
    if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) {
        throw new ProviderError('DeepSeek API returned a malformed response', status);
    }
    const message = firstChoice.message;
    if (message.content !== null && typeof message.content !== 'string') {
        throw new ProviderError('DeepSeek API returned a malformed response', status);
    }
    const toolCalls = message.tool_calls === undefined ? undefined : parseToolCalls(message.tool_calls, status);
    return {
        role: 'assistant',
        content: message.content,
        ...(toolCalls === undefined ? {} : { toolCalls }),
    };
}
function parseToolCalls(value, status) {
    if (!Array.isArray(value))
        throw new ProviderError('DeepSeek API returned malformed tool calls', status);
    return value.map(call => {
        if (!isRecord(call) || typeof call.id !== 'string' || !isRecord(call.function)
            || typeof call.function.name !== 'string' || typeof call.function.arguments !== 'string') {
            throw new ProviderError('DeepSeek API returned malformed tool calls', status);
        }
        return { id: call.id, name: call.function.name, arguments: call.function.arguments };
    });
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function assertNever(value) {
    throw new Error(`Unsupported message: ${JSON.stringify(value)}`);
}
//# sourceMappingURL=deepseek-provider.js.map