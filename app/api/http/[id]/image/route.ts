import { idOf } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'
import { evidenceImage } from '@/lib/evidence.ts'
import type { HttpLog } from '@/lib/types.ts'

export async function GET(_: Request, ctx: RouteContext<'/api/http/[id]/image'>) {
  const id = await idOf(ctx)
  const row = Number.isInteger(id) ? get<HttpLog & { program_id: number }>('SELECT l.*, h.program_id FROM http_log l JOIN hunts h ON h.id = l.hunt_id WHERE l.id = ?', id) : undefined
  if (!row) return new Response('Not found', { status: 404 })
  try {
    return new Response(new Uint8Array(await evidenceImage(row, row.program_id)), { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=600' } })
  } catch (e) {
    return new Response(e instanceof Error ? e.message : 'The image could not be made', { status: 500 })
  }
}
