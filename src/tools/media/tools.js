function asObject(raw) {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new TypeError('Arguments must be a JSON object');
    }
    return parsed;
}
/**
 * Builds one agent tool per tool the official MCP server advertises, so the
 * schemas always match the installed uploader version instead of a local copy.
 */
export async function createMediaTools(source) {
    const descriptors = await source.listTools();
    return descriptors.map(descriptor => ({
        name: descriptor.name,
        description: descriptor.description,
        parameters: descriptor.inputSchema,
        parseArguments: asObject,
        execute(input, _scope) {
            return source.callTool(descriptor.name, input);
        },
    }));
}
export async function registerMediaTools(registry, source) {
    for (const tool of await createMediaTools(source))
        registry.register(tool);
}
//# sourceMappingURL=tools.js.map