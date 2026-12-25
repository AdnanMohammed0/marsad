import { all, get, now, run } from './db.ts'
import { createHunt, type NewHunt } from './engine.ts'
import { assertReady } from './providers.ts'
import type { Hunt, Schedule } from './types.ts'

/** The next time after `from` at the given local clock time. Going through local dates keeps it right across clock changes. */
export function nextRun(time: string, weekday: number | null, from = new Date()): string {
  const [hour, minute] = time.split(':').map(Number)
  for (let day = 0; day < 9; day++) {
    const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + day, hour, minute)
    if (at > from && (weekday === null || at.getDay() === weekday)) return at.toISOString()
  }
  throw new Error('No next run found')
}

/** A run missed by more than this, because the app was closed, is skipped rather than started at an unexpected time. */
const LATE_MS = 30 * 60_000

export function startNow(s: Schedule): number {
  const last = s.last_hunt_id ? get<Hunt>('SELECT status FROM hunts WHERE id = ?', s.last_hunt_id) : undefined
  if (last && ['queued', 'running', 'waiting'].includes(last.status)) throw new Error('The previous hunt is still active')
  const hunt = JSON.parse(s.hunt) as NewHunt
  assertReady(hunt.provider)
  const id = createHunt(hunt)
  run('UPDATE schedules SET last_hunt_id = ?, last_note = NULL WHERE id = ?', id, s.id)
  return id
}

export function runDue(at = new Date()) {
  for (const s of all<Schedule>('SELECT * FROM schedules WHERE enabled = 1 AND next_run <= ?', at.toISOString())) {
    // Moving next_run is also the claim, so two copies of the app cannot both start the same run.
    if (!run('UPDATE schedules SET next_run = ? WHERE id = ? AND next_run = ?', nextRun(s.time, s.weekday, at), s.id, s.next_run).changes) continue
    const note = (text: string) => run('UPDATE schedules SET last_note = ? WHERE id = ?', `${now().slice(0, 10)}: ${text}`, s.id)
    if (at.getTime() - Date.parse(s.next_run) > LATE_MS) { note('Skipped, because the app was closed at that time'); continue }
    try {
      startNow(s)
    } catch (e) {
      note(`Not started. ${e instanceof Error ? e.message : e}`)
    }
  }
}
