import test from 'node:test'
import assert from 'node:assert/strict'
import './harness.ts'
import type { HttpLog } from '../lib/types.ts'

const { evidenceHtml, evidenceImage } = await import('../lib/evidence.ts')
const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJl'
const log = (over: Partial<HttpLog> = {}): HttpLog => ({
  id: 7, hunt_id: 1, method: 'POST', url: 'https://x.test/api?access_token=abcSECRET1&q=1', status: 200, duration_ms: 1, error: null, source: 'agent', auto: 0, created_at: '2026-12-25T10:00:00.000Z',
  req_headers: JSON.stringify({ Cookie: `token=${jwt}; a=shortSECRET2`, Authorization: 'Bearer longlongSECRET3', 'X-CSRF-Token': 'SECRET4', Accept: 'application/json' }),
  req_body: '{"user":"bob","password":"SECRET5","note":"my hunter2! here"}',
  res_headers: JSON.stringify({ 'content-type': 'application/json', 'set-cookie': 'SECRET6', 'x-odd': 'SECRET7' }),
  res_body: JSON.stringify({ jwt, nested: { refresh_token: 'SECRET8' }, html: '<img src=x onerror=alert(1)>', name: 'Alice' }), ...over,
})

test('secrets are hidden and equal ones can be recognised', () => {
  const html = evidenceHtml(log(), ['hunter2!'])
  assert.doesNotMatch(html, /SECRET\d|eyJ|hunter2/)
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /Alice/)
  assert.match(html, /user&quot;:|&quot;user&quot;: &quot;bob/)
  const print = (h: string) => /token=\[redacted, sha256 (\w{12})\]/.exec(h)?.[1]
  assert.ok(print(html))
  assert.equal(print(html), print(evidenceHtml(log({ id: 8 }), [])))
  assert.notEqual(print(html), print(evidenceHtml(log({ req_headers: JSON.stringify({ cookie: 'token=0123456789abcdefghij' }) }), [])))
})

test('form bodies, long bodies and failed requests', () => {
  const multipart = '--b\r\nContent-Disposition: form-data; name="password"\r\n\r\nSECRET1\r\n--b--'
  assert.doesNotMatch(evidenceHtml(log({ req_body: multipart }), []), /name=&quot;password&quot;[\s\S]*SECRET1/)
  assert.doesNotMatch(evidenceHtml(log({ req_body: 'user=a&password=SECRET1&b=2' }), []), /SECRET1/)
  assert.match(evidenceHtml(log({ res_body: 'x'.repeat(5000) }), []), /2,400 more characters/)
  assert.doesNotMatch(evidenceHtml(log({ res_body: 'x'.repeat(2580) + jwt }), []), /eyJ/)
  assert.match(evidenceHtml(log({ status: null, res_body: null, res_headers: null, error: 'timeout' }), []), /Response failed[\s\S]*timeout/)
})

test('an image is made', async () => {
  const png = await evidenceImage(log(), 1)
  assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47])
})
