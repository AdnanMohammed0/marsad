import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { all, base, ended, finish, get, hits, hunt, listen, models, req, row, stopHunt, until, type Step } from './harness.ts'

const { setMode } = await import('../lib/engine.ts')
const { sendsSignIn } = await import('../lib/accounts.ts')
const turbo = { approval_mode: 'turbo' as const }
const tools = (m: any[]) => m.filter((x) => x.role === 'tool').map((x) => String(x.content))
const form = (path: string, f: Record<string, string>) => req(base + path, 'POST', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() })
const asked = (id: number) => all('SELECT * FROM approvals WHERE hunt_id = ?', id).length
const pending = (id: number) => get<any>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, id)

test('Turbo changes data and makes accounts without asking, although the program option is off', async () => {
  const { id, seen } = await hunt([
    { calls: [['new_account', { label: 'x' }], req(base + '/api/profile', 'POST', { body: '{}' })] },
    (m) => { const a = JSON.parse(tools(m)[0].split('\n')[0]); return { calls: [form('/register', { username: a.username, email: a.email, password: a.password })] } },
    { calls: [['ask_researcher', { question: 'x' }]] },
    finish,
  ], turbo)
  await ended(id)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  assert.deepEqual(hits, ['POST /api/profile', 'POST /register'])
  assert.equal(asked(id), 0)
  assert.match(tools(seen.at(-1).messages).at(-1)!, /Unknown tool/)
  assert.match(seen[0].messages[0].content, /only check on what they change/)
})

test('Turbo keeps the scope, the forbidden headers and the request limit', async () => {
  const { id } = await hunt([
    { calls: [req(base + '/admin/delete', 'POST', { body: 'x' }), req('http://other.example.com/', 'DELETE'), req(base + '/', 'GET', { headers: { 'X-Original-URL': '/admin' } })] },
    { calls: Array.from({ length: 3 }, () => req(base + '/api/profile', 'POST', { body: '{}' })) }, finish,
  ], { ...turbo, max_requests: 2 })
  await ended(id)
  assert.equal(row(id).blocked, 3)
  assert.equal(hits.length, 2)
  assert.match(row(id).reason!, /Limit of 2 requests/)
})

test('Turbo cannot guess passwords', async () => {
  const guess = (i: number) => form('/login', { username: 'bob', password: 'p' + i })
  const { id, seen } = await hunt([
    { calls: [['http_batch', { method: 'POST', url: base + '/login', body: 'username=bob&password={{value}}', values: ['a', 'b'], purpose: 'x' }]] },
    { calls: Array.from({ length: 32 }, (_, i) => guess(i)) }, finish,
  ], turbo)
  await ended(id)
  assert.match(tools(seen[1].messages)[0], /password guessing/)
  assert.equal(hits.filter((h) => h === 'POST /login').length, 30)
  assert.equal(row(id).blocked, 2)
})

test('a batch may open sign-in pages, but not send credentials', async () => {
  const { id, seen } = await hunt([{ calls: [['http_batch', { method: 'GET', url: base + '/{{value}}', values: ['register', 'login'], purpose: 'x' }]] }, finish])
  await ended(id)
  assert.equal(tools(seen.at(-1).messages)[0].match(/status 200/g)?.length, 2)
  const r = (url: string, method = 'GET', headers = {}) => sendsSignIn({ method: method as 'GET', url, headers })
  assert.ok(r('https://x.test/login?password=a') && r('https://x.test/login', 'POST') && r('https://x.test/', 'GET', { Authorization: 'Basic eA==' }))
  assert.ok(!r('https://x.test/login') && !r('https://x.test/orders?user=1'))
})

test('Turbo can be switched during a hunt, both ways', async () => {
  const post: Step = { calls: [req(base + '/api/profile', 'POST', { body: '{}' })] }
  const { id, seen } = await hunt([post, { ...post, delayMs: 200 }, { ...post, delayMs: 300 }, finish])
  await until('approval', () => !!pending(id))
  setMode(id, 'turbo')
  await until('second request', () => hits.length === 2)
  setMode(id, 'writes')
  await until('approval again', () => !!pending(id))
  assert.equal(hits.length, 2)
  assert.match(JSON.stringify(seen.at(-1).messages), /turned Turbo on/)
  stopHunt(id)
  await ended(id)
})

test('HEAD answers count even when the server sends a body with them', async () => {
  const rude = net.createServer((c) => { c.on('error', () => {}); c.on('data', () => c.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 5\r\n\r\nhello')) })
  models.push(Object.assign(rude, { closeAllConnections() {} }) as unknown as http.Server)
  const at = `http://127.0.0.1:${await listen(rude as unknown as http.Server)}`
  const { id } = await hunt([{ calls: [req(at + '/', 'HEAD')] }, finish], {}, { in_scope: `${base}\n${at}` })
  await ended(id)
  assert.equal(get<any>('SELECT status FROM http_log WHERE hunt_id = ?', id).status, 401)
})
