import { handle, httpUrl, number, oneOf, text } from '@/lib/api.ts'
import { run } from '@/lib/db.ts'
import { seal } from '@/lib/secrets.ts'
import { PROVIDERS } from '@/lib/types.ts'

type Ctx = RouteContext<'/api/providers/[id]'>
const provider = async (ctx: Ctx) => oneOf((await ctx.params).id, 'Provider', PROVIDERS.map((p) => p.id))

export const PUT = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const id = await provider(ctx)
    const b = await request.json()
    const key = text(b.key ?? '', 'API key', 1000)
    const price = (v: unknown, f: string) => (v === '' || v == null ? null : number(v, f, 0, 10_000, false))
    run(`INSERT INTO providers (id, base_url, key_enc, model, price_in, price_out) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET base_url = excluded.base_url, key_enc = COALESCE(excluded.key_enc, key_enc),
      model = excluded.model, price_in = excluded.price_in, price_out = excluded.price_out`,
      id, id === 'custom' ? httpUrl(text(b.base_url ?? '', 'Base URL', 2000), 'Base URL') || null : null,
      key ? seal(key) : null, text(b.model ?? '', 'Model', 200), price(b.price_in, 'Input price'), price(b.price_out, 'Output price'))
  })

export const DELETE = (_: Request, ctx: Ctx) =>
  handle(async () => {
    const id = await provider(ctx)
    if (id === 'claude-code') run('DELETE FROM providers WHERE id = ?', id)
    else run('UPDATE providers SET key_enc = NULL WHERE id = ?', id)
  })
