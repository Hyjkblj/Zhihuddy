import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { ChatMessage } from '../../core/llm/types.js'
import { sidecarPath } from './paths.js'

/**
 * What the conversation looked like before the window cut it off.
 * `coveredCount` is how many leading messages of the session file the summary
 * stands for; everything after it is still sent or waiting to be summarised.
 */
export interface SummarySidecar {
  coveredCount: number
  summary: string
  updatedAt: number
}

const EMPTY: SummarySidecar = { coveredCount: 0, summary: '', updatedAt: 0 }

/** A tool result can be kilobytes of JSON; twenty of them would swamp the summariser. */
const TOOL_CONTENT_LIMIT = 2000

const INSTRUCTION = '把下面的对话压缩成一段摘要，供以后接着聊时参考。'
  + '只记事实和结论，不记寒暄和过程；不超过 200 字；用中文。'

/** Never throws: an unreadable sidecar means nothing has been summarised yet. */
export async function readSidecar(dir: string, sessionId: string): Promise<SummarySidecar> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(sidecarPath(dir, sessionId), 'utf8'))
  } catch {
    return { ...EMPTY }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ...EMPTY }

  const raw = parsed as Record<string, unknown>
  const coveredCount = raw.coveredCount
  const updatedAt = raw.updatedAt
  return {
    coveredCount: typeof coveredCount === 'number' && Number.isInteger(coveredCount) && coveredCount >= 0
      ? coveredCount
      : 0,
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    updatedAt: typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : 0,
  }
}

/** Never throws: losing a summary only costs the next request a little context. */
export async function writeSidecar(dir: string, sessionId: string, side: SummarySidecar): Promise<void> {
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(sidecarPath(dir, sessionId), `${JSON.stringify(side, null, 2)}\n`, 'utf8')
  } catch {
    // A read-only profile must not break the conversation.
  }
}

/** Copies the messages with long tool results cut down; the originals are untouched. */
export function trimForSummary(messages: readonly ChatMessage[]): ChatMessage[] {
  return messages.map(message =>
    message.role === 'tool' && message.content.length > TOOL_CONTENT_LIMIT
      ? { ...message, content: message.content.slice(0, TOOL_CONTENT_LIMIT) }
      : message)
}

/** The request that turns a pile of old messages into a summary, carrying any older summary forward. */
export function buildSummaryRequest(previous: string, messages: readonly ChatMessage[]): ChatMessage[] {
  const head: ChatMessage[] = [{ role: 'system', content: INSTRUCTION }]
  if (previous.trim().length > 0) {
    head.push({ role: 'user', content: `旧摘要：\n${previous}` })
  }
  return [...head, ...trimForSummary(messages)]
}
