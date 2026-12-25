'use client'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Circle, CircleCheck, CircleDot, OctagonX } from 'lucide-react'
import { api } from '@/components/client.ts'
import { duration, SeverityTag, StatusTag, VerdictTag } from '@/components/ui.tsx'
import type { Approval, Hunt, HuntEvent, HttpLog } from '@/lib/types.ts'

type Snapshot = { hunt: Hunt; events: HuntEvent[]; approval: Approval | null }
const PLAN_ICON = { pending: Circle, active: CircleDot, done: CircleCheck }

export function HuntView({ initial, program }: { initial: Snapshot; program: string }) {
  const [{ hunt, events, approval }, setState] = useState(initial)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<number>()
  const [, tick] = useState(0)
  const [mounted, setMounted] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const active = ['queued', 'running', 'waiting'].includes(hunt.status)

  useEffect(() => {
    setMounted(true)
    if (!active) return
    const source = new EventSource(`/api/hunts/${hunt.id}/stream?after=${events.at(-1)?.id ?? 0}`)
    source.onmessage = (m) => {
      const next: Snapshot = JSON.parse(m.data)
      const nearBottom = window.innerHeight + window.scrollY > document.body.scrollHeight - 160
      setState((s) => {
        const last = s.events.at(-1)?.id ?? 0
        return { ...next, events: [...s.events, ...next.events.filter((e) => e.id > last)] }
      })
      if (nearBottom && next.events.length) requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: 'end' }))
    }
    const clock = setInterval(() => tick((n) => n + 1), 1000)
    return () => { source.close(); clearInterval(clock) }
    // The stream resumes by itself; it only needs to reopen when the hunt starts or ends.
  }, [hunt.id, active]) // eslint-disable-line

  const act = (url: string, body?: unknown) => api(url, 'POST', body).then(() => setError(''), (e) => setError(e.message))
  const plan: { text: string; status: keyof typeof PLAN_ICON }[] = JSON.parse(hunt.plan)
  const findings = events.flatMap((e) => e.type === 'finding' ? [JSON.parse(e.data)] : e.type === 'helpers_done' ? JSON.parse(e.data).agents.flatMap((a: { findings: unknown[] }) => a.findings) : [])

  return (
    <>
      <div className="head">
        <div><h1 className="break">{hunt.target}</h1><span className="muted small">Hunt #{hunt.id} · {program}{hunt.kind === 'verify' && <> · <Link href={`/findings/${hunt.finding_id}`}>Check of finding #{hunt.finding_id}</Link></>}{hunt.kind === 'sub' && <> · <Link href={`/hunts/${hunt.parent_id}`}>Helper of hunt #{hunt.parent_id}</Link>: {hunt.role}</>}</span></div>
        <div className="actions"><StatusTag status={hunt.status} />{active && <button className="btn danger" onClick={() => act(`/api/hunts/${hunt.id}/stop`)}><OctagonX />Stop</button>}</div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {hunt.reason && <section className="card" role="status">{hunt.reason}</section>}
      <div className="hunt">
        <section className="card">
          <h2>Activity</h2>
          <div className="log">{events.map((e) => <Event key={e.id} e={e} time={mounted} onOpen={setOpen} />)}</div>
          {approval && <Ask key={approval.id} a={approval} act={act} />}
          {active && (
            <form className="steer" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; const text = String(new FormData(f).get('text')); if (text.trim()) act(`/api/hunts/${hunt.id}/steer`, { text }); f.reset() }}>
              <input name="text" aria-label="Message to the agent" placeholder={hunt.status === 'waiting' && !approval ? 'Answer the agent' : 'Steer the agent. It reads this at its next step.'} autoComplete="off" />
              <button className="btn">Send</button>
            </form>
          )}
          <div ref={bottom} />
        </section>
        <aside className="aside">
          <section className="card"><h2>Plan</h2>
            {plan.length ? <ul className="plan">{plan.map((p, i) => { const Icon = PLAN_ICON[p.status]; return <li key={i} className={p.status}><Icon aria-label={p.status} /><span>{p.text}</span></li> })}</ul> : <p className="muted">The agent has not written one yet.</p>}
          </section>
          {hunt.kind !== 'verify' && <section className="card"><h2>Findings</h2>
            {findings.length ? <div className="plan">{findings.map((f) => <Link key={f.id} href={`/findings/${f.id}`}><SeverityTag severity={f.severity} /><div>{f.title}</div></Link>)}</div> : <p className="muted">None so far.</p>}
          </section>}
          <section className="card"><h2>Usage</h2>
            <dl className="kv">
              <dt>Requests</dt><dd>{hunt.requests} of {hunt.max_requests}</dd>
              <dt>Blocked</dt><dd>{hunt.blocked}</dd>
              <dt>Steps</dt><dd>{hunt.steps} of {hunt.max_steps}</dd>
              <dt>Tokens</dt><dd>{(hunt.tokens_in + hunt.tokens_out).toLocaleString('en')}</dd>
              <dt>Cost</dt><dd>{hunt.provider === 'claude-code' ? 'Uses your plan' : hunt.cost === null ? 'No price set' : `≈ $${hunt.cost.toFixed(3)}`}</dd>
              <dt>Time</dt><dd suppressHydrationWarning>{duration(hunt.started_at, hunt.ended_at)}</dd>
              <dt>Model</dt><dd className="break">{hunt.model}</dd>
            </dl>
          </section>
          <section className="card"><h2>Objective</h2><p className="pre">{hunt.objective}</p></section>
        </aside>
      </div>
      {open !== undefined && <Exchange id={open} onClose={() => setOpen(undefined)} />}
    </>
  )
}

