import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vitest/config'

const root = dirname(fileURLToPath(import.meta.url))

/**
 * Sources import each other as './x.js' (NodeNext), but stale compiled .js
 * files sit next to some of them, and an extension-less lookup would resolve to
 * those instead of the .ts that changed. Redirect a .js import inside src/ to its
 * .ts sibling when one exists; everything else is left alone.
 */
function preferTypeScript(): Plugin {
  return {
    name: 'prefer-typescript',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.endsWith('.js') || !source.startsWith('.')) return null
      const candidate = resolve(dirname(importer), source)
      if (!candidate.startsWith(resolve(root, 'src'))) return null
      const typescript = candidate.slice(0, -3) + '.ts'
      return existsSync(typescript) ? typescript : null
    },
  }
}

export default defineConfig({
  plugins: [preferTypeScript()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
})
