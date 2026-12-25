import { handle, idOf } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'
import { startNow } from '@/lib/schedule.ts'
import type { Schedule } from '@/lib/types.ts'

export const POST = (_: Request, ctx: { params: Promise<{ id: string }> }) =>
  handle(async () => {
    const s = get<Schedule>('SELECT * FROM schedules WHERE id = ?', await idOf(ctx))
    if (!s) throw new Error('Schedule not found')
    return { id: startNow(s) }
  })