function Event({ e, time, onOpen }: { e: HuntEvent; time: boolean; onOpen: (id: number) => void }) {
  const d = JSON.parse(e.data)
  const body = (() => {
    switch (e.type) {
      case 'message': return <p className="pre">{d.text}</p>
      case 'reasoning': return <details className="muted"><summary>Reasoning</summary><p className="pre small">{d.text}</p></details>
      case 'steer': return <p className="pre"><b>You:</b> {d.text}</p>
      case 'summary': return <><b>Summary</b><p className="pre">{d.text}</p></>
      case 'request': return (
        <button className="req" onClick={() => onOpen(d.id)}>
          <span className="line mono"><span>{d.method}</span><span className="break">{d.url}</span><span className={d.error ? 'error' : ''}>{d.error ? 'Failed' : d.status}</span>{d.ms !== undefined && <span className="muted">{d.ms} ms</span>}</span>
          <span className="muted small break">{d.error ?? d.purpose}{d.auto && ' · Sent without asking, because it uses a saved test account'}</span>
        </button>)
      case 'blocked': return <div className="req blocked"><span className="line mono"><span>{d.method}</span><span className="break">{d.url}</span><span className="error">Blocked</span></span><span className="muted small break">{d.reason}</span></div>
      case 'finding': return <Link href={`/findings/${d.id}`}><SeverityTag severity={d.severity} /> <b>{d.title}</b></Link>
      case 'verdict': return <><VerdictTag verdict={d.verdict} /><p className="pre">{d.text}</p></>
      case 'skill': return <p className="muted">Read the skill <span className="mono">{d.name}</span></p>
      case 'memory': return <p className="muted break">Saved for later hunts: <b>{d.subject}</b>. {d.text}</p>
      case 'helpers': return <><p>Started helper agents. Their work and approval requests are on their own pages.</p>{d.agents.map((a: { id: number; role: string }) => <div key={a.id}><Link href={`/hunts/${a.id}`}>#{a.id} {a.role}</Link></div>)}</>
      case 'helpers_done': return <><p>Helper agents finished.</p>{d.agents.map((a: { id: number; role: string; status: Hunt['status']; findings: { id: number }[] }) => <div key={a.id}><Link href={`/hunts/${a.id}`}>#{a.id} {a.role}</Link> <StatusTag status={a.status} /> <span className="muted">{a.findings.length} {a.findings.length === 1 ? 'finding' : 'findings'}</span></div>)}</>
      case 'browser': return (
        <div className="req">
          <span className="line mono"><span>{d.action}</span><span className="break">{d.url}</span></span>
          {d.detail && d.detail !== d.url && <span className="muted small break mono">{String(d.detail).slice(0, 400)}</span>}
          {d.error && <p className="error small break">{d.error}</p>}
          {d.notes?.map((n: string, i: number) => <p key={i} className="muted small break">{n}</p>)}
          {d.shot && <details><summary className="muted small">Screenshot</summary><a href={`/api/shots/${d.shot}`} target="_blank"><img src={`/api/shots/${d.shot}`} alt={`Page at ${d.url}`} loading="lazy" /></a></details>}
        </div>)
      case 'question': return <p className="pre"><b>The agent asks you:</b> {d.text}</p>
      case 'account': return <p className="muted break">{d.status === 'new' ? <>Prepared test account <span className="mono">{d.username}</span> ({d.email}) for: {d.label}</> : <>Test account #{d.id} is marked {d.status}. {d.note}</>}</p>
      case 'tool': return <details className="req"><summary className="mono break">{d.tool} {d.error && <span className="error">Failed</span>}</summary><pre>{d.input}</pre><pre>{d.output}</pre></details>
      case 'mcp': return <details className="req"><summary className="mono break">{d.tool} {d.error && <span className="error">Failed</span>}</summary><pre>{JSON.stringify(d.input, null, 2)}</pre><pre>{d.output}</pre></details>
      case 'decision': return <p className="muted break">You {d.approved ? 'approved' : 'denied'} {d.label}{d.always && '. Later requests like it are allowed in this hunt'}</p>
      case 'tool_error': return <p className="muted break">The agent called {d.tool} incorrectly: {d.error}</p>
      case 'status': return ['running', 'waiting'].includes(d.status) ? null : <StatusTag status={d.status} />
      default: return null
    }
  })()
  if (!body) return null
  return <div className="ev"><time dateTime={e.created_at}>{time ? new Date(e.created_at).toLocaleTimeString('en-GB') : ''}</time><div>{body}</div></div>
}

function Ask({ a, act }: { a: Approval; act: (url: string, body?: unknown) => Promise<void> }) {
  const [sent, setSent] = useState(false)
  const r = JSON.parse(a.request)
  const headers = Object.entries(r.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n')
  const send = (decision: 'approve' | 'always' | 'deny') => { setSent(true); act(`/api/approvals/${a.id}`, { decision }).finally(() => setSent(false)) }
  return (
    <section className="card ask" role="alert">
      <h2>{r.tool ? 'Approve this tool call?' : 'Approve this request?'}</h2>
      <p>{a.why}. The agent says: {a.purpose}</p>
      {r.tool ? <pre>{`${r.server}: ${r.tool}\n${JSON.stringify(r.arguments, null, 2)}`}</pre> : <pre>{`${r.method} ${r.url}`}{headers && `\n${headers}`}{r.body && `\n\n${r.body}`}</pre>}
      <div className="actions" style={{ marginTop: 14 }}><button className="btn primary" disabled={sent} onClick={() => send('approve')}>Approve once</button><button className="btn" disabled={sent} onClick={() => send('always')}>Allow for this hunt</button><button className="btn" disabled={sent} onClick={() => send('deny')}>Deny</button></div>
      <p className="hint break" style={{ marginTop: 10 }}>“Allow for this hunt” covers every later {r.tool ? 'call to this tool' : <><span className="mono">{r.always}</span>, with any query or body</>}.</p>
    </section>
  )
}

export function Exchange({ id, onClose }: { id: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [row, setRow] = useState<HttpLog>()
  const [error, setError] = useState('')
  useEffect(() => {
    ref.current?.showModal()
    api<HttpLog>(`/api/http/${id}`).then(setRow, (e) => setError(e.message))
  }, [id])
  const lines = (j: string | null) => Object.entries(JSON.parse(j ?? '{}')).map(([k, v]) => `${k}: ${v}`).join('\n')
  return (
    <dialog ref={ref} onClose={onClose} aria-label={`Request ${id}`}>
      <div className="head"><h2>Request {id}</h2><Link className="btn" href={`/repeater?from=${id}`}>Open in Repeater</Link><button className="btn" onClick={() => ref.current?.close()}>Close</button></div>
      {error && <p className="error">{error}</p>}
      {row && <><pre>{`${row.method} ${row.url}\n${lines(row.req_headers)}`}{row.req_body && `\n\n${row.req_body}`}</pre>
        <pre>{row.error ? row.error : `${row.status}\n${lines(row.res_headers)}\n\n${row.res_body}`}</pre></>}
    </dialog>
  )
}
