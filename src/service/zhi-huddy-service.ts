import { randomBytes } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Agent, SessionBusyError } from '../core/agent/agent.js'
import { DeepSeekProvider } from '../core/llm/deepseek-provider.js'
import type { LlmProvider } from '../core/llm/provider.js'
import type { ChatMessage } from '../core/llm/types.js'
import { DEFAULT_AGENT_PRESET } from '../core/preset/defaults.js'
import { JsonlSessionStore } from '../core/session/jsonl-session-store.js'
import type { SessionStore } from '../core/session/store.js'
import { SystemPromptBuilder } from '../core/system-prompt/builder.js'
import { ToolRegistry } from '../core/tools/registry.js'
import type { ToolRegistry as Registry } from '../core/tools/registry.js'
import { ZhihuCliGateway } from '../tools/zhihu/gateway.js'
import { registerZhihuTools } from '../tools/zhihu/tools.js'
import { QuotaGuard } from '../tools/zhihu/quota.js'
import type { MediaToolSource } from '../tools/media/tools.js'
import { registerMediaTools } from '../tools/media/tools.js'
import { LongTermMemory, parseItems } from './memory/long-term.js'
import { trimSessionFile } from './memory/observer-trim.js'
import { DEFAULT_MEMORY_OPTIONS, OBSERVER_SESSION, type MemoryOptions } from './memory/options.js'
import { buildSummaryRequest, trimForSummary } from './memory/summarizer.js'
import { WindowedSessionStore } from './memory/window-store.js'

/** `idle` is always the last state emitted for a chat; the renderer owns what happens next. */
export type PetState = 'idle' | 'thinking' | 'tool' | 'speaking' | 'error'

export type ChatFinishReason = 'completed' | 'max_steps' | 'cancelled' | 'busy'

export interface ZhiHuddyServiceOptions {
  apiKey: string
  dataDir: string
  baseUrl?: string
  model?: string
  maxSteps?: number
  sessionId?: string
  zhihuCliHome?: string
  provider?: LlmProvider
  gateway?: ZhihuCliGateway
  /** Official media-cloud MCP server; its tools are registered on the first chat. */
  media?: MediaToolSource
  /** Where the pet sits on screen, in words. Read on every request; never persisted. */
  positionProvider?: () => string
  /** The `memory` block of config.json; anything omitted uses the default. */
  memory?: Partial<MemoryOptions>
}

export interface ChatOptions {
  sessionId?: string
  signal?: AbortSignal
  onState?: (state: PetState) => void
}

export interface ChatResult {
  reply: string
  steps: number
  finishReason: ChatFinishReason
}

const IDENTITY = '你是一个常驻 Windows 桌面的知乎助手。回答简洁、口语化，一般不超过 150 字；'
  + '用户明确要求详细展开时才写长。用中文回答。'

const SOURCING = '涉及时效性事实、近期事件、社区观点，或用户需要出处时，先调用知乎工具检索再回答，'
  + '不要凭记忆断言。zhihu_hot 只说明热度；要理解某个热点时继续用 zhihu_search 取原始资料。'
  + '工具返回 ok:false 时，根据 error.code 和 error.message 换一个查询或换一个工具重试；'
  + 'INVALID_ARGUMENT 表示参数不对，改正参数再试；CLI_CODE_30002 表示当日额度已用完，直接告诉用户。'

const CITATION = '引用检索结果时附上原文链接；明确区分「知乎上的观点」和「已核实的事实」；'
  + '检索不到就直说没有找到，不要编造。'

const EXTRACT_INSTRUCTION = '你是长期记忆维护器。读下面这轮对话，判断有没有值得长期记住的关于用户的稳定事实或偏好。'
  + '有就把它们和已有条目合并去重，输出替换后的完整列表；没有就原样输出已有条目。'
  + '只输出一个 JSON 字符串数组，不要解释，不要输出别的任何东西。'

/** Single business entry point shared by the desktop shell and tests. */
export class ZhiHuddyService {
  private readonly agent: Agent
  private readonly tools: Registry
  private readonly media: MediaToolSource | undefined
  private mediaReady: Promise<void> | undefined
  private defaultSessionId: string
  /** Keyed by session so concurrent chats cannot steal or clear each other's state callback. */
  private readonly emitters = new Map<string, (message: ChatMessage) => void>()
  private readonly provider: LlmProvider
  private readonly model: string
  private readonly sessionsDir: string
  private readonly memory: MemoryOptions
  private readonly windowStore: WindowedSessionStore | undefined
  private readonly observerStore: WindowedSessionStore | undefined
  private readonly longTerm: LongTermMemory
  /** memory.json read once at startup, so the first turn already knows the user. */
  private readonly memoryReady: Promise<string[]>
  private activeRuns = 0
  private readonly knownSessions = new Set<string>()

