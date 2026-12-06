import { createHash } from 'node:crypto'
import { join } from 'node:path'

/**
 * The session file `JsonlSessionStore` writes for an id. Hashed the same way, so
 * the memory code and the store always agree on which file belongs to a session.
 */
export function sessionFilePath(dir: string, sessionId: string): string {
  return join(dir, `${createHash('sha256').update(sessionId).digest('hex')}.jsonl`)
}

/** Where the summary of the messages already folded away is kept. */
export function sidecarPath(dir: string, sessionId: string): string {
  return sessionFilePath(dir, sessionId).replace(/\.jsonl$/u, '.summary.json')
}
