import { handle, idOf } from '@/lib/api.ts'
import { stopHunt } from '@/lib/engine.ts'

export const POST = (_: Request, ctx: RouteContext<'/api/hunts/[id]/stop'>) => handle(async () => stopHunt(await idOf(ctx)))