  constructor(options: ZhiHuddyServiceOptions) {
    this.sessionsDir = join(options.dataDir, 'sessions')
    this.memory = { ...DEFAULT_MEMORY_OPTIONS, ...options.memory }
    this.provider = options.provider ?? new DeepSeekProvider({
      apiKey: options.apiKey,
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
    })
    this.model = options.model ?? DEFAULT_AGENT_PRESET.model

    let store: SessionStore = this.decorate(new JsonlSessionStore(this.sessionsDir))
    if (this.memory.enabled) {
      this.windowStore = new WindowedSessionStore(store, {
        sessionsDir: this.sessionsDir,
        window: this.memory.window,
        compactBatch: this.memory.compactBatch,
        summarize: async (previous, messages) => {
          const reply = await this.provider.complete({
            model: this.model,
            messages: buildSummaryRequest(previous, trimForSummary(messages)),
            tools: [],
          })
          return reply.content ?? ''
        },
      })
      // The observer gets its own store that never summarises: a summary of screen
      // activity would outlive the few turns the file is trimmed to, and would be
      // fed back into later prompts.
      this.observerStore = new WindowedSessionStore(store, {
        sessionsDir: this.sessionsDir,
        window: this.memory.observerTurns * 4,
        compactBatch: Number.POSITIVE_INFINITY,
        summarize: async () => '',
      })
      store = this.routingStore()
    }

    this.longTerm = new LongTermMemory({
      path: join(options.dataDir, 'memory.json'),
      extract: async (existing, userText, reply) => {
        const answer = await this.provider.complete({
          model: this.model,
          messages: [
            { role: 'system', content: EXTRACT_INSTRUCTION },
            { role: 'user', content: `已有条目：${JSON.stringify(existing)}\n\n本轮对话：\n用户：${userText}\n助手：${reply}` },
          ],
          tools: [],
        })
        return parseItems(answer.content ?? '') ?? []
      },
    })
    this.memoryReady = this.longTerm.read()

    const prompt = new SystemPromptBuilder()
    // A getter, not a string: `add()` cannot be called again, but `build()` reads
    // `content` on every request, so the pet sees where it is right now.
    // Everything here must stay quiet — `build()` has no try/catch, and one
    // failed screen read would otherwise fail the whole conversation.
    prompt.add({
      id: 'placement',
      priority: 6,
      get content() {
        try {
          return options.positionProvider?.() ?? ''
        } catch {
          return ''
        }
      },
    })
    if (this.memory.longTerm) prompt.add(this.longTerm.section())
    prompt.add({ id: 'identity', priority: 10, content: IDENTITY })
    prompt.add({ id: 'sourcing', priority: 20, content: SOURCING })
    prompt.add({ id: 'citation', priority: 30, content: CITATION })

    const gateway = options.gateway ?? new ZhihuCliGateway(
      options.zhihuCliHome === undefined ? {} : { homeDir: options.zhihuCliHome },
    )
    const quota = new QuotaGuard({ fetchQuota: () => gateway.readQuota() })
    const tools = new ToolRegistry()
    registerZhihuTools(tools, gateway, quota)
    this.tools = tools
    this.media = options.media

    this.agent = new Agent({
      provider: this.provider,
      store,
      tools,
      systemPrompt: prompt,
      model: this.model,
      maxSteps: options.maxSteps ?? DEFAULT_AGENT_PRESET.maxSteps,
    })
    this.defaultSessionId = options.sessionId ?? 'desktop'
  }

