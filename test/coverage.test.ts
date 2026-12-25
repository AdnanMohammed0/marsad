import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { all, base, ended, finish, get, hits, hunt, insert, listen, models, now, req, requestIds, row, run, type Step } from './harness.ts'

const { chooseFocus, coverageTable, markCoverage } = await import('../lib/coverage.ts')
const { routesIn, scriptKey, watchScript } = await import('../lib/files.ts')
const { keepGoing } = await import('../lib/keep.ts')
const { endKeeping } = await import('../lib/engine.ts')
const tools = (m: any[]) => m.filter((x) => x.role === 'tool').map((x) => String(x.content))
const turbo = { approval_mode: 'turbo' as const }
const program = (in_scope: string, over = {}) => insert('programs', { name: 'P', platform: '', policy_url: '', notes: '', in_scope, out_scope: '', rps: 100, ident_headers: '{}', automation_confirmed_at: now(), created_at: now(), ...over })
const mark = (over: object) => ['mark_coverage', { entries: [{ method: 'GET', url: base + '/api/orders/{id}', check: 'access', result: 'clean', note: 'x', evidence_request_ids: [], ...over }] }] as [string, unknown]

test('results fill the table and need evidence', async () => {
  const { id, seen, program_id } = await hunt([
    { calls: [req(base + '/api/orders/1'), req(base + '/api/orders/2')] },
    (m) => { const ids = requestIds(m); return { calls: [mark({ evidence_request_ids: ids }), mark({ evidence_request_ids: ids.slice(0, 1) }), mark({ evidence_request_ids: [999999] }), mark({ url: 'https://other.test/', evidence_request_ids: ids })] } },
    finish,
  ])
  await ended(id)
  const answers = tools(seen.at(-1).messages).slice(2)
  assert.match(answers[0], /^1 saved$/)
  assert.match(answers[1], /needs the test and a control/)
  assert.match(answers[2], /not answered requests/)
  assert.match(answers[3], /not an in-scope/)
  assert.deepEqual(all<any>('SELECT path, check_id, result FROM coverage WHERE program_id = ?', program_id), [{ path: '/api/orders/{id}', check_id: 'access', result: 'clean' }])
  const { access } = coverageTable(program_id).find((r) => r.origin === base)!.cells
  assert.deepEqual([access.done, access.gaps.some((g) => g.e.path === '/api/orders/{id}')], [1, false])
})

test('the focus goes to gaps, visits every host and puts new code first', () => {
  const id = program('https://a.test\nhttps://b.test\n*.c.test')
  const h = insert('hunts', { program_id: id, target: 'https://a.test/', objective: '', provider: 'custom', model: 'x', effort: '', approval_mode: 'turbo', max_steps: 1, max_requests: 1, max_minutes: 1, max_tokens: 1, status: 'completed', created_at: now() })
  for (const p of ['/api/x/1', '/api/y/2', '/api/z/3?q=1', '/api/w/4']) insert('http_log', { hunt_id: h, method: 'GET', url: 'https://a.test' + p, req_headers: '{}', status: 200, res_headers: '{}', res_body: '', created_at: now() })
  const visited: string[] = []
  for (let i = 0; i < 12; i++) {
    const f = chooseFocus(id, 1)
    visited.push(f.key)
    insert('events', { hunt_id: h, type: 'continued', data: JSON.stringify({ auto: true, focus: f.key }), created_at: now() })
  }
  assert.ok(visited.slice(0, 3).includes('explore https://b.test'), visited.join())
  assert.ok(visited.includes('access https://a.test') && new Set(visited).size >= 4, visited.join())
  assert.match(chooseFocus(id, 1).text, /untrusted_map|Almost nothing/)
  for (const p of ['/api/x/{id}', '/api/y/{id}', '/api/z/{id}', '/api/w/{id}']) markCoverage(id, h, { method: 'GET', url: 'https://a.test' + p, check: 'access', result: 'clean', note: '', ids: [] })
  assert.equal(coverageTable(id).find((r) => r.origin === 'https://a.test')!.cells.access.gaps.length, 0)
  watchScript(id, 'https://a.test/app-AbCd1234.js', 'x("/api/old")')
  assert.deepEqual(watchScript(id, 'https://a.test/app-ZyXw9876.js', 'x("/api/old");y(`/api/new/${id}/<b>`,`/api/new/${id}`)'), ['/api/new/{x}'])
  const f = chooseFocus(id, 4)
  assert.equal(f.key, 'change')
  assert.match(f.text, /\/api\/new\/\{x\}/)
})

