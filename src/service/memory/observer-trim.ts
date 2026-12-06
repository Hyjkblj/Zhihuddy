import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isChatMessage, type ChatMessage } from '../../core/llm/types.js'
import { sessionFilePath } from './paths.js'

/**
 * Rewrites a session file to its last `turns` turns, where a turn is a user
 * message and everything that followed it until the next one. The rewrite goes
 * through a temporary file and a rename, so a crash mid-write cannot leave a
 * half-written session behind. Never throws: a file that cannot be trimmed just
 * keeps growing, which is what it did before.
 */
export async function trimSessionFile(dir: string, sessionId: string, turns: number): Promise<void> {
  const path = sessionFilePath(dir, sessionId)
  const temporary = `${path}.tmp`
  try {
    const messages = parse(await readFile(path, 'utf8'))
    const kept = lastTurns(messages, turns)
    if (kept.length === messages.length) return
    await writeFile(temporary, `${kept.map(message => JSON.stringify(message)).join('\n')}\n`, 'utf8')
    await rename(temporary, path)
  } catch {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

/** A line that is not a message is dropped rather than failing the whole trim. */
function parse(text: string): ChatMessage[] {
  const messages: ChatMessage[] = []
  for (const line of text.split(/\r?\n/u)) {
    if (line.length === 0) continue
    try {
      const parsed: unknown = JSON.parse(line)
      if (isChatMessage(parsed)) messages.push(parsed)
    } catch {
      // Skip the broken line; the rest of the session is still worth keeping.
    }
  }
  return messages
}

function lastTurns(messages: readonly ChatMessage[], turns: number): ChatMessage[] {
  const starts: number[] = []
  for (let i = 0; i < messages.length; i += 1) {
    if (messages[i]?.role === 'user') starts.push(i)
  }
  if (starts.length <= turns) return [...messages]
  return messages.slice(starts[starts.length - turns] ?? 0)
}
