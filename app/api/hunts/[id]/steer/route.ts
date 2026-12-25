import { handle, idOf, required } from '@/lib/api.ts'
import { steerHunt } from '@/lib/engine.ts'

export const POST = (request: Request, ctx: RouteContext<'/api/hunts/[id]/steer'>) =>
  handle(async () => steerHunt(await idOf(ctx), required((await request.json()).text, 'Message', 4000)))