test('script names and the addresses in them', () => {
  assert.equal(scriptKey('https://x.test/builds/2.57.104/176b452f8f749bafca9c4d89a9bcd9cd0a7c4e9f/assets/main-GtI03760.js'), 'https://x.test/builds/*/*/assets/main-*.js')
  assert.equal(scriptKey('https://x.test/wp/scripts.D0DNV3tU.js?id=1'), 'https://x.test/wp/scripts-*.js')
  assert.equal(scriptKey('https://x.test/js/business-calendar.js'), 'https://x.test/js/business-calendar.js')
  const code = 'a("/api/v3/client/x");b(`api/v3/c/${e.id}/d`);c("text/html");d("./chunk/y");e("/img/a.png");f("https://api.x.test/v1/me?x=1");g("and/or");h("/api/v3/client/x")'
  assert.deepEqual(routesIn(code), ['/api/v3/client/x', 'api/v3/c/{x}/d', 'https://api.x.test/v1/me'])
})

test('a round reads its notes before it sends anything', async () => {
  const names: string[] = []
  const script: Step[] = [(m) => {
    if (!/continued it/.test(m[1].content)) return finish as any
    names.push(...(/Read first with read_skill: ([^.]+)\./.exec(m[1].content)?.[1].split(', ') ?? []))
    return { calls: [req(base + '/api/orders/1'), ...names.map((name) => ['read_skill', { name }] as [string, unknown]), req(base + '/api/orders/2')] }
  }, finish]
  const { id, seen } = await hunt(script)
  await ended(id)
  keepGoing(id, 24, 8)
  await ended(id)
  endKeeping(id, 'x')
  if (!names.length) return assert.fail('no notes were named')
  assert.match(tools(seen.at(-1).messages)[0], /Read these notes/)
  assert.deepEqual(hits, ['GET /api/orders/2'])
  assert.equal(JSON.parse(get<any>(`SELECT data FROM events WHERE hunt_id = ? AND type = 'continued'`, id).data).label.length > 0, true)
})

test('sessions and scripts are reused, but not across accounts or when a script is private', async () => {
  const seenHere: string[] = []
  const site = http.createServer((q, r) => {
    seenHere.push(`${q.url} ${q.headers.cookie ?? '-'}`)
    if (q.url!.endsWith('.js')) return r.writeHead(200, { 'content-type': 'text/javascript', ...(q.url === '/private.js' && { 'cache-control': 'private' }) }).end('window.a="/api/one"')
    r.writeHead(200, { 'content-type': 'text/html', ...(q.url === '/in' && { 'set-cookie': 'sid=abc123; Path=/; HttpOnly' }) }).end('<script src="/shared.js"></script><script src="/private.js"></script><p>hi</p>')
  })
  models.push(site)
  const at = `http://127.0.0.1:${await listen(site)}`
  const account = () => all<any>('SELECT * FROM accounts ORDER BY id DESC')[0]
  const first = await hunt([
    { calls: [['new_account', { label: 'x' }], ['browser_open', { url: at + '/in' }]] },
    () => ({ calls: [['save_session', { account_id: account().id }], ['save_session', { account_id: 999 }]] }), finish,
  ], { ...turbo, target: at + '/' }, { in_scope: at })
  await ended(first.id)
  assert.equal(row(first.id).status, 'completed', row(first.id).reason ?? '')
  assert.ok(account().session_enc && !account().session_enc.includes('abc123'))
  seenHere.length = 0
  const second = await hunt([{ calls: [['load_session', { account_id: account().id }], ['browser_open', { url: at + '/home' }]] }, finish], { ...turbo, target: at + '/', program_id: first.program_id })
  await ended(second.id)
  assert.match(tools(second.seen.at(-1).messages)[0], /sid=abc123/)
  assert.ok(seenHere.includes('/home sid=abc123'), seenHere.join())
  assert.ok(!seenHere.some((x) => x.startsWith('/shared.js')), seenHere.join())
  assert.ok(seenHere.some((x) => x.startsWith('/private.js')))
  assert.doesNotMatch(all<any>('SELECT data FROM events').map((e) => e.data).join(), /abc123/)
})
