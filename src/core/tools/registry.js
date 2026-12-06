export class ToolRegistry {
    tools = new Map();
    register(tool) {
        if (!/^[a-zA-Z0-9_-]{1,64}$/u.test(tool.name)) {
            throw new TypeError(`Invalid tool name: ${tool.name}`);
        }
        if (this.tools.has(tool.name)) {
            throw new Error(`Tool ${tool.name} is already registered`);
        }
        this.tools.set(tool.name, tool);
    }
    listDefinitions() {
        return [...this.tools.values()].map(tool => ({
            type: 'function',
            function: {
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters,
            },
        }));
    }
    async execute(call, scope) {
        const tool = this.tools.get(call.name);
        if (tool === undefined)
            throw new Error(`Unknown tool: ${call.name}`);
        scope.signal.throwIfAborted();
        let input;
        try {
            input = tool.parseArguments(call.arguments);
        }
        catch (error) {
            throw new Error(`Invalid arguments for tool ${call.name}`, { cause: error });
        }
        const result = await tool.execute(input, scope);
        let serialized;
        try {
            serialized = JSON.stringify(result);
        }
        catch (error) {
            throw new TypeError(`Tool ${call.name} returned a value that is not JSON-serializable`, { cause: error });
        }
        if (serialized === undefined) {
            throw new TypeError(`Tool ${call.name} returned a value that is not JSON-serializable`);
        }
        return serialized;
    }
}
//# sourceMappingURL=registry.js.map