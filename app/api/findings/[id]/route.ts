import { handle, idOf, number, oneOf, required } from '@/lib/api.ts'
import { get, run } from '@/lib/db.ts'
import { severityFor, type Finding } from '@/lib/types.ts'

type Ctx = RouteContext<'/api/findings/[id]'>

export const PATCH = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const status = oneOf((await request.json()).status, 'Status', ['unverified', 'confirmed', 'dismissed'])
    run('UPDATE findings SET status = ? WHERE id = ?', status, await idOf(ctx))
  })

/** The user's own edit of the report text. */
export const PUT = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const b = await request.json()
    const f = get<Finding>('SELECT * FROM findings WHERE id = ?', await idOf(ctx))
    if (!f) throw new Error('Finding not found')
    const cvss = number(b.cvss, 'CVSS', 0, 10, false)
    const evidence = [...new Set(required(b.evidence, 'Evidence').split(/[\s,]+/).filter(Boolean).map((n) => number(n, 'Request id', 1, Number.MAX_SAFE_INTEGER)))]
    for (const id of evidence)
      if (!get('SELECT id FROM http_log WHERE id = ? AND hunt_id = ? AND status IS NOT NULL', id, f.hunt_id)) throw new Error(`Request ${id} is not an answered request of hunt #${f.hunt_id}`)
    run('UPDATE findings SET title = ?, cvss = ?, severity = ?, weakness = ?, endpoint = ?, description = ?, impact = ?, reproduction = ?, evidence = ? WHERE id = ?',
      required(b.title, 'Title', 300), cvss, severityFor(cvss), required(b.weakness, 'Weakness', 300), required(b.endpoint, 'Affected', 2000),
      required(b.description, 'Description'), required(b.impact, 'Impact'), required(b.reproduction, 'Steps to reproduce'), JSON.stringify(evidence), f.id)
  })
