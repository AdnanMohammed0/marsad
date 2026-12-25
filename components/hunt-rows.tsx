'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Zap } from 'lucide-react'
import type { Hunt, Severity } from '@/lib/types.ts'
import { date, duration, SeverityTag, StatusTag } from './ui.tsx'

export type Row = Pick<Hunt, 'id' | 'target' | 'status' | 'kind' | 'finding_id' | 'requests' | 'approval_mode' | 'started_at' | 'ended_at' | 'created_at'> & { program: string; found: { severity: Severity; n: number }[] }
const SHOW = {
  all: { label: 'All', test: () => true },
  active: { label: 'Active', test: (h: Row) => ['queued', 'running', 'waiting'].includes(h.status) },
  findings: { label: 'With findings', test: (h: Row) => h.found.length > 0 },
  checks: { label: 'Checks', test: (h: Row) => h.kind === 'verify' },
  failed: { label: 'Failed or stopped', test: (h: Row) => ['failed', 'stopped'].includes(h.status) },
}

export function HuntRows({ rows, filters }: { rows: Row[]; filters: boolean }) {
  const [show, setShow] = useState<keyof typeof SHOW>('all')
  const [q, setQ] = useState('')
  const [program, setProgram] = useState('')
  const list = rows.filter((h) => SHOW[show].test(h) && (!program || h.program === program) && `#${h.id} ${h.target} ${h.program}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      {filters && <div className="filters" style={{ marginBottom: 20 }}>
        <input type="search" aria-label="Search hunts" placeholder="Search by target, program or number" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Program" value={program} onChange={(e) => setProgram(e.target.value)}><option value="">All programs</option>{[...new Set(rows.map((r) => r.program))].sort().map((p) => <option key={p}>{p}</option>)}</select>
        <div className="seg">{(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{SHOW[k].label}</button>)}</div>
      </div>}
      {!list.length ? <p className="empty">No hunt matches these filters.</p> : <div className="scroll"><table>
        <thead><tr><th>Hunt</th><th>Target</th><th>Status</th><th>Findings</th><th>Requests</th><th>Duration</th><th>Started</th><th></th></tr></thead>
        <tbody>{list.map((h) => (
          <tr key={h.id}>
            <td className="num"><Link href={`/hunts/${h.id}`}>#{h.id}</Link></td>
            <td className="break"><Link href={`/hunts/${h.id}`}>{h.target}</Link><div className="muted small">{h.program}{h.kind === 'verify' && ` · Check of finding #${h.finding_id}`}{h.approval_mode === 'turbo' && <> · <Zap size={12} color="var(--high)" style={{ verticalAlign: '-1px' }} /> Turbo</>}</div></td>
            <td><StatusTag status={h.status} /></td>
            <td>{h.found.length ? h.found.map((x) => <div key={x.severity} className="num">{x.n} <SeverityTag severity={x.severity} /></div>) : <span className="muted">None</span>}</td>
            <td className="num">{h.requests}</td>
            <td className="num" suppressHydrationWarning>{duration(h.started_at, h.ended_at)}</td>
            <td className="muted num" suppressHydrationWarning>{date(h.created_at)}</td>
            <td>{h.kind === 'hunt' && <Link className="small muted" href={`/hunts/new?from=${h.id}`}>Copy</Link>}</td>
          </tr>))}</tbody>
      </table></div>}
    </>
  )
}
