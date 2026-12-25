import { handle, oneOf } from '@/lib/api.ts'
import { listModels } from '@/lib/providers.ts'
import { PROVIDERS } from '@/lib/types.ts'

export const dynamic = 'force-dynamic'
export const GET = (_: Request, ctx: RouteContext<'/api/providers/[id]/models'>) =>
  handle(async () => ({ models: await listModels(oneOf((await ctx.params).id, 'Provider', PROVIDERS.map((p) => p.id))) }))
