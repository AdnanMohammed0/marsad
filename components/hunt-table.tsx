import Link from 'next/link'
import { all } from '@/lib/db.ts'
import type { Finding, Hunt } from '@/lib/types.ts'
import { HuntRows, type Row } from './hunt-rows.tsx'

export function HuntTable({ limit = 500, filters = false }: { limit?: number; filters?: boolean }) {
  const hunts = all<Omit<Row, 'found'>>(`SELECT h.id, h.target, h.status, h.kind, h.finding_id, h.requests, h.approval_mode, h.started_at, h.ended_at, h.created_at, p.name AS program
    FROM hunts h JOIN programs p ON p.id = h.program_id WHERE h.kind != 'sub' ORDER BY h.id DESC LIMIT ?`, limit)
  if (!hunts.length)
    return <div className="empty"><p>No hunts yet. Add a program with its scope, then start the first one.</p><Link className="btn" href="/programs/new">Add a program</Link></div>
  const found = all<Pick<Finding, 'severity'> & { hunt_id: Hunt['id']; n: number }>(`SELECT COALESCE(h.parent_id, h.id) AS hunt_id, f.severity, COUNT(*) AS n FROM findings f JOIN hunts h ON h.id = f.hunt_id WHERE f.status != 'dismissed' GROUP BY 1, 2 ORDER BY MAX(f.cvss) DESC`)
  return <HuntRows filters={filters} rows={hunts.map((h) => ({ ...h, found: found.filter((f) => f.hunt_id === h.id).map(({ severity, n }) => ({ severity, n })) }))} />
}
