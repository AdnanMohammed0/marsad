import Link from 'next/link'
import { all } from '@/lib/db.ts'
import type { Finding, Hunt } from '@/lib/types.ts'
import { date, duration, SeverityTag, StatusTag } from './ui.tsx'

export function HuntTable({ limit = 500 }: { limit?: number }) {
  const hunts = all<Hunt & { program: string }>(`SELECT h.*, p.name AS program FROM hunts h JOIN programs p ON p.id = h.program_id WHERE h.kind != 'sub' ORDER BY h.id DESC LIMIT ?`, limit)
  if (!hunts.length)
    return <div className="empty"><p>No hunts yet. Add a program with its scope, then start the first one.</p><Link className="btn" href="/programs/new">Add a program</Link></div>
  const found = all<Pick<Finding, 'hunt_id' | 'severity'> & { n: number }>(`SELECT COALESCE(h.parent_id, h.id) AS hunt_id, f.severity, COUNT(*) AS n FROM findings f JOIN hunts h ON h.id = f.hunt_id WHERE f.status != 'dismissed' GROUP BY 1, 2 ORDER BY MAX(f.cvss) DESC`)
  return (
    <div className="scroll"><table>
      <thead><tr><th>Hunt</th><th>Target</th><th>Status</th><th>Findings</th><th>Requests</th><th>Duration</th><th>Started</th></tr></thead>
      <tbody>{hunts.map((h) => {
        const f = found.filter((x) => x.hunt_id === h.id)
        return (
          <tr key={h.id}>
            <td className="num"><Link href={`/hunts/${h.id}`}>#{h.id}</Link></td>
            <td className="break"><Link href={`/hunts/${h.id}`}>{h.target}</Link><div className="muted small">{h.program}{h.kind === 'verify' && ` · Check of finding #${h.finding_id}`}</div></td>
            <td><StatusTag status={h.status} /></td>
            <td>{f.length ? f.map((x) => <div key={x.severity} className="num">{x.n} <SeverityTag severity={x.severity} /></div>) : <span className="muted">None</span>}</td>
            <td className="num">{h.requests}</td>
            <td className="num">{duration(h.started_at, h.ended_at)}</td>
            <td className="muted num">{date(h.created_at)}</td>
          </tr>
        )
      })}</tbody>
    </table></div>
  )
}
