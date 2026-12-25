import fs from 'node:fs'
import { chooseFocus, type Focus } from './coverage.ts'
import { all, dataDir, get, now, run } from './db.ts'
import { emit, endKeeping, messageHunt } from './engine.ts'
import { template } from './map.ts'
import { assertReady } from './providers.ts'
import type { Hunt, HuntEvent, HttpLog } from './types.ts'

/**
 * Keep going: when a round of a hunt ends, the next one starts by itself until the chosen time is over.
 * Everything is read from the database on each tick, so it goes on after the app was closed and opened again.
 */

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const ACTIVE = ['queued', 'running', 'waiting']
/** Rounds follow each other directly, as each has another focus. After this many in a row without anything new they start once an hour. */
const QUIET_ROUNDS = 6
const MAX_FAILS = 6
const MIN_FREE = 500 * 1024 * 1024

export const roundText = (round: number, focus: Focus) => `Round ${round}. Marsad started it by itself, because the researcher wants this hunt to keep going. Nobody is reading along.
This is not a new permission. Whatever an earlier message or summary left for the researcher to approve still needs their yes, so leave it alone.
${focus.skills.length ? `Read first with read_skill: ${focus.skills.join(', ')}. Requests are refused until you have.\n` : ''}Focus of this round: ${focus.text}

1. Read the notes. Do not repeat a test that is noted as done unless something changed.
2. Test a few of these places in depth rather than all of them briefly. If nothing here is worth it, say why and take the most promising other gap from read_map.
3. Do not record a finding again that is already recorded. Do not lower the bar because earlier rounds found nothing.
4. Record results with mark_coverage as you go, save open ideas with remember, and remove test data you created.
5. If nothing useful is left, finish early and say so. That is a valid result.`

/** perDay 0 means no limit. */
export function keepGoing(id: number, hours: number, perDay: number, at = new Date()) {
  const h = get<Hunt>('SELECT * FROM hunts WHERE id = ?', id)
  if (!h) throw new Error('Hunt not found')
  if (h.kind !== 'hunt') throw new Error('Only a lead hunt can keep going')
  assertReady(h.provider)
  run('UPDATE hunts SET keep_until = ?, keep_next = ?, keep_per_day = ?, keep_quiet = 0, keep_fails = 0, keep_note = NULL WHERE id = ?',
    new Date(at.getTime() + hours * 60 * MINUTE).toISOString(), ACTIVE.includes(h.status) ? null : at.toISOString(), perDay, id)
  emit(id, 'keep', { until: new Date(at.getTime() + hours * 60 * MINUTE).toISOString() })
  runKeeps(at)
}

/** What a request exercises: the endpoint and the names of what was sent, not the values. */
function shape(r: Pick<HttpLog, 'method' | 'url' | 'req_body'>): string {
  const u = new URL(r.url)
  let fields: string[] = []
  try { fields = Object.keys(JSON.parse(r.req_body ?? '{}') ?? {}) } catch {}
  return [r.method, u.origin + template(u.pathname), ...[...new Set(u.searchParams.keys())].sort(), '|', ...fields.sort()].join(' ')
}

/** Rows made by the hunt and its helpers since its last start. */
const ROUND = `hunt_id IN (SELECT id FROM hunts WHERE ?1 IN (id, parent_id)) AND created_at >= (SELECT started_at FROM hunts WHERE id = ?1)`

function coveredNew(h: Hunt): boolean {
  if (get(`SELECT id FROM findings WHERE ${ROUND}`, h.id) || get('SELECT id FROM changes WHERE program_id = ? AND handled_at IS NULL', h.program_id)) return true
  if (get<{ n: number }>(`SELECT COUNT(*) AS n FROM coverage WHERE hunt_id IN (SELECT id FROM hunts WHERE ?1 IN (id, parent_id)) AND result != 'inconclusive' AND first_at >= (SELECT started_at FROM hunts WHERE id = ?1)`, h.id)!.n >= 3) return true
  const rows = all<HttpLog>(`SELECT method, url, req_body FROM http_log WHERE ${ROUND} AND source = 'agent' AND status IS NOT NULL`, h.id)
  const before = new Set(all<HttpLog>(`SELECT method, url, req_body FROM http_log WHERE source = 'agent' AND created_at < ? AND hunt_id IN (SELECT id FROM hunts WHERE program_id = ?)`, h.started_at!, h.program_id).map(shape))
  return new Set(rows.map(shape).filter((s) => !before.has(s))).size >= 3
}

