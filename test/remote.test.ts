import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { all, base, ended, finish, get, hits, hunt, insert, listen, now, req, row, run, until } from './harness.ts'

/** A stand-in for Telegram: records what the bot sends and hands out queued updates. */
const TOKEN = '123456:abcdefghijklmnopqrstuvwxyz'
const sent: { method: string; body: any }[] = []
let updates: any[] = []
let next = 1
const server = http.createServer(async (q, res) => {
  let raw = ''
  for await (const c of q) raw += c
  const method = q.url!.split('/').at(-1)!
  const body = JSON.parse(raw)
  const ok = (result: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result }))
  if (!q.url!.startsWith(`/bot${TOKEN}/`)) return res.writeHead(401).end(JSON.stringify({ ok: false, description: 'Unauthorized' }))
  if (method === 'getMe') return ok({ username: 'marsad_test_bot' })
  if (method !== 'getUpdates') { sent.push({ method, body }); return ok({}) }
  const end = Date.now() + Math.min(body.timeout * 1000, 1000)
  const poll = () => {
    if (res.destroyed) return
    const due = updates.filter((u) => u.update_id >= body.offset)
    if (due.length || Date.now() >= end) return ok(due)
    setTimeout(poll, 10)
  }
  poll()
})
const push = (u: object) => updates.push({ update_id: next++, ...u })
const says = (id: number, text: string, type = 'private', from = id) => push({ message: { text, chat: { id, type }, from: { id, first_name: 'Tester' } } })
const press = (id: number, data: string) => push({ callback_query: { id: 'q', data, from: { id }, message: { message_id: 5, chat: { id } } } })
const texts = () => sent.filter((s) => s.method === 'sendMessage').map((s) => s.body.text as string)

const tg = await import('../lib/telegram.ts')
const { nextRun, runDue, startNow } = await import('../lib/schedule.ts')
const ME = 42
const STRANGER = 666

before(async () => { process.env.MARSAD_TELEGRAM_API = `http://127.0.0.1:${await listen(server)}` })
after(() => { server.closeAllConnections(); server.close() })

test('only the account that sends the code is paired', async () => {
  await assert.rejects(tg.connectBot('nonsense'), /not a bot token/)
  await assert.rejects(tg.connectBot('999999:abcdefghijklmnopqrstuvwxyz'), (e: Error) => /Unauthorized/.test(e.message) && !e.message.includes('abcdef'))
  const { code } = await tg.connectBot(TOKEN)
  assert.doesNotMatch(tg.telegramRow()!.token_enc, /abcdef/)
  says(STRANGER, '/status')
  says(STRANGER, '/start wrong')
  says(-100, `/start ${code}`, 'group', STRANGER)
  says(ME, `/start ${code}`)
  await until('paired', () => tg.telegramRow()!.chat_id !== null)
  assert.equal(tg.telegramRow()!.chat_id, ME)
  says(STRANGER, `/start ${code}`)
  says(ME, '/status')
  await until('status answer', () => texts().some((t) => /No hunt is active/.test(t)))
  assert.equal(tg.telegramRow()!.chat_id, ME)
  assert.ok(sent.every((s) => s.body.chat_id === ME))
})

test('approve and deny from the phone; strangers and old buttons do nothing', async () => {
  for (const [answer, expected] of [['deny', []], ['approve', ['POST /api/profile']]] as const) {
    sent.length = 0
    const { id } = await hunt([{ calls: [req(base + '/api/profile', 'POST', { body: '{"name":"x","password":"hunter2"}', headers: { authorization: 'Bearer SECRET-1' } })] }, finish])
    await until('message', () => texts().some((t) => /Approval needed/.test(t)))
    const a = get<any>(`SELECT id FROM approvals WHERE hunt_id = ?`, id).id
    assert.doesNotMatch(JSON.stringify(sent), /hunter2|SECRET-1/)
    assert.equal(sent.find((s) => /Approval/.test(s.body.text))!.body.link_preview_options.is_disabled, true)
    press(STRANGER, `approve:${a}`)
    press(ME, 'always:1')
    await until('unknown button', () => sent.some((s) => s.body.text === 'Unknown button'))
    assert.equal(row(id).status, 'waiting')
    press(ME, `${answer}:${a}`)
    await ended(id)
    assert.deepEqual(hits, expected)
    press(ME, `approve:${a}`)
    await until('late press', () => sent.some((s) => /no longer waiting/.test(s.body.text ?? '')))
    assert.deepEqual(hits, expected)
  }
})

