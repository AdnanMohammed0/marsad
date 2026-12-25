import { handle, idOf } from '@/lib/api.ts'
import { run } from '@/lib/db.ts'

export const DELETE = (_: Request, ctx: { params: Promise<{ id: string }> }) => handle(async () => { run('DELETE FROM memories WHERE id = ?', await idOf(ctx)) })
