import { get } from '@/lib/db.ts'
import { idOf } from '@/lib/api.ts'
import { markdown } from '@/lib/report.ts'
import type { Finding } from '@/lib/types.ts'

export async function GET(_: Request, ctx: RouteContext<'/api/findings/[id]/export'>) {
  const f = get<Finding>('SELECT * FROM findings WHERE id = ?', await idOf(ctx))
  if (!f) return new Response('Not found', { status: 404 })
  return new Response(markdown(f), {
    headers: { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="finding-${f.id}.md"` },
  })
}
