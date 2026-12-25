import { handle, idOf } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'
import { openMcp } from '@/lib/mcp.ts'
import type { McpServer } from '@/lib/types.ts'

/** Starts the server, so this is a POST and only runs when the user asks for it. */
export const POST = (request: Request, ctx: RouteContext<'/api/mcp/[id]/tools'>) =>
  handle(async () => {
    const s = get<McpServer>('SELECT * FROM mcp_servers WHERE id = ?', await idOf(ctx))
    if (!s) throw new Error('Server not found')
    const link = await openMcp([s], request.signal)
    await link.close()
    return { tools: link.tools.map((t) => ({ name: t.remote, description: t.description })) }
  })
