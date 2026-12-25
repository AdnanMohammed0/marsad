'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Columns3, List } from 'lucide-react'
import { api } from '@/components/client.ts'
import { date, REVIEW, SeverityTag, VerdictTag } from '@/components/ui.tsx'
import { SEVERITIES, type Finding } from '@/lib/types.ts'

export type Row = Pick<Finding, 'id' | 'title' | 'severity' | 'cvss' | 'verdict' | 'status' | 'hunt_id' | 'endpoint' | 'weakness' | 'created_at'> & { program: string }

export function Board({ rows }: { rows: Row[] }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [severity, setSeverity] = useState('')
  const [program, setProgram] = useState('')
  const [table, setTable] = useState(false)
  const [error, setError] = useState('')
  const list = rows.filter((f) => (!severity || f.severity === severity) && (!program || f.program === program) && `#${f.id} ${f.title} ${f.endpoint} ${f.weakness}`.toLowerCase().includes(q.trim().toLowerCase()))
  const set = (id: number, status: Finding['status']) => api(`/api/findings/${id}`, 'PATCH', { status }).then(() => { setError(''); router.refresh() }, (e) => setError(e.message))
  return (
    <>
      <div className="filters">
        <input type="search" aria-label="Search findings" placeholder="Search by title, endpoint or weakness" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">All severities</option>{SEVERITIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        <select aria-label="Program" value={program} onChange={(e) => setProgram(e.target.value)}><option value="">All programs</option>{[...new Set(rows.map((r) => r.program))].sort().map((p) => <option key={p}>{p}</option>)}</select>
        <button className="btn" onClick={() => setTable(!table)}>{table ? <Columns3 /> : <List />}{table ? 'Show as board' : 'Show as table'}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {table ? <section>{!list.length ? <p className="empty">No finding matches these filters.</p> : <div className="scroll"><table>
        <thead><tr><th>Finding</th><th>Severity</th><th>CVSS</th><th>Second agent</th><th>Review</th><th>Hunt</th><th>Recorded</th></tr></thead>
        <tbody>{list.map((f) => (
          <tr key={f.id}>
            <td className="break"><Link href={`/findings/${f.id}`}>{f.title}</Link><div className="muted small">{f.program}</div></td>
            <td><SeverityTag severity={f.severity} /></td><td className="num">{f.cvss.toFixed(1)}</td><td>{f.verdict ? <VerdictTag verdict={f.verdict} /> : <span className="muted">Not checked</span>}</td><td>{REVIEW[f.status]}</td>
            <td className="num"><Link href={`/hunts/${f.hunt_id}`}>#{f.hunt_id}</Link></td><td className="muted num" suppressHydrationWarning>{date(f.created_at)}</td>
          </tr>))}</tbody></table></div>}</section>
        : <div className="board">{(['unverified', 'confirmed', 'dismissed'] as const).map((s) => {
          const mine = list.filter((f) => f.status === s)
          return (
            <section key={s} className="lane"><h2>{REVIEW[s]}<span className="muted num">{mine.length}</span></h2>
              {!mine.length && <p className="muted small">{q || severity || program ? 'No match here.' : 'Empty.'}</p>}
              {mine.map((f) => (
                <article key={f.id} className="find" style={{ '--c': `var(--${f.severity})` } as React.CSSProperties}>
                  <div><div className="score">{f.cvss.toFixed(1)}</div><span className="small">{SEVERITIES.find((x) => x.id === f.severity)!.label.replace('Informational', 'Info')}</span></div>
                  <div><Link className="break" href={`/findings/${f.id}`}><b>{f.title}</b></Link>
                  <div className="muted small">{f.program} · <Link href={`/hunts/${f.hunt_id}`}>Hunt #{f.hunt_id}</Link></div>
                  <div className="small">{f.verdict ? <VerdictTag verdict={f.verdict} /> : <span className="muted">Not checked by a second agent</span>}</div>
                  <div className="actions">{s === 'unverified' ? <><button className="btn slight" onClick={() => set(f.id, 'confirmed')}>Confirm</button><button className="btn slight" onClick={() => set(f.id, 'dismissed')}>Dismiss</button></> : <button className="btn slight" onClick={() => set(f.id, 'unverified')}>Back to review</button>}</div></div>
                </article>))}
            </section>)
        })}</div>}
    </>
  )
}
