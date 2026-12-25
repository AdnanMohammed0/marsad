import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { all, base, decide, ended, finish, get, hits, hunt, req, requestIds, row, stopHunt, until } from './harness.ts'

const { decodeJwt, findSecret, publicKey, signJwt } = await import('../lib/jwt.ts')
const { transform } = await import('../lib/toolbox.ts')
const { compute } = await import('../lib/worker.ts')
const tools = (seen: any[]) => seen.at(-1).messages.filter((m: any) => m.role === 'tool').map((m: any) => String(m.content))
const signal = new AbortController().signal
const valid = (token: string, key: crypto.KeyObject, hash = 'sha256') => { const t = decodeJwt(token); return crypto.verify(hash, Buffer.from(t.signed), key, Buffer.from(t.signature, 'base64url')) }

test('JWT: none, shared secrets, own keys and kept signatures', () => {
  const keys = new Map()
  const claims = { sub: 'administrator' }
  assert.match(signJwt({ header: { alg: 'none' }, claims }, keys), /^[\w-]+\.[\w-]+\.$/)
  // The example token published at jwt.io, as an outside reference.
  const known = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
  assert.equal(signJwt({ header: { alg: 'HS256', typ: 'JWT' }, claims: { sub: '1234567890', name: 'John Doe', iat: 1516239022 }, secret: 'your-256-bit-secret' }, keys), known)
  assert.equal(findSecret(known, []), 'your-256-bit-secret')
  assert.equal(findSecret(signJwt({ header: { alg: 'HS512' }, claims, secret: 'q9!x' }, keys), []), null)
  assert.equal(findSecret(signJwt({ header: { alg: 'HS512' }, claims, secret: 'q9!x' }, keys), ['q9!x']), 'q9!x')
  const own = signJwt({ header: { alg: 'RS256' }, claims, embed_own_jwk: true }, keys)
  assert.ok(valid(own, crypto.createPublicKey({ key: decodeJwt(own).header.jwk, format: 'jwk' })))
  assert.ok(!decodeJwt(own).header.jwk.d, 'the private part stays here')
  assert.match(signJwt({ header: { alg: 'RS256' }, claims, signature: 'abc' }, keys), /\.abc$/)
  assert.throws(() => signJwt({ header: { alg: 'HS256' }, claims }, keys), /secret/)
  assert.throws(() => decodeJwt('a.b'), /three parts/)
})

test('JWT: public key from two tokens, used for algorithm confusion', { timeout: 60_000 }, async () => {
  // Exponent 3 takes the same path as 65537 with far smaller numbers, so the test stays short.
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 3 })
  const issue = (claims: object, k = pair.privateKey) => { const d = [{ alg: 'RS256' }, claims].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.'); return `${d}.${crypto.sign('sha256', Buffer.from(d), k).toString('base64url')}` }
  const keys = new Map()
  const r = await publicKey({ tokens: [issue({ a: 1 }), issue({ a: 2 })] }, keys, signal)
  const pem = String(pair.publicKey.export({ type: 'spki', format: 'pem' }))
  assert.equal(r.pem, pem)
  assert.deepEqual(r.names, ['key1-spki', 'key1-spki-trimmed', 'key1-pkcs1', 'key1-pkcs1-trimmed'])
  const forged = decodeJwt(signJwt({ header: { alg: 'HS256' }, claims: { sub: 'administrator' }, key_name: 'key1-spki' }, keys))
  assert.equal(forged.signature, crypto.createHmac('sha256', pem).update(forged.signed).digest('base64url'))
  await assert.rejects(publicKey({ tokens: [issue({ a: 1 }), issue({ a: 1 })] }, keys, signal), /same/)
})

test('transform', () => {
  assert.equal(transform('a b&', ['url_encode', 'base64_encode']), 'YSUyMGIlMjY=')
  assert.equal(transform('YSUyMGIlMjY=', ['base64_decode', 'url_decode']), 'a b&')
  assert.equal(transform('مرحبا', ['base64url_encode', 'base64url_decode']), 'مرحبا')
  assert.equal(transform('&lt;&#x41;&#66;&#x110000;', ['html_decode']), '<AB&#x110000;')
  assert.equal(transform('', ['md5']), 'd41d8cd98f00b204e9800998ecf8427e')
  assert.match(transform('ff', ['hex_decode']), /not text.*ff/)
  assert.throws(() => transform('x', ['hmac_sha256']), /key/)
})

