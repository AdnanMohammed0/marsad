import { handle, idOf } from '@/lib/api.ts'
import { run } from '@/lib/db.ts'

type Ctx = RouteContext<'/api/mcp/[id]'>

/** Tools the user trusts to run without asking each time. */
export const PATCH = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const list = (await request.json()).auto_tools
    if (!Array.isArray(list) || !list.every((t) => typeof t === 'string')) throw new Error('Tool list is not valid')
    run('UPDATE mcp_servers SET auto_tools = ? WHERE id = ?', JSON.stringify(list), await idOf(ctx))
  })

export const DELETE = (_: Request, ctx: Ctx) => handle(async () => void run('DELETE FROM mcp_servers WHERE id = ?', await idOf(ctx)))
