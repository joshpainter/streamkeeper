import test from 'node:test'
import assert from 'node:assert/strict'
import { issueUrl, newerRelease, version } from '../src/project'

test('reports go to the public project with actionable, limited context', () => {
  const make = (message: string) => new URL(issueUrl('Claim payment', true, message))
  const report = make('The receiving node has not reached the claim time yet. Wait for a new block.')
  assert.equal(report.origin + report.pathname, 'https://github.com/joshpainter/streamkeeper/issues/new')
  assert.deepEqual([...report.searchParams.keys()], ['title', 'body'])
  assert.equal(report.searchParams.get('title'), '[Claim payment] ASSERT_SECONDS_ABSOLUTE_FAILED')
  const body = report.searchParams.get('body')!
  assert.ok(body.includes('Streamkeeper v' + version))
  assert.match(body, /public/)
  assert.match(body, /Sage/)
  assert.match(body, /Steps to reproduce/)
  assert.ok(Buffer.byteLength(report.href) <= 2048)
  assert.match(
    make('Coinset returned HTTP 503. Try refreshing later.').searchParams.get('body')!,
    /Coinset HTTP 503/,
  )
})

test('report drafts omit raw user, RPC, and wallet input even when an error is recognized', () => {
  const privateText = 'Alice’s grant &assignees=test https://example.org/#private ' + 'a'.repeat(5000)
  for (const prefix of [
    '',
    'ASSERT_SECONDS_ABSOLUTE_FAILED ',
    'Item 1. Invalid stream ID. ',
    'Coinset returned HTTP 429. ',
  ]) {
    const report = new URL(issueUrl('Import streams', false, prefix + privateText))
    assert.equal(report.href, issueUrl('Import streams', false, prefix + 'something else'))
    assert.equal(report.searchParams.size, 2)
    assert.ok(report.searchParams.get('body')!.includes('Browser preview'))
    assert.ok(Buffer.byteLength(report.href) <= 2048)
  }
})

test('only announce strictly newer stable releases of Streamkeeper', () => {
  const update = (version: unknown) => newerRelease({ name: 'Streamkeeper', version }, '1.2.9')
  for (const release of ['1.2.10', '1.10.0', '2.0.0']) assert.equal(update(release), release)
  for (const v of [
    '0.9.99',
    '1.2.9',
    '1.2.8',
    '1.1.20',
    '2.0.0-beta.1',
    '2.0.0+dev',
    '2.0',
    '2.01.1',
    '9.9.9\n',
    '9.9.9 &message',
    'v2.0.0',
    2,
    {},
    null,
  ]) {
    assert.equal(update(v), undefined)
  }
  assert.equal(newerRelease({ name: 'Another app', version: '2.0.0' }), undefined)
  assert.equal(newerRelease(null), undefined)
})
