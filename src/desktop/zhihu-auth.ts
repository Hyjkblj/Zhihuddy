import { spawn } from 'node:child_process'
import { join } from 'node:path'

export interface AuthResult {
  ok: boolean
  /** Masked secret as reported by the cli, e.g. "e963...6a10". */
  masked?: string | undefined
  /** True when the cli reports the stored credential verifies online. */
  verified?: boolean | undefined
  error?: string | undefined
}

export interface AuthStatus {
  /** Whether a credential is stored at all. */
  configured: boolean
  masked?: string | undefined
  verified?: boolean | undefined
  error?: string | undefined
}

/** The cli's own JSON shape; both envelopes are handled because it uses both. */
interface CliEnvelope {
  ok?: boolean
  Code?: number
  Message?: string
  error?: string
  masked?: string
  source?: string
  verification?: string
}

function binaryPath(homeDir: string): string {
  return join(homeDir, 'current', process.platform === 'win32' ? 'zhihu-cli.exe' : 'zhihu-cli')
}

interface RunOptions {
  /** Written to the child's stdin and closed, so the secret never appears in argv. */
  stdin?: string
  timeoutMs?: number
}

function run(homeDir: string, args: string[], options: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath(homeDir), args, {
      env: { ...process.env, ZHIHU_CLI_HOME: homeDir },
      windowsHide: true,
    })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('zhihu-cli timed out'))
    }, options.timeoutMs ?? 30000)

    child.stdout.on('data', chunk => { out += String(chunk) })
    child.stderr.on('data', chunk => { err += String(chunk) })
    child.on('error', error => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', () => {
      clearTimeout(timer)
      // The cli prints JSON even on failure, so stdout is preferred over stderr.
      resolve(out.trim() === '' ? err.trim() : out.trim())
    })

    if (options.stdin !== undefined) {
      child.stdin.write(options.stdin)
    }
    child.stdin.end()
  })
}

function parse(text: string): CliEnvelope {
  try {
    return JSON.parse(text) as CliEnvelope
  } catch {
    return { error: text === '' ? 'no output from zhihu-cli' : text.slice(0, 200) }
  }
}

/**
 * Stores an Access Secret. The secret goes in through stdin rather than argv so
 * it never shows up in the process list or in a crash dump of the command line.
 */
export async function setAccessSecret(homeDir: string, secret: string): Promise<AuthResult> {
  const trimmed = secret.trim()
  if (trimmed === '') return { ok: false, error: 'Access Secret 不能为空' }
  try {
    const raw = parse(await run(homeDir, ['auth', 'set', '--secret-stdin'], { stdin: trimmed }))
    const failed = raw.ok === false || (raw.Code !== undefined && raw.Code !== 0)
    if (failed) {
      return { ok: false, error: raw.error ?? raw.Message ?? 'Access Secret 无效' }
    }
    return { ok: true, masked: raw.masked, verified: raw.verification === 'valid' }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Reads whether a credential is stored, without revealing it. */
export async function readAuthStatus(homeDir: string): Promise<AuthStatus> {
  try {
    const raw = parse(await run(homeDir, ['auth', 'status', '--verify']))
    if (raw.ok === false) return { configured: false, error: raw.error ?? raw.Message }
    return {
      configured: raw.source !== undefined && raw.source !== 'none',
      masked: raw.masked,
      verified: raw.verification === 'valid',
    }
  } catch (error) {
    return { configured: false, error: error instanceof Error ? error.message : String(error) }
  }
}
