import { randomUUID } from 'node:crypto';
import { runAgentLoop } from '../agent-loop/run-agent-loop.js';
import { createAgentScope } from '../scope/context.js';
export class SessionBusyError extends Error {
    constructor(sessionId) {
        super(`Session ${sessionId} is already running`);
        this.name = 'SessionBusyError';
    }
}
export class Agent {
    options;
    running = new Set();
    constructor(options) {
        this.options = options;
    }
    async run(input, runOptions = {}) {
        if (input.trim().length === 0)
            throw new TypeError('Agent input cannot be empty');
        const sessionId = runOptions.sessionId ?? randomUUID();
        if (this.running.has(sessionId))
            throw new SessionBusyError(sessionId);
        this.running.add(sessionId);
        try {
            const signal = runOptions.signal ?? new AbortController().signal;
            const history = (await this.options.store.load(sessionId)).filter(message => message.role !== 'system');
            const system = { role: 'system', content: this.options.systemPrompt.build() };
            const messages = [system, ...history, { role: 'user', content: input }];
            const userMessage = { role: 'user', content: input };
            await this.options.store.append(sessionId, [userMessage]);
            const result = await runAgentLoop({
                provider: this.options.provider,
                tools: this.options.tools,
                messages,
                model: this.options.model,
                maxSteps: this.options.maxSteps,
                scope: createAgentScope(sessionId, signal),
                onMessage: message => this.options.store.append(sessionId, [message]),
            });
            return { sessionId, ...result };
        }
        finally {
            this.running.delete(sessionId);
        }
    }
}
//# sourceMappingURL=agent.js.map