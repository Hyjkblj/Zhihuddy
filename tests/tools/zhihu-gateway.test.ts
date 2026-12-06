import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import { ZhihuCliGateway } from '../../src/tools/zhihu/gateway.js'

function runner(stdout: string, code: number | null = 0, stderr = '') {
  return vi.fn(async () => ({ stdout, stderr, code }))
}

describe('ZhihuCliGateway', () => {
  it('appends the timeout flag and unwraps a successful envelope', async () => {
    const run = runner(JSON.stringify({ ok: true, data: { items: [1, 2] } }))
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    await expect(gateway.call(['hot', '--limit=3'])).resolves.toEqual({ ok: true, data: { items: [1, 2] } })
    expect(run).toHaveBeenCalledWith(['hot', '--limit=3', '--timeout', '30s'], expect.anything())
  })

  it('unwraps the PascalCase envelope used by open-platform commands', async () => {
    const run = runner(JSON.stringify({ Code: 0, Message: 'success', Data: { Total: 1, Items: [{ Title: 'x' }] } }))
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    await expect(gateway.call(['hot'])).resolves.toEqual({ ok: true, data: { Total: 1, Items: [{ Title: 'x' }] } })
  })

  it('maps a non-zero Code to a structured error even when the process exits 0', async () => {
    const run = runner(JSON.stringify({ Code: 30002, Message: 'quota exceeded', Data: null }), 0)
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    await expect(gateway.call(['hot'])).resolves.toEqual({
      ok: false,
      error: { code: 'CLI_CODE_30002', message: 'quota exceeded' },
    })
  })

  it('coerces a string status code instead of reporting success', async () => {
    const run = runner(JSON.stringify({ Code: '4001', Message: 'bad request' }))
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    await expect(gateway.call(['hot'])).resolves.toEqual({
      ok: false,
      error: { code: 'CLI_CODE_4001', message: 'bad request' },
    })
  })

  it('reports an unparseable status code as an error rather than success', async () => {
    const run = runner(JSON.stringify({ Code: 'not-a-number', Message: 'weird' }))
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    const result = await gateway.call(['hot'])
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('unreachable')
    expect(result.error.code).toBe('CLI_BAD_CODE')
  })

  it('treats an error-shaped payload without a status code as an error', async () => {
    const run = runner(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'no access secret' } }))
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    await expect(gateway.call(['hot'])).resolves.toEqual({
      ok: false,
      error: { code: 'UNAUTHENTICATED', message: 'no access secret' },
    })
  })

  it('maps an ok:false envelope to a structured error instead of throwing', async () => {
    const run = runner(JSON.stringify({ ok: false, error: { code: 'INVALID_ARGUMENT', message: 'bad query' } }), 2)
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    await expect(gateway.call(['hot'])).resolves.toEqual({
      ok: false,
      error: { code: 'INVALID_ARGUMENT', message: 'bad query' },
    })
  })

  it('distinguishes a bad-output exit from a kill and a plain failure', async () => {
    const badOutput = await new ZhihuCliGateway({ runner: runner('boom', 0), cliPath: 'x.exe' }).call(['hot'])
    const killed = await new ZhihuCliGateway({ runner: runner('', null), cliPath: 'x.exe' }).call(['hot'])
    const failed = await new ZhihuCliGateway({ runner: runner('boom', 3, 'fatal: no auth'), cliPath: 'x.exe' }).call(['hot'])

    expect(badOutput.ok).toBe(false)
    expect(killed.ok).toBe(false)
    expect(failed.ok).toBe(false)
    if (badOutput.ok || killed.ok || failed.ok) throw new Error('unreachable')
    expect(badOutput.error.code).toBe('CLI_BAD_OUTPUT')
    expect(killed.error.code).toBe('CLI_KILLED')
    expect(failed.error.code).toBe('CLI_EXIT_3')
    expect(failed.error.message).toContain('fatal: no auth')
  })

  it('redacts token-like runs from stderr before it reaches the model', async () => {
    const secret = 'A'.repeat(40)
    const run = runner('boom', 3, `auth failed for ${secret}`)
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'x.exe' })

    const result = await gateway.call(['hot'])
    if (result.ok) throw new Error('unreachable')
    expect(result.error.message).not.toContain(secret)
    expect(result.error.message).toContain('[redacted]')
  })

  it('keeps the serialized tool message inside the byte budget and marks the cut', async () => {
    const run = runner(JSON.stringify({ ok: true, data: { blob: 'x'.repeat(20000) } }))
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe', maxResultBytes: 1000 })

    const result = await gateway.call(['hot'])
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('unreachable')
    expect(result.truncated).toBe(true)
    expect(result.note).toMatch(/截断/u)
    expect(typeof result.data).toBe('string')
    expect((result.data as string)).toContain('…[truncated]')
    expect(Buffer.byteLength(JSON.stringify(result), 'utf8')).toBeLessThanOrEqual(1000)
  })

  it('reports a cancelled run as CLI_ABORTED instead of a spawn failure', async () => {
    const controller = new AbortController()
    const run = vi.fn(async () => {
      controller.abort()
      throw new Error('The operation was aborted')
    })
    const gateway = new ZhihuCliGateway({ runner: run, cliPath: 'zhihu-cli.exe' })

    await expect(gateway.call(['hot'], { signal: controller.signal })).resolves.toEqual({
      ok: false,
      error: { code: 'CLI_ABORTED', message: 'zhihu-cli call was cancelled' },
    })
  })

  it('fails fast when the binary is missing and does not leak the path to the model', async () => {
    const gateway = new ZhihuCliGateway({ homeDir: join(tmpdir(), 'zhihu-cli-absent-home') })

    const result = await gateway.call(['hot'])
    if (result.ok) throw new Error('unreachable')
    expect(result.error.code).toBe('CLI_NOT_FOUND')
    expect(result.error.message).not.toContain('absent-home')
  })

  it('refuses to construct without a resolvable binary path', () => {
    expect(() => new ZhihuCliGateway({})).toThrow(/ZHIHU_CLI_HOME|cliPath|homeDir/u)
  })
})
