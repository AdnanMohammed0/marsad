'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Inspector } from '@/components/inspector.tsx'
import { date } from '@/components/ui.tsx'
import type { HttpLog } from '@/lib/types.ts'

export type Row = Pick<HttpLog, 'id' | 'hunt_id' | 'method' | 'url' | 'status' | 'duration_ms' | 'source' | 'created_at'> & { size: number | null }
type Query = { find: string; program: string; method: string; status: string; hunt: string }

export function Traffic({ rows, total, page, pages, query, programs }: { rows: Row[]; total: number; page: number; pages: number; query: Query; programs: { id: number; name: string }[] }) {
  const router = useRouter()
  const [open, setOpen] = useState<number>()
  const url = (over: Partial<Query> & { page?: number }) => `/traffic?${new URLSearchParams(Object.entries({ ...query, ...over }).filter(([, v]) => v).map(([k, v]) => [k, String(v)]))}`
  const pick = (k: keyof Query) => (e: React.ChangeEvent<HTMLSelectElement>) => router.push(url({ [k]: e.target.value }))
  return (
    <>
      <div className="head"><div><h1>Traffic</h1><p className="muted">Every request your hunts sent, newest first.</p></div><span className="muted num">{total.toLocaleString('en')} {total === 1 ? 'request' : 'requests'}</span></div>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); router.push(url({ find: String(new FormData(e.currentTarget).get('find')) })) }}>
        <input key={query.find} type="search" name="find" aria-label="Search" placeholder="Search URLs and request bodies, then press Enter" defaultValue={query.find} />
        <select aria-label="Program" value={query.program} onChange={pick('program')}><option value="">All programs</option>{programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select aria-label="Method" value={query.method} onChange={pick('method')}><option value="">Any method</option>{['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => <option key={m}>{m}</option>)}</select>
        <select aria-label="Status" value={query.status} onChange={pick('status')}><option value="">Any status</option>{['2', '3', '4', '5'].map((s) => <option key={s} value={s}>{s}00 to {s}99</option>)}<option value="failed">Failed</option></select>
        {Object.values(query).some(Boolean) && <Link className="btn" href="/traffic">Clear{query.hunt && ` hunt #${query.hunt}`}</Link>}
      </form>
      <div className={open === undefined ? '' : 'hunt wide'}>
        <div>
          {!rows.length ? <p className="empty">{total || Object.values(query).some(Boolean) ? 'No request matches.' : 'No hunt has sent a request yet.'}</p> : <div className="scroll"><table className="reqs">
            <thead><tr><th>Id</th><th>Request</th><th>Status</th><th>Size</th><th>Time</th><th>Hunt</th>{open === undefined && <th>Sent</th>}</tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className={open === r.id ? 'sel' : ''}><td className="num muted">{r.id}</td><td><button className="mono" onClick={() => setOpen(r.id)}>{r.method} {r.url}</button></td>
                <td className="num">{r.status ?? <span className="error">Failed</span>}</td><td className="num muted">{r.size?.toLocaleString('en') ?? ''}</td><td className="num muted" style={{ whiteSpace: 'nowrap' }}>{r.duration_ms === null ? '' : `${r.duration_ms} ms`}</td>
                <td className="num"><Link href={`/hunts/${r.hunt_id}`}>#{r.hunt_id}</Link></td>{open === undefined && <td className="muted num" style={{ whiteSpace: 'nowrap' }} suppressHydrationWarning>{date(r.created_at)}</td>}</tr>))}</tbody>
          </table></div>}
          {pages > 1 && <div className="actions" style={{ marginTop: 16 }}>{page > 1 && <Link className="btn" href={url({ page: page - 1 })}>Newer</Link>}<span className="muted num">Page {page} of {pages}</span>{page < pages && <Link className="btn" href={url({ page: page + 1 })}>Older</Link>}</div>}
        </div>
        {open !== undefined && <div className="work"><Inspector id={open} onClose={() => setOpen(undefined)} /></div>}
      </div>
    </>
  )
}
