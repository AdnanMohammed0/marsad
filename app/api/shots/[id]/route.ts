import fs from 'node:fs/promises'
import { idOf } from '@/lib/api.ts'
import { shotFile } from '@/lib/engine.ts'

export async function GET(_: Request, ctx: RouteContext<'/api/shots/[id]'>) {
  const id = await idOf(ctx)
  const image = Number.isInteger(id) ? await fs.readFile(/* turbopackIgnore: true */ shotFile(id)).catch(() => null) : null
  if (!image) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(image), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' } })
}
