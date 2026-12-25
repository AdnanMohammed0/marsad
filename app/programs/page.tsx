import Link from 'next/link'
import { all } from '@/lib/db.ts'
import type { Program } from '@/lib/types.ts'

export const metadata = { title: 'Programs' }
export default function Programs() {
  const rows = all<Program & { hunts: number }>('SELECT p.*, (SELECT COUNT(*) FROM hunts WHERE program_id = p.id) AS hunts FROM programs p ORDER BY name')
  return (
    <>
      <div className="head"><h1>Programs</h1><div className="actions"><Link className="btn" href="/assets">All assets</Link><Link className="btn" href="/programs/new">Add a program</Link></div></div>
      <section className="card">
        {!rows.length ? <div className="empty"><p>A program holds the scope and rules that every hunt must follow.</p></div> : (
          <div className="scroll"><table>
            <thead><tr><th>Program</th><th>In scope</th><th>Rate</th><th>Automated testing</th><th>Hunts</th></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id}><td><Link href={`/programs/${p.id}`}>{p.name}</Link><div className="muted small">{p.platform}</div></td>
                <td className="mono break">{p.in_scope.split('\n').slice(0, 4).map((r) => <div key={r}>{r}</div>)}{p.in_scope.split('\n').length > 4 && <span className="muted">and {p.in_scope.split('\n').length - 4} more</span>}</td>
                <td className="num">{p.rps}/s</td><td>{p.automation_confirmed_at ? 'Confirmed' : <span className="error">Not confirmed</span>}</td><td className="num">{p.hunts}</td></tr>))}</tbody>
          </table></div>)}
      </section>
    </>
  )
}
