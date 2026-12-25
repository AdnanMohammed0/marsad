import { all, get } from '@/lib/db.ts'
import { METHODS } from '@/lib/http-guard.ts'
import type { Program } from '@/lib/types.ts'
import { Traffic, type Row } from './view.tsx'

export const metadata = { title: 'Traffic' }
const SIZE = 100

export default async function Page({ searchParams }: PageProps<'/traffic'>) {
  const s = await searchParams
  const one = (k: string) => (typeof s[k] === 'string' ? s[k].slice(0, 300) : '')
  const q = { find: one('find'), program: one('program'), method: one('method'), status: one('status'), hunt: one('hunt') }
  const where: string[] = []
  const args: (string | number)[] = []
  if (q.find) { where.push(`(l.url LIKE ? ESCAPE '\\' OR l.req_body LIKE ? ESCAPE '\\')`); const like = `%${q.find.replace(/[\\%_]/g, '\\$&')}%`; args.push(like, like) }
  if (Number(q.program)) { where.push('h.program_id = ?'); args.push(Number(q.program)) }
  if (Number(q.hunt)) { where.push('l.hunt_id = ?'); args.push(Number(q.hunt)) }
  if ((METHODS as readonly string[]).includes(q.method)) { where.push('l.method = ?'); args.push(q.method) }
  if (/^[2-5]$/.test(q.status)) { where.push('l.status BETWEEN ? AND ?'); args.push(Number(q.status) * 100, Number(q.status) * 100 + 99) }
  if (q.status === 'failed') where.push('l.status IS NULL')
  const from = `FROM http_log l JOIN hunts h ON h.id = l.hunt_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...args)!.n
  const pages = Math.max(1, Math.ceil(total / SIZE))
  const page = Math.min(pages, Math.max(1, Math.floor(Number(one('page'))) || 1))
  const rows = all<Row>(`SELECT l.id, l.hunt_id, l.method, l.url, l.status, l.duration_ms, l.source, l.created_at, LENGTH(l.res_body) AS size ${from} ORDER BY l.id DESC LIMIT ${SIZE} OFFSET ${(page - 1) * SIZE}`, ...args)
  return <Traffic rows={rows} total={total} page={page} pages={pages} query={q} programs={all<Pick<Program, 'id' | 'name'>>('SELECT id, name FROM programs ORDER BY name')} />
}
