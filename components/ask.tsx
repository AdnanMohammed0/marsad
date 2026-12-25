'use client'
import { useState } from 'react'
import { Zap } from 'lucide-react'
import { api } from './client.ts'
import type { Approval } from '@/lib/types.ts'

/** One waiting request or tool call. lead is the hunt whose Turbo switch covers it. */
export function Ask({ a, lead, onError, title }: { a: Approval; lead: number; onError: (e: string) => void; title?: React.ReactNode }) {
  const [sent, setSent] = useState(false)
  const r = JSON.parse(a.request)
  const headers = Object.entries(r.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n')
  const post = (url: string, body: unknown) => { setSent(true); api(url, 'POST', body).then(() => onError(''), (e) => { onError(e.message); setSent(false) }) }
  const send = (decision: 'approve' | 'always' | 'deny') => post(`/api/approvals/${a.id}`, { decision })
  return (
    <section className="card ask" role="alert">
      <div className="head"><h2>{r.tool ? 'Approve this tool call?' : 'Approve this request?'}</h2>{title}</div>
      <p className="break">{a.why}. The agent says: {a.purpose}</p>
      {r.tool ? <pre>{`${r.server}: ${r.tool}\n${JSON.stringify(r.arguments, null, 2)}`}</pre> : <pre>{`${r.method} ${r.url}`}{headers && `\n${headers}`}{r.body && `\n\n${r.body}`}</pre>}
      <div className="actions">
        <button className="btn primary" disabled={sent} onClick={() => send('approve')}>Approve once</button>
        <button className="btn" disabled={sent} onClick={() => send('always')}>Allow for this hunt</button>
        <button className="btn" disabled={sent} onClick={() => send('deny')}>Deny</button>
        {!r.tool && <button className="btn" disabled={sent} title="Approves this and stops asking for the rest of the hunt" onClick={() => post(`/api/hunts/${lead}/mode`, { mode: 'turbo' })}><Zap color="var(--high)" />Turn on Turbo</button>}
      </div>
      <p className="hint break">“Allow for this hunt” covers every later {r.tool ? 'call to this tool' : <><span className="mono">{r.always}</span>, with any query or body</>}.</p>
    </section>
  )
}
