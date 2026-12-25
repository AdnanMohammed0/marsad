import { handle, programInput } from '@/lib/api.ts'
import { insert, now } from '@/lib/db.ts'

export const POST = (request: Request) =>
  handle(async () => ({ id: insert('programs', { ...programInput(await request.json()), created_at: now() }) }))
