import { handle, idOf, oneOf } from '@/lib/api.ts'
import { decide } from '@/lib/engine.ts'

export const POST = (request: Request, ctx: RouteContext<'/api/approvals/[id]'>) =>
  handle(async () => decide(await idOf(ctx), oneOf((await request.json()).decision, 'Decision', ['approve', 'always', 'deny'])))
