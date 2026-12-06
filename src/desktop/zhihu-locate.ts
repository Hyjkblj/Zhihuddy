import { existsSync } from 'node:fs'
import { join } from 'node:path'

export interface LocateInput {
  /** Explicit path from config.json or the environment. */
  configured?: string | undefined
  /** Directory holding the executable. */
  appPath: string
  /** Per-user data directory. */
  userData: string
  /** Injectable for tests. */
  exists?: (path: string) => boolean
}

/** Where a release drops the binary: `<home>/current/zhihu-cli.exe`. */
const NESTED = ['current', 'zhihu-cli.exe']
/** Where a hand-unpacked copy sits. */
const FLAT = ['zhihu-cli.exe']

function looksLikeHome(home: string, exists: (path: string) => boolean): boolean {
  return exists(join(home, ...NESTED)) || exists(join(home, ...FLAT))
}

/**
 * Finds the zhihu-cli home directory. An explicit setting always wins; otherwise
 * the usual install locations are probed so a fresh package works without setup.
 * Returns undefined when nothing usable is present.
 */
export function locateZhihuCli(input: LocateInput): string | undefined {
  const exists = input.exists ?? existsSync

  if (input.configured !== undefined && input.configured !== '') {
    return looksLikeHome(input.configured, exists) ? input.configured : undefined
  }

  const candidates = [
    join(input.appPath, '.zhihu-cli'),
    join(input.appPath, '..', '.zhihu-cli'),
    // electron-builder drops extraResources here; a portable build unpacks the
    // whole app into a temp directory and relies on this path.
    join(input.appPath, 'resources', '.zhihu-cli'),
    join(input.userData, '.zhihu-cli'),
  ]
  for (const candidate of candidates) {
    if (looksLikeHome(candidate, exists)) return candidate
  }
  return undefined
}
