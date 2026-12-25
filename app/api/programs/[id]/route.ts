import { handle, idOf, programInput } from '@/lib/api.ts'
import { get, run } from '@/lib/db.ts'

type Ctx = RouteContext<'/api/programs/[id]'>

export const PUT = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const p = programInput(await request.json())
    const id = await idOf(ctx)
    const r = run(`UPDATE programs SET name = ?, platform = ?, policy_url = ?, notes = ?, in_scope = ?, out_scope = ?, rps = ?,
      ident_headers = ?, asset_hosts = ?, automation_confirmed_at = ?, accounts_allowed = ?, account_email = ? WHERE id = ?`,
      p.name, p.platform, p.policy_url, p.notes, p.in_scope, p.out_scope, p.rps, p.ident_headers, p.asset_hosts, p.automation_confirmed_at, p.accounts_allowed, p.account_email, id)
    if (!r.changes) throw new Error('Program not found')
    return { id }
  })

export const DELETE = (_: Request, ctx: Ctx) =>
  handle(async () => {
    const id = await idOf(ctx)
    if (get('SELECT id FROM hunts WHERE program_id = ?', id)) throw new Error('This program has hunts, so its record is kept')
    for (const table of ['accounts', 'coverage', 'scripts', 'changes']) run(`DELETE FROM ${table} WHERE program_id = ?`, id)
    run('DELETE FROM programs WHERE id = ?', id)
  })
