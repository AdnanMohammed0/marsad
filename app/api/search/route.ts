import { handle } from '@/lib/api.ts'
import { all } from '@/lib/db.ts'

export const dynamic = 'force-dynamic'
export const GET = (request: Request) =>
  handle(() => {
    const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 100)
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
    const id = /^#?(\d+)$/.exec(q)?.[1] ?? '0'
    return [
      ...all(`SELECT 'hunt' AS kind, h.id, h.target AS title, p.name AS detail FROM hunts h JOIN programs p ON p.id = h.program_id
        WHERE h.kind != 'sub' AND (h.id = CAST(?1 AS INTEGER) OR h.target LIKE ?2 ESCAPE '\\' OR h.objective LIKE ?2 ESCAPE '\\' OR p.name LIKE ?2 ESCAPE '\\') ORDER BY h.id = CAST(?1 AS INTEGER) DESC, h.id DESC LIMIT 6`, id, like),
      ...all(`SELECT 'finding' AS kind, id, title, severity AS detail FROM findings WHERE id = CAST(?1 AS INTEGER) OR title LIKE ?2 ESCAPE '\\' OR endpoint LIKE ?2 ESCAPE '\\' OR weakness LIKE ?2 ESCAPE '\\' ORDER BY cvss DESC, id DESC LIMIT 6`, id, like),
      ...all(`SELECT 'program' AS kind, id, name AS title, platform AS detail FROM programs WHERE name LIKE ?1 ESCAPE '\\' OR in_scope LIKE ?1 ESCAPE '\\' ORDER BY name LIMIT 4`, like),
    ]
  })
