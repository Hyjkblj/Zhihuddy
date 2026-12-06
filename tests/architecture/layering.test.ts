import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const CORE_DIR = fileURLToPath(new URL('../../src/core/', import.meta.url))

async function listTypeScript(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await listTypeScript(full))
    else if (entry.name.endsWith('.ts')) files.push(full)
  }
  return files
}

/** Collect every module specifier, including dynamic import() and require(). */
function specifiersOf(source: string): string[] {
  const patterns = [
    /(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/gu,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  ]
  const found: string[] = []
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (match[1] !== undefined) found.push(match[1])
    }
  }
  return found
}

describe('architecture', () => {
  it('keeps src/core free of imports that escape the core subtree', async () => {
    const violations: string[] = []
    for (const file of await listTypeScript(CORE_DIR)) {
      const source = await readFile(file, 'utf8')
      for (const specifier of specifiersOf(source)) {
        if (specifier.startsWith('node:')) continue
        const isRelative = specifier.startsWith('./') || specifier.startsWith('../')
        // A bare specifier such as 'lodash' would smuggle a third-party dependency into the frozen core.
        if (!isRelative) {
          violations.push(`${relative(CORE_DIR, file)} -> ${specifier} (bare package)`)
          continue
        }
        if (specifier.startsWith('../..')) {
          violations.push(`${relative(CORE_DIR, file)} -> ${specifier} (escapes core)`)
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('detects the escapes it claims to detect', async () => {
    const escaped = specifiersOf("import x from '../../tools/zhihu/tools.js'")
    const bare = specifiersOf("import lodash from 'lodash'")
    const dynamic = specifiersOf("const m = await import('../../service/x.js')")

    expect(escaped).toEqual(['../../tools/zhihu/tools.js'])
    expect(bare).toEqual(['lodash'])
    expect(dynamic).toEqual(['../../service/x.js'])
  })
})
