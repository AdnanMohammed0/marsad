import test from 'node:test'
import assert from 'node:assert/strict'
import { all, base, decide, ended, finish, get, hits, hunt, req, requestIds, row, run, steerHunt, stopAll, stopHunt, until, type Step } from './harness.ts'

const { seal, open } = await import('../lib/secrets.ts')

test('full hunt: requests, evidence-backed finding, summary', async () => {
  const { id, seen } = await hunt([
    { calls: [req(base + '/api/orders/2')] },
    (m) => ({ calls: [['record_finding', { title: 'IDOR', cvss: 6.5, weakness: 'CWE-639', endpoint: 'x', description: 'd', impact: 'i', reproduction: 'r', evidence_request_ids: requestIds(m) }]] }),
    finish,
  ])
  await ended(id)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  assert.equal(row(id).summary, 'done')
  assert.match(get<any>('SELECT * FROM http_log WHERE hunt_id = ?', id).req_headers, /X-Researcher/)
  assert.deepEqual(hits, ['GET /api/orders/2'])
  assert.equal(get<any>('SELECT * FROM findings WHERE hunt_id = ?', id).severity, 'medium')
  assert.match(seen[1].messages.at(-1).content, /untrusted_response_body[\s\S]*bob/)
})

test('invented evidence is rejected', async () => {
  const { id } = await hunt([{ calls: [['record_finding', { title: 'Fake', cvss: 9.8, weakness: 'x', endpoint: 'x', description: 'd', impact: 'i', reproduction: 'r', evidence_request_ids: [999999] }]] }, finish])
  await ended(id)
  assert.equal(all('SELECT * FROM findings WHERE hunt_id = ?', id).length, 0)
})

test('out-of-scope requests never leave the machine', async () => {
  const { id } = await hunt([{ calls: [
    req(base + '/admin'), req(base + '/x/%2e%2e/admin'), req('http://127.0.0.1:3210/api/hunts'), req('https://example.org/'),
    req(base + '/', 'GET', { headers: { Host: 'evil.test' } }), req(base + '/', 'GET', { headers: { 'X-Original-URL': '/admin' } }),
  ] }, finish])
  await ended(id)
  assert.equal(row(id).blocked, 6)
  assert.equal(row(id).requests, 0)
  assert.deepEqual(hits, [])
})

test('a public name that resolves inward is blocked', async () => {
  const { guardedRequest } = await import('../lib/http-guard.ts')
  const { parseRules } = await import('../lib/scope.ts')
  const dns = (await import('node:dns')).default
  const real = dns.lookup
  dns.lookup = ((_h: string, _o: unknown, cb: Function) => cb(null, [{ address: '127.0.0.1', family: 4 }])) as any
  try {
    const port = new URL(base).port
    await assert.rejects(guardedRequest({ method: 'GET', url: `http://shop.example.com:${port}/`, headers: {} }, { inScope: parseRules([`shop.example.com:${port}`]), outScope: [], rps: 100, rateKey: 'x', identHeaders: {}, signal: new AbortController().signal }), /private address/)
  } finally { dns.lookup = real }
  assert.deepEqual(hits, [])
})

test('writes wait for approval; denial sends nothing', async () => {
  const post = req(base + '/api/profile', 'POST', { body: '{}' })
  const pending = (id: number) => get<any>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, id)
  for (const approve of [false, true]) {
    const { id } = await hunt([{ calls: [post] }, finish])
    await until('approval', () => row(id).status === 'waiting' && !!pending(id))
    assert.deepEqual(hits, [])
    decide(pending(id).id, approve ? 'approve' : 'deny')
    await ended(id)
    assert.deepEqual(hits, approve ? ['POST /api/profile'] : [])
  }
})

test('scope narrowed while waiting still blocks an approved request', async () => {
  const { id, program_id } = await hunt([{ calls: [req(base + '/api/profile', 'POST')] }, finish])
  await until('approval', () => row(id).status === 'waiting')
  run('UPDATE programs SET out_scope = ? WHERE id = ?', `${base}/api`, program_id)
  decide(get<any>(`SELECT id FROM approvals WHERE hunt_id = ?`, id).id, 'approve')
  await ended(id)
  assert.deepEqual(hits, [])
})

test('stop works during a model call, a request and an approval', async () => {
  for (const [script, ready] of [
    [[{ delayMs: 20_000, ...finish }], (h: any) => h.seen.length > 0],
    [[{ calls: [req(base + '/slow')] }], () => hits.length > 0],
    [[{ calls: [req(base + '/', 'DELETE')] }], (h: any) => row(h.id).status === 'waiting'],
  ] as [Step[], (h: any) => boolean][]) {
    const h = await hunt(script)
    await until('ready', () => ready(h))
    const t = Date.now()
    stopHunt(h.id)
    await ended(h.id)
    assert.equal(row(h.id).status, 'stopped')
    assert.ok(Date.now() - t < 500, `took ${Date.now() - t} ms`)
  }
})

test('emergency stop ends running and queued hunts', async () => {
  const ids: number[] = []
  for (let i = 0; i < 5; i++) ids.push((await hunt([{ delayMs: 20_000, ...finish }])).id)
  assert.deepEqual(ids.map((i) => row(i).status), ['running', 'running', 'running', 'queued', 'queued'])
  stopAll()
  for (const i of ids) await ended(i)
  assert.ok(ids.every((i) => row(i).status === 'stopped'))
})

test('limits, steering and bad tool input', async () => {
  const many = await hunt([{ calls: [req(base + '/')] }], { max_requests: 3 })
  await ended(many.id)
  assert.match(row(many.id).reason!, /3 requests/)
  assert.equal(hits.length, 3)

  const steps = await hunt([{ calls: [['update_plan', { steps: [] }]] }], { max_steps: 2 })
  await ended(steps.id)
  assert.match(row(steps.id).reason!, /2 steps/)

  const s = await hunt([{ delayMs: 300, calls: [['http_request', '{bad json'], ['nope', {}], ['http_request', { method: 'TRACE', url: base, purpose: 'x' }]] }, finish])
  steerHunt(s.id, 'focus on orders')
  await ended(s.id)
  assert.equal(row(s.id).status, 'completed')
  assert.match(s.seen[1].messages.at(-1).content, /focus on orders/)
  assert.equal(s.seen[1].messages.filter((m: any) => m.role === 'tool' && /^ERROR/.test(m.content)).length, 3)
})

test('a hunt needs policy confirmation and an in-scope target', async () => {
  await assert.rejects(hunt([finish], {}, { automation_confirmed_at: null }), /automated testing/)
  await assert.rejects(hunt([finish], { target: 'https://example.org/' }), /out of scope/)
})

test('rate limit is shared and secrets round-trip', async () => {
  const t = Date.now()
  const { id } = await hunt([{ calls: Array.from({ length: 5 }, () => req(base + '/')) }, finish], {}, { rps: 10 })
  await ended(id)
  assert.ok(Date.now() - t >= 390)
  const sealed = seal('sk-test')
  assert.ok(!sealed.includes('sk-test'))
  assert.equal(open(sealed), 'sk-test')
})