test('a request too long to read cannot be approved from the phone', async () => {
  sent.length = 0
  const { id } = await hunt([{ calls: [req(base + '/api/profile', 'POST', { body: 'x'.repeat(3000) + 'TAIL' })] }, finish])
  await until('message', () => texts().some((t) => /too long/.test(t)))
  const a = get<any>(`SELECT id FROM approvals WHERE hunt_id = ?`, id).id
  assert.deepEqual(sent.find((s) => /too long/.test(s.body.text))!.body.reply_markup.inline_keyboard[0].map((b: any) => b.text), ['Deny'])
  press(ME, `approve:${a}`)
  await until('refused', () => sent.some((s) => /Decide this one in the app/.test(s.body.text)))
  assert.equal(row(id).status, 'waiting')
  says(ME, '/stop')
  await ended(id)
  assert.equal(row(id).status, 'stopped')
  assert.deepEqual(hits, [])
})

test('findings and the end of a hunt are reported', async () => {
  sent.length = 0
  const { id } = await hunt([{ calls: [req(base + '/api/orders/2')] }, (m) => ({ calls: [['record_finding', { title: 'IDOR here', cvss: 6.5, weakness: 'w', endpoint: 'e', description: 'd', impact: 'i', reproduction: 'r', evidence_request_ids: [Number(/Request id: (\d+)/.exec(m.at(-1).content)![1])] }]] }), finish])
  await ended(id)
  await until('messages', () => texts().some((t) => /IDOR here/.test(t)) && texts().some((t) => new RegExp(`Hunt #${id} completed`).test(t)))
})

test('after disconnecting nothing is sent', async () => {
  tg.disconnectBot()
  sent.length = 0
  const { id } = await hunt([finish])
  await ended(id)
  await new Promise((r) => setTimeout(r, 200))
  assert.deepEqual(sent, [])
})

test('next start: later today, tomorrow, and the right weekday', () => {
  const at = new Date(2026, 11, 25, 20, 0) // a Friday
  const local = (iso: string) => { const d = new Date(iso); return [d.getDate(), d.getDay(), d.getHours(), d.getMinutes()] }
  assert.deepEqual(local(nextRun('21:30', null, at)), [25, 5, 21, 30])
  assert.deepEqual(local(nextRun('20:00', null, at)), [26, 6, 20, 0])
  assert.deepEqual(local(nextRun('19:00', 5, at)), [1, 5, 19, 0])
  assert.deepEqual(local(nextRun('19:00', 0, at)), [27, 0, 19, 0])
})

test('schedules: start once, skip when late, off, still active, or no longer allowed', async () => {
  const first = await hunt([{ delayMs: 400, ...finish }])
  const h = row(first.id) as any
  const input = Object.fromEntries(['program_id', 'target', 'objective', 'provider', 'model', 'effort', 'approval_mode', 'max_steps', 'max_requests', 'max_minutes', 'max_tokens', 'auto_verify', 'mcp'].map((k) => [k, h[k]]))
  const add = (minutesAgo: number, enabled = 1) => insert('schedules', { name: 's', hunt: JSON.stringify(input), weekday: null, time: '12:00', enabled, next_run: new Date(Date.now() - minutesAgo * 60_000).toISOString(), created_at: now() })
  const s = (id: number) => get<any>('SELECT * FROM schedules WHERE id = ?', id)
  const count = () => all('SELECT id FROM hunts').length

  const due = add(1), late = add(120), off = add(1, 0)
  const n = count()
  runDue()
  runDue()
  assert.equal(count(), n + 1)
  assert.ok(s(due).last_hunt_id > first.id && s(due).next_run > now())
  assert.match(s(late).last_note, /Skipped/)
  assert.equal(s(off).last_hunt_id, null)

  assert.throws(() => startNow(s(due)), /still active/)
  await ended(s(due).last_hunt_id)
  run('UPDATE programs SET automation_confirmed_at = NULL WHERE id = ?', first.program_id)
  run('UPDATE schedules SET next_run = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), due)
  const m = count()
  runDue()
  assert.equal(count(), m)
  assert.match(s(due).last_note, /Not started/)
})
