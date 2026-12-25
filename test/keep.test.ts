import test from 'node:test'
import assert from 'node:assert/strict'
import { all, base, ended, finish, get, hunt, req, row, run, stopAll, stopHunt, until, type Step } from './harness.ts'

const { keepGoing, runKeeps } = await import('../lib/keep.ts')
const { endKeeping, messageHunt } = await import('../lib/engine.ts')
// These rounds test the timing, so they have no notes to read first.
process.env.MARSAD_SKILLS_DIR = 'none'
const M = 60_000
const later = (iso: string, minutes = 0) => new Date(Date.parse(iso) + minutes * M)
const wait = (id: number) => Math.round((Date.parse(row(id).keep_next!) - Date.now()) / M)
const auto = (id: number) => all<any>(`SELECT data FROM events WHERE hunt_id = ? AND type = 'continued'`, id).map((e) => JSON.parse(e.data)).filter((e) => e.auto)
// Built when used, because the lab target has no address before the tests start.
const three = () => ({ calls: ['/api/orders/1', '/api/profile', '/register'].map((p) => req(base + p)) })
const again = (then: () => { calls: [string, unknown][] }): Step[] => [(m) => (/continued it/.test(m[1].content) ? then() : finish as { calls: [string, unknown][] }), finish]

test('rounds start by themselves, one after another, and slow down only after many that cover nothing new', async () => {
  const { id, seen } = await hunt(again(three))
  await ended(id)
  messageHunt(id, { text: 'Order 1 is mine', scope: [], target: '' })
  await ended(id)
  run('DELETE FROM http_log')
  keepGoing(id, 72, 0)
  assert.equal(auto(id).length, 1)
  await ended(id)
  const first = seen.at(-1).messages[1].content
  assert.match(first, /Marsad continued it/)
  assert.match(first, /written by Marsad:\nRound 1\.[\s\S]*not a new permission/)
  assert.match(first, /told you earlier:\n- Order 1 is mine/)
  runKeeps()
  assert.deepEqual([wait(id) + 0, row(id).keep_quiet], [0, 0], 'new endpoints were covered')
  for (const minutes of [0, 0, 0, 0, 0, 60, 60]) {
    runKeeps(later(row(id).keep_next!))
    await ended(id)
    runKeeps()
    assert.ok(Math.abs(wait(id) - minutes) <= 1, `${wait(id)} is not ${minutes}`)
  }
  const rounds = auto(id).length
  runKeeps()
  assert.equal(auto(id).length, rounds, 'not before its time')
  assert.equal(row(id).keep_round, 8)
  assert.doesNotMatch(seen.at(-1).messages[1].content, /told you earlier:[\s\S]*- Round 1/)
  runKeeps(later(row(id).keep_until!))
  assert.deepEqual([row(id).keep_until, row(id).keep_note], [null, 'The chosen time is over'])
})

test('a day has a limit, and automatic rounds make no accounts', async () => {
  const { id, seen } = await hunt(again(() => ({ calls: [['new_account', { label: 'x' }], ...three().calls] })), { approval_mode: 'turbo' })
  await ended(id)
  keepGoing(id, 72, 1)
  await ended(id)
  assert.match(seen.at(-1).messages.find((m: any) => m.role === 'tool').content, /use the accounts that exist/)
  runKeeps()
  assert.ok(wait(id) > 23 * 60)
  assert.match(row(id).keep_note!, /1 rounds/)
  stopAll()
})

test('stopping ends it, also between rounds, and a failed start ends it with the reason', async () => {
  const { id, program_id } = await hunt([{ delayMs: 400, calls: [] }, finish])
  keepGoing(id, 24, 8)
  assert.equal(row(id).keep_next, null)
  stopHunt(id)
  await ended(id)
  assert.deepEqual([row(id).keep_until, row(id).keep_note], [null, 'Stopped by you'])
  keepGoing(id, 24, 8)
  await until('running', () => row(id).status === 'running')
  endKeeping(id, 'Turned off by you')
  await ended(id)
  runKeeps()
  assert.equal(row(id).keep_next, null)
  keepGoing(id, 24, 8)
  await ended(id)
  runKeeps()
  stopAll()
  assert.equal(row(id).keep_note, 'Emergency stop')
  run('UPDATE programs SET automation_confirmed_at = NULL WHERE id = ?', program_id)
  keepGoing(id, 24, 8)
  assert.match(row(id).keep_note!, /automated testing/)
  assert.equal(row(id).keep_until, null)
})

test('a limit, a closed app and a failing model are handled differently', async () => {
  const { id } = await hunt([finish])
  await ended(id)
  const after = (status: string, reason: string, fails = 0) => {
    run(`UPDATE hunts SET status = ?, reason = ?, keep_until = ?, keep_next = NULL, keep_per_day = 8, keep_quiet = 0, keep_fails = ?, keep_note = NULL WHERE id = ?`, status, reason, later(new Date().toISOString(), 5000).toISOString(), fails, id)
    runKeeps()
    return row(id)
  }
  after('stopped', 'The app was closed during the hunt')
  assert.ok(Math.abs(wait(id)) === 0)
  after('failed', 'Your Claude plan reached its usage limit.')
  assert.deepEqual([wait(id), row(id).keep_fails], [60, 0])
  after('failed', 'socket hang up', 1)
  assert.deepEqual([wait(id), row(id).keep_fails], [30, 2])
  assert.equal(after('failed', 'socket hang up', 5).keep_until, null)
  assert.match(after('failed', 'The model declined to continue.').keep_note!, /declined/)
  assert.equal(get<any>(`SELECT COUNT(*) AS n FROM hunts WHERE keep_until IS NOT NULL`).n, 0)
})
