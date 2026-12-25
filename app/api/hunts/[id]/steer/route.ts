import { handle, httpUrl, idOf, text } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'
import { messageHunt } from '@/lib/engine.ts'
import { assertReady } from '@/lib/providers.ts'
import type { Hunt } from '@/lib/types.ts'

export const POST = (request: Request, ctx: RouteContext<'/api/hunts/[id]/steer'>) =>
  handle(async () => {
    const id = await idOf(ctx)
    const b = await request.json()
    const h = get<Hunt>('SELECT * FROM hunts WHERE id = ?', id)
    if (h) assertReady(h.provider)
    messageHunt(id, {
      text: text(b.text ?? '', 'Message', 4000),
      scope: text(b.scope ?? '', 'New in-scope rules').split('\n').map((l) => l.trim()).filter(Boolean),
      target: httpUrl(text(b.target ?? '', 'New target URL', 2000), 'New target URL'),
    })
    return get<Hunt>('SELECT * FROM hunts WHERE id = ?', id)
  })
