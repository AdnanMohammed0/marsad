import { handle, idOf } from '@/lib/api.ts'
import { get, run } from '@/lib/db.ts'
import { nextRun } from '@/lib/schedule.ts'
import type { Schedule } from '@/lib/types.ts'

type Ctx = { params: Promise<{ id: string }> }

export const PATCH = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const s = get<Schedule>('SELECT * FROM schedules WHERE id = ?', await idOf(ctx))
    if (!s) throw new Error('Schedule not found')
    const { enabled } = await request.json()
    // A schedule that was off must not start at once because its old time has passed.
    run('UPDATE schedules SET enabled = ?, next_run = ? WHERE id = ?', enabled ? 1 : 0, nextRun(s.time, s.weekday), s.id)
  })
export const DELETE = (_: Request, ctx: Ctx) => handle(async () => { run('DELETE FROM schedules WHERE id = ?', await idOf(ctx)) })
