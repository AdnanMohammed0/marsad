import { handle, idOf } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'
import type { HttpLog } from '@/lib/types.ts'

export const GET = (_: Request, ctx: RouteContext<'/api/http/[id]'>) =>
  handle(async () => {
    const row = get<HttpLog>('SELECT * FROM http_log WHERE id = ?', await idOf(ctx))
    if (!row) throw new Error('Request not found')
    return row
  })
