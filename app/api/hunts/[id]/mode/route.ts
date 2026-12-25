import { handle, idOf, oneOf } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'
import { setMode } from '@/lib/engine.ts'
import type { Hunt } from '@/lib/types.ts'

export const POST = (request: Request, ctx: RouteContext<'/api/hunts/[id]/mode'>) =>
  handle(async () => {
    const id = await idOf(ctx)
    setMode(id, oneOf((await request.json()).mode, 'Mode', ['writes', 'all', 'turbo']))
    return get<Hunt>('SELECT * FROM hunts WHERE id = ?', id)
  })
