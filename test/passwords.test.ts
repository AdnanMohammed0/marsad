import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { all, ended, finish, hunt, listen, models, req, row } from './harness.ts'

const { addAccount, hider } = await import('../lib/accounts.ts')
const { emit } = await import('../lib/engine.ts')
const PASSWORD = '#Lab "pass"&word!(7)'

test('a saved password is sent in a request but never stored', async () => {
  const got: string[] = []
  const site = http.createServer((q, r) => {
    let body = ''
    q.on('data', (c) => (body += c)).on('end', () => { if (q.method === 'POST') got.push(body); r.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}') })
  })
  models.push(site)
  const at = `http://127.0.0.1:${await listen(site)}`
  const form = new URLSearchParams({ username: 'ann', password: PASSWORD }).toString()
  const post = (body: string, type: string) => ['http_request', { ...(req(at + '/login')[1] as object), method: 'POST', headers: { 'content-type': type }, body }] as [string, unknown]
  const { id, program_id } = await hunt([
    { calls: [post(form, 'application/x-www-form-urlencoded'), post(JSON.stringify({ username: 'ann', password: PASSWORD }), 'application/json')] },
    finish,
  ], { approval_mode: 'turbo', target: at + '/' }, { in_scope: at, accounts_allowed: 1 })
  addAccount(program_id, { label: 'A', username: 'ann', email: '', password: PASSWORD }, null)
  await ended(id)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  // The real server received the true password.
  assert.equal(new URLSearchParams(got[0]).get('password'), PASSWORD)
  assert.equal(JSON.parse(got[1]).password, PASSWORD)
  // Nothing stored holds it, in any form.
  emit(id, 'browser', { action: 'type', detail: PASSWORD })
  const stored = JSON.stringify([all('SELECT * FROM events'), all('SELECT * FROM http_log'), all('SELECT * FROM approvals')])
  assert.doesNotMatch(stored, /#Lab|%23Lab|word!\(7\)/)
  assert.deepEqual(all<any>("SELECT req_body FROM http_log WHERE method = 'POST' ORDER BY id").map((r) => r.req_body),
    ['username=ann&password=[redacted password]', '{"username":"ann","password":"[redacted password]"}'])
  assert.equal(JSON.parse(all<any>(`SELECT data FROM events WHERE type = 'browser'`).at(-1).data).detail, '[redacted password]')
})

test('other programs and short passwords are left alone', () => {
  addAccount(991, { label: 'A', username: 'x', email: '', password: 'open' }, null)
  addAccount(991, { label: 'B', username: 'y', email: '', password: 'long-secret' }, null)
  assert.deepEqual(hider(991)({ action: 'open', n: 1, list: ['a long-secret b', null] }), { action: 'open', n: 1, list: ['a [redacted password] b', null] })
  assert.equal(hider(992)('long-secret'), 'long-secret')
})
