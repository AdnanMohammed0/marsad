import { addAccount } from '@/lib/accounts.ts'
import { BadRequest, handle, idOf, required, text } from '@/lib/api.ts'
import { get } from '@/lib/db.ts'

export const POST = (request: Request, ctx: RouteContext<'/api/programs/[id]/accounts'>) =>
  handle(async () => {
    const id = await idOf(ctx)
    if (!get('SELECT id FROM programs WHERE id = ?', id)) throw new BadRequest('Program not found')
    const b = await request.json()
    return { id: addAccount(id, { label: required(b.label, 'Label', 100), username: required(b.username, 'Username', 200), email: text(b.email ?? '', 'Email', 200), password: required(b.password, 'Password', 500), note: text(b.note ?? '', 'Note', 500) }, null) }
  })
