'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Copy, Image as Picture, Repeat, X } from 'lucide-react'
import { api } from './client.ts'
import type { HttpLog } from '@/lib/types.ts'

const LONG = 200_000
const lines = (j: string | null) => Object.entries(JSON.parse(j ?? '{}')).map(([k, v]) => `${k}: ${v}`).join('\n')
function pretty(body: string | null): string {
  if (!body || !/^\s*[[{]/.test(body)) return body ?? ''
  try { return JSON.stringify(JSON.parse(body), null, 2) } catch { return body }
}
const quote = (v: string) => `'${v.replaceAll("'", "'\\''")}'`
const curl = (r: HttpLog) => ['curl', '--path-as-is', '-i', ...(r.method === 'HEAD' ? ['-I'] : ['-X', r.method]), quote(r.url),
  ...Object.entries(JSON.parse(r.req_headers)).flatMap(([k, v]) => ['-H', quote(`${k}: ${v}`)]), ...(r.req_body ? ['--data-raw', quote(r.req_body)] : [])].join(' ')

function Marked({ text, find }: { text: string; find: string }) {
  if (!find) return text
  const parts = text.split(new RegExp(`(${find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'))
  if (parts.length > 4001) parts.splice(4000, Infinity, parts.slice(4000).join(''))
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))
}

export function Inspector({ id, onClose }: { id: number; onClose: () => void }) {
  const [row, setRow] = useState<HttpLog>()
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'Response' | 'Request'>('Response')
  const [heads, setHeads] = useState(false)
  const [find, setFind] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let stale = false
    setCopied(false)
    api<HttpLog>(`/api/http/${id}`).then((r) => { if (!stale) { setRow(r); setError('') } }, (e) => { if (!stale) setError(e.message) })
    return () => { stale = true }
  }, [id])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const body = row ? (tab === 'Request' ? pretty(row.req_body) : row.error ?? pretty(row.res_body)).slice(0, LONG) : ''
  const hits = find ? body.toLowerCase().split(find.toLowerCase()).length - 1 : 0
  return (
    <section className="inspect" aria-label={`Request ${id}`}>
      <div className="head"><h2>Request {id}</h2><button className="btn icon slight" aria-label="Close" onClick={onClose}><X /></button></div>
      {error && <p className="error">{error}</p>}
      {row && <>
        <p className="mono break">{row.method} {row.url}</p>
        <div className="actions"><span className="num">{row.error ? <span className="error">Failed</span> : <b>{row.status}</b>}{row.duration_ms !== null && <span className="muted"> in {row.duration_ms} ms</span>}</span>
          <button className="btn slight" title="Includes its cookies and tokens" onClick={() => navigator.clipboard.writeText(curl(row)).then(() => setCopied(true), (e) => setError(e.message))}><Copy />{copied ? 'Copied' : 'Copy as cURL'}</button>
          <a className="btn slight" title="Tokens and cookies are hidden" href={`/api/http/${id}/image`} download={`request-${id}.png`}><Picture />Image</a>
          <Link className="btn slight" href={`/repeater?from=${id}`}><Repeat />Repeater</Link></div>
        <div className="tabs" role="tablist">{(['Response', 'Request'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div>
        <details open={heads} onToggle={(e) => setHeads(e.currentTarget.open)}><summary className="muted small">Headers</summary><pre style={{ marginTop: 8 }}>{lines(tab === 'Request' ? row.req_headers : row.res_headers)}</pre></details>
        {body ? <><div className="filters"><input type="search" aria-label="Find in the body" placeholder="Find in the body" value={find} onChange={(e) => setFind(e.target.value)} />{find && <span className="muted small num">{hits} {hits === 1 ? 'match' : 'matches'}</span>}</div><pre><Marked text={body} find={find} /></pre></> : <p className="muted">No body.</p>}
      </>}
    </section>
  )
}
