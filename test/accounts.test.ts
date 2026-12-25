import test from 'node:test'
import assert from 'node:assert/strict'
import { all, base, decide, ended, finish, get, hits, hunt, insert, now, req, row, run, steerHunt, stopHunt, until, type Step } from './harness.ts'

const { addAccount, isAuthPath, isOwnSignIn, accountsOf, passwordOf } = await import('../lib/accounts.ts')
const { programInput } = await import('../lib/api.ts')
const { stopAll } = await import('../lib/engine.ts')
const allow = { accounts_allowed: 1, account_email: 'me@example.com' }
const tools = (m: any[]) => m.filter((x) => x.role === 'tool').map((x) => String(x.content))
const made = (m: any[]) => JSON.parse(tools(m).find((t) => t.startsWith('{"id"'))!.split('\n')[0])
const form = (path: string, f: Record<string, string>) => req(base + path, 'POST', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() })
const pending = (id: number) => get<any>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, id)

test('the agent registers, signs in and marks its account without a question', async () => {
  const { id, seen, program_id } = await hunt([
    { calls: [['new_account', { label: 'first user' }]] },
    (m) => { const { username, email, password } = made(m); return { calls: [form('/register', { username, email, password }), form('/login', { username, password })] } },
    (m) => ({ calls: [['mark_account', { account_id: made(m).id, status: 'working', note: 'POST /login' }], ['list_accounts', {}]] }),
    finish,
  ], {}, allow)
  await ended(id)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  assert.deepEqual(hits, ['POST /register', 'POST /login'])
  assert.equal(all('SELECT * FROM approvals WHERE hunt_id = ?', id).length, 0)
  assert.equal(all('SELECT * FROM http_log WHERE hunt_id = ? AND auto = 1 AND status = 302', id).length, 2)
  const [a] = accountsOf(program_id)
  assert.equal(a.status, 'working')
  assert.match(a.email, /^me\+\w+@example\.com$/)
  assert.ok(!a.secret_enc.includes(passwordOf(a)))
  assert.match(tools(seen.at(-1).messages).at(-1)!, /"status": "working"/)
})

test('only a plain form with one saved account passes', () => {
  const pid = insert('programs', { name: 'P', platform: '', policy_url: '', notes: '', in_scope: 'example.com', out_scope: '', rps: 1, ident_headers: '{}', created_at: now() })
  addAccount(pid, { label: 'x', username: 'wiener', email: 'w+1@example.com', password: 'p&t r' }, null)
  const go = (body: string, url = 'https://example.com/login', over = {}) => isOwnSignIn(pid, { method: 'POST', url, headers: {}, body, ...over })
  const good = 'csrf=abc&username=wiener&password=p%26t+r'
  assert.ok(go(good))
  assert.ok(go('{"user":{"email":"w+1@example.com","password":"p&t r"}}', 'https://example.com/api/users/sign_in'))
  for (const [body, url, over] of [
    ['username=wiener&password=guess'], ['username=carlos&password=p%26t+r'], ['username=wiener'],
    ['username=wiener&password=p%26t+r&password=guess'], ['{"username":"wiener","password":["p&t r","guess"]}'],
    [good + '&role=admin'], ['{"username":"wiener","password":"p&t r","isAdmin":true}'], [good + '&_method=DELETE'],
    [good, 'https://example.com/account/delete'], [good, 'https://example.com/login/reset'], [good, 'https://example.com/login?_method=PUT'],
    [good, undefined, { headers: { 'X-HTTP-Method-Override': 'PUT' } }], [good, undefined, { method: 'PUT' }],
  ] as [string, string?, object?][]) assert.ok(!go(body, url, over), `${body} ${url ?? ''}`)
  const other = insert('programs', { name: 'Q', platform: '', policy_url: '', notes: '', in_scope: 'example.com', out_scope: '', rps: 1, ident_headers: '{}', created_at: now() })
  assert.ok(!isOwnSignIn(other, { method: 'POST', url: 'https://example.com/login', headers: {}, body: good }), 'accounts stay with their program')
  assert.ok(isAuthPath('https://x.test/signup.php') && !isAuthPath('https://x.test/register/confirm') && !isAuthPath('https://x.test/'))
})

