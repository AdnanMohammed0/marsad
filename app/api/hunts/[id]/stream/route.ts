import { all, get } from '@/lib/db.ts'
import { idOf } from '@/lib/api.ts'
import { bus } from '@/lib/engine.ts'
import type { Approval, Hunt, HuntEvent } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, ctx: RouteContext<'/api/hunts/[id]/stream'>) {
  const id = await idOf(ctx)
  let last = Number(request.headers.get('last-event-id') ?? new URL(request.url).searchParams.get('after') ?? 0)
  const enc = new TextEncoder()
  let close = () => {}
  const stream = new ReadableStream({
    start(c) {
      // Always read from the database, so nothing is lost between page load and connection.
      const push = () => {
        const events = all<HuntEvent>('SELECT * FROM events WHERE hunt_id = ? AND id > ? ORDER BY id', id, last)
        if (events.length) last = events.at(-1)!.id
        const hunt = get<Hunt>('SELECT * FROM hunts WHERE id = ?', id)
        const approval = get<Approval>(`SELECT * FROM approvals WHERE hunt_id = ? AND status = 'pending'`, id) ?? null
        c.enqueue(enc.encode(`id: ${last}\ndata: ${JSON.stringify({ events, hunt, approval })}\n\n`))
      }
      const beat = setInterval(() => c.enqueue(enc.encode(': keep-alive\n\n')), 15_000)
      close = () => {
        clearInterval(beat)
        bus.off(`hunt:${id}`, push)
      }
      bus.on(`hunt:${id}`, push)
      push()
    },
    cancel: () => close(),
  })
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' } })
}
