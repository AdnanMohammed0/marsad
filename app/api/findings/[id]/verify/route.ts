import { handle, idOf, oneOf, required } from '@/lib/api.ts'
import { verifyFinding } from '@/lib/engine.ts'
import { assertReady } from '@/lib/providers.ts'
import { PROVIDERS } from '@/lib/types.ts'

export const POST = (request: Request, ctx: RouteContext<'/api/findings/[id]/verify'>) =>
  handle(async () => {
    const b = await request.json()
    const provider = oneOf(b.provider, 'Provider', PROVIDERS.map((p) => p.id))
    assertReady(provider)
    return { id: verifyFinding(await idOf(ctx), { provider, model: required(b.model, 'Model', 200) }) }
  })