  async chat(text: string, options: ChatOptions = {}): Promise<ChatResult> {
    const sessionId = options.sessionId ?? this.defaultSessionId
    const emit = options.onState
    const notify = emit === undefined ? undefined : guard(emit)
    const signal = options.signal
    // Read through a call so TypeScript cannot narrow the flag to false after the first check.
    const isAborted = (): boolean => signal?.aborted === true

    if (isAborted()) {
      emit?.('idle')
      return { reply: '', steps: 0, finishReason: 'cancelled' }
    }

    if (notify === undefined) this.emitters.delete(sessionId)
    else this.emitters.set(sessionId, notify)
    emit?.('thinking')
    this.activeRuns += 1
    this.knownSessions.add(sessionId)

    try {
      // Cannot reject: a missing or broken file reads as "nothing remembered".
      await this.memoryReady
      await this.ensureMediaTools()
      const result = await this.agent.run(text, {
        sessionId,
        ...(signal === undefined ? {} : { signal }),
      })
      const outcome: ChatResult = {
        reply: result.finalResponse,
        steps: result.steps,
        finishReason: result.finishReason,
      }
      this.afterTurn(sessionId, text, outcome)
      return outcome
    } catch (error) {
      if (isAborted()) {
        return { reply: '', steps: 0, finishReason: 'cancelled' }
      }
      if (error instanceof SessionBusyError) {
        return { reply: '', steps: 0, finishReason: 'busy' }
      }
      emit?.('error')
      throw error
    } finally {
      this.activeRuns -= 1
      this.emitters.delete(sessionId)
      emit?.('idle')
    }
  }

  /** Starts a fresh conversation; the old session file and the long-term memory stay. */
  newSession(): string {
    const stamp = new Date().toISOString().replace(/[-:TZ.]/gu, '').slice(0, 14)
    this.defaultSessionId = `desktop-${stamp}-${randomBytes(2).toString('hex')}`
    return this.defaultSessionId
  }

  memoryPath(): string {
    return join(this.sessionsDir, '..', 'memory.json')
  }

  /** Resolves once every queued background memory update has settled. */
  async flushMemory(): Promise<void> {
    await this.longTerm.flush()
  }

  /**
   * Deletes every conversation and the long-term memory. Refused while a chat is
   * running: an in-flight append would otherwise rebuild the file just deleted.
   */
  async clearMemory(): Promise<boolean> {
    if (this.activeRuns > 0) return false
    await this.flushMemory()
    for (const name of await readdir(this.sessionsDir).catch(() => [] as string[])) {
      await rm(join(this.sessionsDir, name), { force: true }).catch(() => {})
    }
    for (const sessionId of this.knownSessions) this.windowStore?.forget(sessionId)
    this.knownSessions.clear()
    await this.longTerm.clear()
    this.defaultSessionId = 'desktop'
    return true
  }

  /** What the pet does after a turn, off the critical path. */
  private afterTurn(sessionId: string, text: string, outcome: ChatResult): void {
    if (!this.memory.enabled) return
    if (sessionId === OBSERVER_SESSION) {
      void trimSessionFile(this.sessionsDir, sessionId, this.memory.observerTurns)
      return
    }
    if (outcome.finishReason !== 'completed') return
    if (this.memory.longTerm) void this.longTerm.remember(text, outcome.reply)
  }

  /**
   * The official uploader tools come from a live MCP server, so they can only be
   * registered once it has started. A failure here must not block search, so the
   * promise is dropped and retried on the next chat.
   */
  private ensureMediaTools(): Promise<void> {
    if (this.media === undefined) return Promise.resolve()
    if (this.mediaReady !== undefined) return this.mediaReady
    this.mediaReady = registerMediaTools(this.tools, this.media).catch(error => {
      this.mediaReady = undefined
      throw error
    })
    return this.mediaReady
  }

  /** Sends the observer's reads to the store that never summarises. */
  private routingStore(): SessionStore {
    const user = this.windowStore
    const observer = this.observerStore
    if (user === undefined || observer === undefined) throw new Error('memory stores are not built')
    return {
      load: sessionId => (sessionId === OBSERVER_SESSION ? observer : user).load(sessionId),
      append: (sessionId, messages) => (sessionId === OBSERVER_SESSION ? observer : user).append(sessionId, messages),
    }
  }

  private decorate(inner: SessionStore): SessionStore {
    return {
      load: sessionId => inner.load(sessionId),
      append: async (sessionId, messages) => {
        await inner.append(sessionId, messages)
        const notify = this.emitters.get(sessionId)
        if (notify === undefined) return
        for (const message of messages) notify(message)
      },
    }
  }
}

/** A renderer callback must never be able to abort the agent run. */
function guard(emit: (state: PetState) => void): (message: ChatMessage) => void {
  return message => {
    const state = stateOf(message)
    if (state === undefined) return
    try {
      emit(state)
    } catch {
      // A broken UI listener is not a reason to fail the conversation.
    }
  }
}

function stateOf(message: ChatMessage): PetState | undefined {
  if (message.role === 'tool') return 'tool'
  if (message.role !== 'assistant') return undefined
  return message.toolCalls === undefined || message.toolCalls.length === 0 ? 'speaking' : 'tool'
}
