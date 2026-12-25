import Link from 'next/link'
import { all } from '@/lib/db.ts'
import type { Finding } from '@/lib/types.ts'
import { date, REVIEW, SeverityTag, VerdictTag } from '@/components/ui.tsx'

export const metadata = { title: 'Findings' }
export default function Findings() {
  const rows = all<Finding & { program: string }>(`SELECT f.*, p.name AS program FROM findings f JOIN programs p ON p.id = f.program_id
    ORDER BY f.status = 'dismissed', f.cvss DESC, f.id DESC`)
  return (
    <>
      <h1>Findings</h1>
      <section className="card">
        {!rows.length ? <div className="empty"><p>Nothing recorded yet. Findings from hunts appear here for your review.</p></div> : (
          <div className="scroll"><table>
            <thead><tr><th>Finding</th><th>Severity</th><th>CVSS</th><th>Second agent</th><th>Review</th><th>Hunt</th><th>Recorded</th></tr></thead>
            <tbody>{rows.map((f) => (
              <tr key={f.id}>
                <td className="break"><Link href={`/findings/${f.id}`}>{f.title}</Link><div className="muted small">{f.program}</div></td>
                <td><SeverityTag severity={f.severity} /></td><td className="num">{f.cvss.toFixed(1)}</td><td>{f.verdict ? <VerdictTag verdict={f.verdict} /> : <span className="muted">Not checked</span>}</td><td>{REVIEW[f.status]}</td>
                <td className="num"><Link href={`/hunts/${f.hunt_id}`}>#{f.hunt_id}</Link></td><td className="muted num">{date(f.created_at)}</td>
              </tr>))}</tbody>
          </table></div>)}
      </section>
    </>
  )
}
