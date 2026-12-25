import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { all, ended, finish, hunt, listen, models, req, row } from './harness.ts'

const tool = (m: any[], i = -1) => m.filter((x) => x.role === 'tool').at(i)?.content as string

test('code sends requests through the guard, in a loop, and out-of-scope is refused', async () => {
  const seen: string[] = []
  const site = http.createServer((q, r) => {
    seen.push(q.url!)
    const m = /^\/item\/(\d+)$/.exec(q.url!)
    if (m) return r.writeHead(Number(m[1]) === 3 ? 200 : 404, { 'content-type': 'application/json', 'x-n': m[1] }).end(JSON.stringify({ id: m[1], secret: Number(m[1]) === 3 ? 'FLAG{found}' : null }))
    r.writeHead(200).end('ok')
  })
  models.push(site)
  const at = `http://127.0.0.1:${await listen(site)}`
  // The code walks item ids until it finds the one that returns 200, and tries one out-of-scope host.
  const code = `
    let hits = [], blocked = 0
    for (let i = 1; i <= 5; i++) {
      const res = send({ url: ${JSON.stringify(at)} + '/item/' + i })
      if (res.ok && res.status === 200) hits.push({ id: i, body: JSON.parse(res.body) })
    }
    const out = send({ url: 'https://not-in-scope.example/x' })
    if (!out.ok && out.blocked) blocked++
    print('found ' + hits.length + ' blocked ' + blocked)
    hits`
  const { id, program_id } = await hunt([
    { calls: [['run_code', { code }]] },
    finish,
  ], { approval_mode: 'turbo', target: at + '/' }, { in_scope: at, rps: 1000 })
  await ended(id)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  const log = all<any>(`SELECT data FROM events WHERE hunt_id = ? AND type = 'tool'`, id).map((e) => JSON.parse(e.data)).find((d) => d.tool === 'run_code')
  assert.ok(log, 'run_code produced no result')
  assert.match(log.output, /found 1 blocked 1/)
  assert.match(log.output, /Sent 5 requests through the guard/)
  assert.match(log.output, /FLAG\{found\}/)
  // Every send is a logged request; the out-of-scope one never reached the site.
  const urls = all<any>('SELECT url, status FROM http_log WHERE hunt_id = ? ORDER BY id', id)
  assert.equal(urls.filter((r) => /item/.test(r.url)).length, 5)
  assert.ok(!seen.some((u) => u.includes('not-in-scope')))
  const blocked = all<any>(`SELECT data FROM events WHERE hunt_id = ? AND type = 'blocked'`, id).map((e) => JSON.parse(e.data))
  assert.ok(blocked.some((b) => /not-in-scope/.test(b.url)), 'the out-of-scope send was not blocked')
})

test('a saved password used inside code is still kept out of the log', async () => {
  const PASSWORD = '#CodeLabPass!(9)word'
  const { addAccount } = await import('../lib/accounts.ts')
  const site = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)).on('end', () => r.writeHead(200).end('ok')) })
  models.push(site)
  const at = `http://127.0.0.1:${await listen(site)}`
  const code = `send({ method: 'POST', url: ${JSON.stringify(at)} + '/login', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ u: 'a', p: ${JSON.stringify(PASSWORD)} }) }).status`
  const { id, program_id } = await hunt([{ calls: [['run_code', { code }]] }, finish], { approval_mode: 'turbo', target: at + '/' }, { in_scope: at })
  addAccount(program_id, { label: 'A', username: 'a', email: '', password: PASSWORD }, null)
  await ended(id)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  const stored = JSON.stringify([all('SELECT req_body FROM http_log WHERE hunt_id = ?', id), all(`SELECT data FROM events WHERE hunt_id = ?`, id)])
  assert.doesNotMatch(stored, /CodeLabPass|%23CodeLab/)
})
