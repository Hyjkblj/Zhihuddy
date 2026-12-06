import { join } from 'node:path';
import { Agent, SessionBusyError } from '../core/agent/agent.js';
import { DeepSeekProvider } from '../core/llm/deepseek-provider.js';
import { DEFAULT_AGENT_PRESET } from '../core/preset/defaults.js';
import { JsonlSessionStore } from '../core/session/jsonl-session-store.js';
import { SystemPromptBuilder } from '../core/system-prompt/builder.js';
import { ToolRegistry } from '../core/tools/registry.js';
import { ZhihuCliGateway } from '../tools/zhihu/gateway.js';
import { registerZhihuTools } from '../tools/zhihu/tools.js';
import { QuotaGuard } from '../tools/zhihu/quota.js';
import { registerMediaTools } from '../tools/media/tools.js';
const IDENTITY = '你是一个常驻 Windows 桌面的知乎助手。回答简洁、口语化，一般不超过 150 字；'
    + '用户明确要求详细展开时才写长。用中文回答。';
const SOURCING = '涉及时效性事实、近期事件、社区观点，或用户需要出处时，先调用知乎工具检索再回答，'
    + '不要凭记忆断言。zhihu_hot 只说明热度；要理解某个热点时继续用 zhihu_search 取原始资料。'
    + '工具返回 ok:false 时，根据 error.code 和 error.message 换一个查询或换一个工具重试；'
    + 'INVALID_ARGUMENT 表示参数不对，改正参数再试；CLI_CODE_30002 表示当日额度已用完，直接告诉用户。';
const CITATION = '引用检索结果时附上原文链接；明确区分「知乎上的观点」和「已核实的事实」；'
    + '检索不到就直说没有找到，不要编造。';
/** Single business entry point shared by the desktop shell and tests. */
export class ZhiHuddyService {
    agent;
    tools;
    media;
    mediaReady;
    defaultSessionId;
    /** Keyed by session so concurrent chats cannot steal or clear each other's state callback. */
    emitters = new Map();
    constructor(options) {
        const store = this.decorate(new JsonlSessionStore(join(options.dataDir, 'sessions')));
        const prompt = new SystemPromptBuilder();
        prompt.add({ id: 'identity', priority: 10, content: IDENTITY });
        prompt.add({ id: 'sourcing', priority: 20, content: SOURCING });
        prompt.add({ id: 'citation', priority: 30, content: CITATION });
        const gateway = options.gateway ?? new ZhihuCliGateway(options.zhihuCliHome === undefined ? {} : { homeDir: options.zhihuCliHome });
        const quota = new QuotaGuard({ fetchQuota: () => gateway.readQuota() });
        const tools = new ToolRegistry();
        registerZhihuTools(tools, gateway, quota);
        this.tools = tools;
        this.media = options.media;
        this.agent = new Agent({
            provider: options.provider ?? new DeepSeekProvider({
                apiKey: options.apiKey,
                ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
            }),
            store,
            tools,
            systemPrompt: prompt,
            model: options.model ?? DEFAULT_AGENT_PRESET.model,
            maxSteps: options.maxSteps ?? DEFAULT_AGENT_PRESET.maxSteps,
        });
        this.defaultSessionId = options.sessionId ?? 'desktop';
    }
    async chat(text, options = {}) {
        const sessionId = options.sessionId ?? this.defaultSessionId;
        const emit = options.onState;
        const notify = emit === undefined ? undefined : guard(emit);
        const signal = options.signal;
        // Read through a call so TypeScript cannot narrow the flag to false after the first check.
        const isAborted = () => signal?.aborted === true;
        if (isAborted()) {
            emit?.('idle');
            return { reply: '', steps: 0, finishReason: 'cancelled' };
        }
        if (notify === undefined)
            this.emitters.delete(sessionId);
        else
            this.emitters.set(sessionId, notify);
        emit?.('thinking');
        try {
            await this.ensureMediaTools();
            const result = await this.agent.run(text, {
                sessionId,
                ...(signal === undefined ? {} : { signal }),
            });
            return { reply: result.finalResponse, steps: result.steps, finishReason: result.finishReason };
        }
        catch (error) {
            if (isAborted()) {
                return { reply: '', steps: 0, finishReason: 'cancelled' };
            }
            if (error instanceof SessionBusyError) {
                return { reply: '', steps: 0, finishReason: 'busy' };
            }
            emit?.('error');
            throw error;
        }
        finally {
            this.emitters.delete(sessionId);
            emit?.('idle');
        }
    }
    /**
     * The official uploader tools come from a live MCP server, so they can only be
     * registered once it has started. A failure here must not block search, so the
     * promise is dropped and retried on the next chat.
     */
    ensureMediaTools() {
        if (this.media === undefined)
            return Promise.resolve();
        if (this.mediaReady !== undefined)
            return this.mediaReady;
        this.mediaReady = registerMediaTools(this.tools, this.media).catch(error => {
            this.mediaReady = undefined;
            throw error;
        });
        return this.mediaReady;
    }
    decorate(inner) {
        return {
            load: sessionId => inner.load(sessionId),
            append: async (sessionId, messages) => {
                await inner.append(sessionId, messages);
                const notify = this.emitters.get(sessionId);
                if (notify === undefined)
                    return;
                for (const message of messages)
                    notify(message);
            },
        };
    }
}
/** A renderer callback must never be able to abort the agent run. */
function guard(emit) {
    return message => {
        const state = stateOf(message);
        if (state === undefined)
            return;
        try {
            emit(state);
        }
        catch {
            // A broken UI listener is not a reason to fail the conversation.
        }
    };
}
function stateOf(message) {
    if (message.role === 'tool')
        return 'tool';
    if (message.role !== 'assistant')
        return undefined;
    return message.toolCalls === undefined || message.toolCalls.length === 0 ? 'speaking' : 'tool';
}
//# sourceMappingURL=zhi-huddy-service.js.map