test('guessing, the cap, ask-all mode and turned-off accounts all lead back to a question', async () => {
  const user = (pid: number) => addAccount(pid, { label: 'x', username: 'wiener', email: '', password: 'peter' }, null)
  const wait: Step = { delayMs: 150, calls: [['update_plan', { steps: [] }]] }
  const own = () => form('/login', { username: 'wiener', password: 'peter' })
  const cases: [Step, object, object, number][] = [
    [{ calls: [form('/login', { username: 'wiener', password: 'guess' })] }, {}, allow, 0],
    [{ calls: [own()] }, { approval_mode: 'all' }, allow, 0],
    [{ calls: [own()] }, {}, {}, 0],
    [{ calls: Array.from({ length: 11 }, own) }, {}, allow, 10],
  ]
  for (const [step, over, prog, sent] of cases) {
    const h = await hunt([wait, step, finish], { approval_mode: 'writes', ...over }, prog)
    user(h.program_id)
    await until('approval', () => !!pending(h.id))
    assert.equal(hits.length, sent)
    decide(pending(h.id).id, 'deny')
    await ended(h.id)
    assert.equal(hits.length, sent)
  }
})

test('account tools: off by default, limited, and scope still wins', async () => {
  const off = await hunt([{ calls: [['new_account', { label: 'x' }]] }, finish])
  await ended(off.id)
  assert.match(tools(off.seen.at(-1).messages)[0], /turn on Turbo/)
  assert.match(off.seen[0].messages[0].content, /Do not create accounts/)
  const on = await hunt([
    { calls: Array.from({ length: 5 }, () => ['new_account', { label: 'x' }] as [string, unknown]) },
    (m) => { const { username, password } = made(m); return { calls: [form('/admin/login', { username, password })] } }, finish], {}, allow)
  await ended(on.id)
  assert.match(tools(on.seen.at(-1).messages)[4], /limit/)
  assert.equal(accountsOf(on.program_id).length, 4)
  assert.equal(row(on.id).blocked, 1)
  assert.deepEqual(hits, [])
})

test('sign-up through the browser, then its session in a direct request', { timeout: 60_000 }, async () => {
  const ref = (m: any[], name: string) => new RegExp(`${name}"[^\\n]*?\\[ref=(\\w+)\\]`).exec(tools(m).at(-1)!)![1]
  const { id, seen } = await hunt([
    { calls: [['new_account', { label: 'browser' }]] },
    { calls: [['browser_open', { url: base + '/register' }]] },
    (m) => ({ calls: [['browser_type', { ref: ref(m, 'Username'), text: made(m).username }]] }),
    (m) => ({ calls: [['browser_type', { ref: ref(m, 'Password'), text: made(m).password, submit: true }]] }),
    { calls: [['browser_cookies', {}]] },
    (m) => ({ calls: [req(base + '/account', 'GET', { headers: { Cookie: /: (session=\w+)/.exec(tools(m).at(-1)!)![1] } })] }),
    finish,
  ], {}, allow)
  await ended(id)
  assert.equal(row(id).status, 'completed', row(id).reason ?? '')
  assert.equal(all('SELECT * FROM approvals WHERE hunt_id = ?', id).length, 0)
  assert.match(tools(seen.at(-1).messages).at(-1)!, /Signed in as mrs/)
})

test('a question waits for the answer, and stop ends it', async () => {
  const ask: Step = { calls: [['ask_researcher', { question: 'Which code did you get?' }]] }
  const a = await hunt([ask, finish])
  await until('question', () => row(a.id).status === 'waiting')
  steerHunt(a.id, '4821')
  await ended(a.id)
  assert.match(tools(a.seen.at(-1).messages)[0], /answered: 4821/)
  assert.equal(JSON.stringify(a.seen.at(-1).messages).split('4821').length, 2, 'the answer is not repeated as steering')
  const b = await hunt([ask, finish])
  await until('question', () => row(b.id).status === 'waiting')
  stopHunt(b.id)
  await ended(b.id)
  assert.equal(row(b.id).status, 'stopped')
})

test('program form: account settings', () => {
  const b = { name: 'x', platform: '', policy_url: '', notes: '', in_scope: 'example.com', out_scope: '', ident_headers: '', rps: 1 }
  assert.equal(programInput(b).accounts_allowed, 0)
  assert.equal(programInput({ ...b, accounts_allowed: 'on', account_email: 'a@b.co' }).account_email, 'a@b.co')
  assert.throws(() => programInput({ ...b, account_email: 'nope' }), /not an email/)
  stopAll()
})
