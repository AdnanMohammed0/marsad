import { handle } from '@/lib/api.ts'
import { createHunt } from '@/lib/engine.ts'
import { huntInput } from '@/lib/hunt-input.ts'

export const POST = (request: Request) => handle(async () => ({ id: createHunt(huntInput(await request.json())) }))
