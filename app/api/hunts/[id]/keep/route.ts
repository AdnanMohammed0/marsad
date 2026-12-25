import { handle, idOf, number } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'
import { endKeeping } from '@/lib/engine.ts'
import { keepGoing } from '@/lib/keep.ts'
import type { Hunt } from '@/lib/types.ts'

export const POST = (request: Request, ctx: RouteContext<'/api/hunts/[id]/keep'>) =>
  handle(async () => {
    const id = await idOf(ctx)
    const b = await request.json()
    if (b.off) endKeeping(id, 'Turned off by you')
    else keepGoing(id, number(b.hours, 'Hours', 1, 336), number(b.per_day, 'Rounds a day', 0, 24))
    return get<Hunt>('SELECT * FROM hunts WHERE id = ?', id)
  })
