'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Ask } from '@/components/ask.tsx'
import { api } from '@/components/client.ts'
import { SeverityTag } from '@/components/ui.tsx'
import type { Approval, Finding } from '@/lib/types.ts'

export type Item = { hunt: number; lead: number; target: string; program: string; approval?: Approval; question?: { id: number; text: string } }

export function InboxView({ items, review }: { items: Item[]; review: Pick<Finding, 'id' | 'title' | 'severity' | 'cvss'>[] }) {
  const [error, setError] = useState('')
  return (
    <>
      <div><h1>Inbox</h1><p className="muted">Everything your hunts need from you, from all of them at once.</p></div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="home">
        <div className="stack" style={{ gap: 16 }}>
          {!items.length && <div className="card empty"><p>No hunt is waiting. Requests that need your approval and questions from agents appear here.</p></div>}
          {items.map((i) => {
            const from = <Link className="muted small break" href={`/hunts/${i.hunt}`}>Hunt #{i.hunt} · {i.program}</Link>
            return i.approval ? <Ask key={`a${i.approval.id}`} a={i.approval} lead={i.lead} onError={setError} title={from} /> : <Reply key={`q${i.question!.id}`} item={i} from={from} onError={setError} />
          })}
        </div>
        <section>
          <h2 style={{ marginBottom: 6 }}>Findings to review</h2>
          {review.length ? <div className="todo">{review.map((f) => <Link key={f.id} href={`/findings/${f.id}`}><span style={{ width: 110 }}><SeverityTag severity={f.severity} /></span><span className="grow break">{f.title}</span><span className="num muted">{f.cvss.toFixed(1)}</span></Link>)}</div> : <p className="muted">All findings are reviewed.</p>}
        </section>
      </div>
    </>
  )
}

function Reply({ item, from, onError }: { item: Item; from: React.ReactNode; onError: (e: string) => void }) {
  const [sent, setSent] = useState(false)
  return (
    <section className="card ask">
      <div className="head"><h2>The agent asks you</h2>{from}</div>
      <p className="pre">{item.question!.text}</p>
      <form className="steer" style={{ display: 'flex' }} onSubmit={(e) => { e.preventDefault(); setSent(true); api(`/api/hunts/${item.hunt}/steer`, 'POST', { text: new FormData(e.currentTarget).get('text') }).then(() => onError(''), (x) => { onError(x.message); setSent(false) }) }}>
        <input name="text" required aria-label="Your answer" placeholder="Your answer" autoComplete="off" maxLength={4000} /><button className="btn primary" disabled={sent}>Answer</button>
      </form>
    </section>
  )
}
