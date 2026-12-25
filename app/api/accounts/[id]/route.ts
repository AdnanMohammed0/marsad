import { passwordOf } from '@/lib/accounts.ts'
import { BadRequest, handle, idOf } from '@/lib/api.ts'
import { get, run } from '@/lib/db.ts'
import type { Account } from '@/lib/types.ts'

type Ctx = RouteContext<'/api/accounts/[id]'>

export const GET = (_: Request, ctx: Ctx) =>
  handle(async () => {
    const a = get<Account>('SELECT * FROM accounts WHERE id = ?', await idOf(ctx))
    if (!a) throw new BadRequest('Account not found')
    return { password: passwordOf(a) }
  })

export const DELETE = (_: Request, ctx: Ctx) => handle(async () => { run('DELETE FROM accounts WHERE id = ?', await idOf(ctx)) })
