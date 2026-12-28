import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
const site = new URL('https://joshpainter.github.io/streamkeeper/')
async function get(path) {
  const url = new URL(path, site)
  assert.ok(url.href.startsWith(site.href))
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
  assert.equal(response.status, 200, path)
  return Buffer.from(await response.arrayBuffer())
}
const manifest = JSON.parse((await get('sage-manifest.json')).toString('utf8'))
const expected = JSON.parse(readFileSync('sage-manifest.json', 'utf8'))
for (const key of Object.keys(expected))
  if (key !== 'files') assert.deepEqual(manifest[key], expected[key])
assert(manifest.files.some((file) => file.path === manifest.entry))
assert(manifest.files.some((file) => file.path === manifest.icon))
for (const { path, size, sha256 } of manifest.files) {
  const body = await get(path)
  assert.equal(body.length, size, path)
  assert.equal(createHash('sha256').update(body).digest('hex'), sha256, path)
}
console.log('Verified', manifest.name, manifest.version, manifest.files.length, 'files at', site.href)
