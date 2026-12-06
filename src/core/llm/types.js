export function isChatMessage(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const message = value;
    if (message.role === 'system' || message.role === 'user') {
        return typeof message.content === 'string';
    }
    if (message.role === 'assistant') {
        if (message.content !== null && typeof message.content !== 'string')
            return false;
        if (message.toolCalls === undefined)
            return true;
        return Array.isArray(message.toolCalls) && message.toolCalls.every(isToolCall);
    }
    if (message.role === 'tool') {
        return typeof message.content === 'string'
            && typeof message.toolCallId === 'string'
            && typeof message.name === 'string';
    }
    return false;
}
function isToolCall(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const call = value;
    return typeof call.id === 'string'
        && typeof call.name === 'string'
        && typeof call.arguments === 'string';
}
//# sourceMappingURL=types.js.map