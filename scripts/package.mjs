import { readFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
const manifest = JSON.parse(readFileSync('dist/sage-manifest.json', 'utf8'))
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
if (version !== manifest.version) throw new Error('Manifest version mismatch')
mkdirSync('artifacts', { recursive: true })
const path = '../artifacts/Streamkeeper-' + version + '.zip'
const files = ['sage-manifest.json', ...manifest.files.map((f) => f.path)]
// Create a fresh archive so that old content-hashed bundles never survive a rebuild.
const output = execFileSync('zip', ['-Xq', '-', ...files], { cwd: 'dist', maxBuffer: 52_428_800 })
const { writeFileSync } = await import('node:fs')
writeFileSync('dist/' + path, output)
console.log(path.slice(3), createHash('sha256').update(output).digest('hex'))