test('code runs with no way out, and endless or greedy code ends', { timeout: 60_000 }, async () => {
  process.env.SECRET_FOR_TEST = 'leak'
  const go = (code: string, responses: unknown[] = []) => compute<any>('runCode', { code, responses }, 20, signal)
  const [names, sum, loop, memory, thrown] = await Promise.all([
    go(`['process','require','fetch','XMLHttpRequest','setTimeout','WebAssembly','Deno','navigator'].filter((n) => typeof globalThis[n] !== 'undefined').concat(typeof this.constructor.constructor('return this')().process)`),
    go('print("n", responses.length); responses[0].body.match(/\\d+/)[0] * 2', [{ body: 'id 21' }]),
    go('for (;;) {}'), go('const a = []; for (;;) a.push(new Array(1e5).fill(1))'), go('throw new Error("mine")'),
  ])
  assert.deepEqual(names.value, ['undefined'])
  assert.deepEqual([sum.output, sum.value], ['n 1', 42])
  assert.match(loop.error, /interrupted/i)
  assert.match(memory.error, /memory/i)
  assert.match(thrown.error, /mine/)
  const stop = new AbortController()
  const running = compute('runCode', { code: 'for (;;) {}', responses: [] }, 20, stop.signal)
  setTimeout(() => stop.abort(new Error('stopped')), 200)
  await assert.rejects(running, /stopped/)
})

test('offline tools in a hunt send nothing', { timeout: 30_000 }, async () => {
  const { id, seen } = await hunt([
    { calls: [req(base + '/api/orders/1'), req(base + '/api/orders/2')] },
    (m) => { const [a, b] = requestIds(m); return { calls: [['compare_responses', { a, b }], ['search_responses', { query: 'BOB' }], ['run_code', { code: 'responses.map((r) => JSON.parse(r.body).owner).join()', request_ids: [a, b] }], ['compare_responses', { a, b: 999999 }], ['jwt_sign', { header: { alg: 'none' }, claims: { sub: 'x' } }]] } },
    finish,
  ])
  await ended(id)
  const r = tools(seen).slice(2)
  assert.match(r[0], /alice[\s\S]*bob/)
  assert.match(r[1], /orders\/2 body@/)
  assert.match(r[2], /alice,bob/)
  assert.match(r[3], /not an answered request/)
  assert.match(r[4], /^ey/)
  assert.equal(hits.length, 2)
  assert.equal(all(`SELECT * FROM events WHERE hunt_id = ? AND type = 'tool'`, id).length, 5)
})

test('batch: each request is guarded, writes ask, sign-ins are refused', async () => {
  const batch = (over: object) => ['http_batch', { method: 'GET', url: `${base}/api/orders/{{value}}`, values: ['1', '2', '3'], purpose: 'orders', look_for: 'bob', ...over }] as [string, unknown]
  const { id, seen } = await hunt([{ calls: [
    batch({}), batch({ url: `${base}/{{value}}`, values: ['admin', 'api/orders/1'] }), batch({ values: Array(26).fill('1') }), batch({ url: base }),
    batch({ method: 'POST', url: `${base}/login`, body: 'username=wiener&password={{value}}' }), batch({ headers: { Authorization: 'Basic {{value}}' } }),
  ] }, finish])
  await ended(id)
  const r = tools(seen)
  assert.match(r[0], /"1": id \d+, status 200[^\n]*matches 0[\s\S]*"2"[^\n]*matches 1[\s\S]*"3"[^\n]*status 404/)
  assert.match(r[1], /"admin": Blocked/)
  assert.match(r[2], /1 to 25/)
  assert.match(r[3], /\{\{value\}\}/)
  for (const x of [r[4], r[5]]) assert.match(x, /password guessing/)
  assert.deepEqual(hits, ['GET /api/orders/1', 'GET /api/orders/2', 'GET /api/orders/3', 'GET /api/orders/1'])
  const w = await hunt([{ calls: [batch({ method: 'POST', url: `${base}/api/profile`, body: '{"id":{{value}}}' })] }, finish])
  await until('approval', () => row(w.id).status === 'waiting')
  assert.deepEqual(hits, [])
  decide(get<any>('SELECT id FROM approvals WHERE hunt_id = ?', w.id).id, 'deny')
  await ended(w.id)
  assert.deepEqual(hits, [])
})

test('crawl stays in scope and does not follow actions', async () => {
  const { id, seen } = await hunt([{ calls: [['crawl', { url: base + '/', max_pages: 10 }]] }, finish])
  await ended(id)
  const [r] = tools(seen)
  assert.match(r, /form GET \/search fields: q/)
  assert.ok(hits.includes('GET /api/orders/1') && hits.includes('GET /leave'))
  assert.ok(!hits.some((h) => /admin/.test(h)))
  assert.equal(row(id).blocked, 0)
  assert.equal(row(id).requests, hits.length)
  const s = await hunt([{ calls: [['crawl', { url: base + '/', max_pages: 41 }]] }, finish], {}, {})
  await ended(s.id)
  assert.match(tools(s.seen)[0], /1 to 40/)
  stopHunt(s.id)
})

test('bundled skills are on, readable, and hold no template code or hidden characters', async () => {
  const { listSkills, readSkill } = await import('../lib/skills.ts')
  const own = listSkills().filter((s) => s.name.startsWith('strix-'))
  assert.equal(own.length, 15)
  for (const s of own) {
    assert.ok(s.enabled && s.description, s.name)
    assert.doesNotMatch(readSkill(s.name)!, /\{%|[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]|[\u{e0000}-\u{e007f}]/u, s.name)
  }
})
