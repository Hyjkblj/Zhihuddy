import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isChatMessage } from '../llm/types.js';
export class JsonlSessionStore {
    directory;
    constructor(directory) {
        this.directory = directory;
    }
    async load(sessionId) {
        validateSessionId(sessionId);
        const path = this.pathFor(sessionId);
        let contents;
        try {
            contents = await readFile(path, 'utf8');
        }
        catch (error) {
            if (isNodeError(error) && error.code === 'ENOENT')
                return [];
            throw error;
        }
        const messages = [];
        const lines = contents.split(/\r?\n/u);
        for (let index = 0; index < lines.length; index += 1) {
            const line = lines[index];
            if (line === undefined || line.length === 0)
                continue;
            let parsed;
            try {
                parsed = JSON.parse(line);
            }
            catch (error) {
                throw new Error(`Invalid JSONL session record at ${path}:${index + 1}`, { cause: error });
            }
            if (!isChatMessage(parsed)) {
                throw new Error(`Invalid chat message at ${path}:${index + 1}`);
            }
            messages.push(parsed);
        }
        return messages;
    }
    async append(sessionId, messages) {
        validateSessionId(sessionId);
        if (messages.length === 0)
            return;
        for (const message of messages) {
            if (!isChatMessage(message))
                throw new TypeError('Cannot persist an invalid chat message');
        }
        await mkdir(this.directory, { recursive: true });
        const lines = messages.map(message => JSON.stringify(message)).join('\n');
        await appendFile(this.pathFor(sessionId), `${lines}\n`, 'utf8');
    }
    pathFor(sessionId) {
        const filename = `${createHash('sha256').update(sessionId).digest('hex')}.jsonl`;
        return join(this.directory, filename);
    }
}
function validateSessionId(sessionId) {
    if (sessionId.length === 0 || sessionId.length > 512 || sessionId.includes('\0')) {
        throw new TypeError('session ID must contain between 1 and 512 non-NUL characters');
    }
}
function isNodeError(error) {
    return error instanceof Error;
}
//# sourceMappingURL=jsonl-session-store.js.map