import { mkdir, writeFile } from 'node:fs/promises'

// The package root is "type": "module", so the CJS build needs its own marker.
await mkdir('dist-cjs', { recursive: true })
await writeFile('dist-cjs/package.json', JSON.stringify({ type: 'commonjs' }, null, 2) + '\n', 'utf8')
console.log('wrote dist-cjs/package.json')
