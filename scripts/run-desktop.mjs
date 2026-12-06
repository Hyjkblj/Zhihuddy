import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The DSH workspace carries a sandbox ACL (deny-delete-child plus a low integrity
 * label) that makes Chromium abort with STATUS_BREAKPOINT when electron.exe runs
 * from inside it. The runtime therefore lives outside the workspace; the app code
 * stays here and is loaded by that external binary.
 */
const candidates = [
  process.env.ZHI_HUDDY_ELECTRON,
  'D:/zhi-huddy-tools/electron/electron.exe',
  join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
].filter(Boolean)

const exe = candidates.find(candidate => existsSync(candidate))
if (exe === undefined) {
  console.error('[zhi-huddy] 找不到 Electron 可执行文件。')
  console.error('  设置 ZHI_HUDDY_ELECTRON 指向 electron.exe，')
  console.error('  或把 Electron 运行时放到 D:\\zhi-huddy-tools\\electron\\。')
  process.exit(1)
}

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

console.log('[zhi-huddy] electron:', exe)
const child = spawn(exe, ['.'], { cwd: root, env, stdio: 'inherit' })
child.on('exit', code => { process.exit(code ?? 0) })
child.on('error', error => {
  console.error('[zhi-huddy] 启动失败:', error.message)
  process.exit(1)
})
