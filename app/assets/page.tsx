import Link from 'next/link'
import { all } from '@/lib/db.ts'
import type { Program } from '@/lib/types.ts'

export const metadata = { title: 'Assets' }
export default function Assets() {
  const programs = all<Program>('SELECT * FROM programs ORDER BY name')
  const contacted = all<{ program_id: number; url: string }>('SELECT DISTINCT h.program_id, l.url FROM http_log l JOIN hunts h ON h.id = l.hunt_id WHERE l.status IS NOT NULL')
  const rows = programs.flatMap((p) => [
    ...p.in_scope.split('\n').map((r) => ({ p, r, kind: 'In scope' })),
    ...p.out_scope.split('\n').filter(Boolean).map((r) => ({ p, r, kind: 'Out of scope' })),
    ...[...new Set(contacted.filter((c) => c.program_id === p.id).map((c) => new URL(c.url).origin))].map((r) => ({ p, r, kind: 'Contacted' })),
  ])
  return (
    <>
      <h1>Assets</h1>
      <section className="card">
        {!rows.length ? <div className="empty"><p>Scope rules and the hosts your hunts contacted appear here.</p></div> : (
          <div className="scroll"><table><thead><tr><th>Asset</th><th>Type</th><th>Program</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={`${x.p.id}${x.kind}${x.r}`}><td className="mono break">{x.r}</td><td>{x.kind}</td><td><Link href={`/programs/${x.p.id}`}>{x.p.name}</Link></td></tr>)}</tbody></table></div>)}
      </section>
    </>
  )
}