/** Decides when the next round starts. */
function plan(h: Hunt, at: Date) {
  const reason = h.reason ?? ''
  let { keep_quiet: quiet, keep_fails: fails } = h
  let minutes = 0
  let note = ''
  if (h.status === 'failed') {
    if (/declined to continue|not signed in/i.test(reason)) return endKeeping(h.id, reason)
    if (/usage limit|rate.?limit|\b429\b/i.test(reason)) [minutes, note] = [60, 'The AI provider reached its usage limit']
    else if (++fails >= MAX_FAILS) return endKeeping(h.id, `${MAX_FAILS} rounds in a row failed. The last reason: ${reason}`)
    else [minutes, note] = [Math.min(120, 15 * 2 ** (fails - 1)), 'The last round failed']
  } else if (/app was closed/.test(reason)) minutes = 0
  else {
    fails = 0
    quiet = coveredNew(h) ? 0 : quiet + 1
    if (quiet >= QUIET_ROUNDS) [minutes, note] = [60, `The last ${quiet} rounds covered nothing new`]
    if (minutes < 60 && get(`SELECT id FROM http_log WHERE ${ROUND} AND status IN (429, 503)`, h.id)) [minutes, note] = [60, 'The target asked for fewer requests']
  }
  let next = at.getTime() + minutes * MINUTE
  const starts = all<HuntEvent>(`SELECT created_at FROM events WHERE hunt_id = ? AND type = 'continued' AND data LIKE '%"auto":true%' AND created_at > ? ORDER BY id`, h.id, new Date(at.getTime() - DAY).toISOString())
  if (h.keep_per_day && starts.length >= h.keep_per_day) {
    const free = Date.parse(starts.at(-h.keep_per_day)!.created_at) + DAY
    if (free > next) [next, note] = [free, `${h.keep_per_day} rounds were started within a day`]
  }
  if (next >= Date.parse(h.keep_until!)) return endKeeping(h.id, 'The chosen time is over')
  const iso = new Date(next).toISOString()
  run('UPDATE hunts SET keep_next = ?, keep_quiet = ?, keep_fails = ?, keep_note = ? WHERE id = ?', iso, quiet, fails, note || null, h.id)
  emit(h.id, 'keep', { next: iso, note })
}

export function runKeeps(at = new Date()) {
  for (const h of all<Hunt>('SELECT * FROM hunts WHERE keep_until IS NOT NULL')) {
    // A round that is running may finish after the chosen time, so that it can clean up its test data.
    if (ACTIVE.includes(h.status)) continue
    if (at >= new Date(h.keep_until!)) { endKeeping(h.id, 'The chosen time is over'); continue }
    if (!h.keep_next) { plan(h, at); continue }
    if (at < new Date(h.keep_next)) continue
    try {
      const { bavail, bsize } = fs.statfsSync(dataDir())
      if (bavail * bsize < MIN_FREE) throw new Error('Less than 500 MB is free on the disk')
      assertReady(h.provider)
      const round = h.keep_round + 1
      const focus = chooseFocus(h.program_id, round)
      messageHunt(h.id, { text: roundText(round, focus), scope: [], target: '' }, { round, focus })
      run('UPDATE hunts SET keep_round = ?, keep_note = ? WHERE id = ?', round, focus.label, h.id)
      for (const id of focus.changes ?? []) run('UPDATE changes SET handled_at = ? WHERE id = ?', now(), id)
    } catch (e) {
      endKeeping(h.id, e instanceof Error ? e.message : String(e))
    }
  }
}
