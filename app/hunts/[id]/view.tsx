'use client'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ArrowDown, Circle, CircleCheck, CircleDot, Copy, OctagonX, Zap } from 'lucide-react'
import { api } from '@/components/client.ts'
import { compact, duration, Meter, SeverityTag, StatusTag, VerdictTag } from '@/components/ui.tsx'
import type { Approval, Hunt, HuntEvent, HttpLog } from '@/lib/types.ts'

type Snapshot = { hunt: Hunt; events: HuntEvent[]; approval: Approval | null }
const PLAN_ICON = { pending: Circle, active: CircleDot, done: CircleCheck }

type RequestEvent = { id: number; method: string; url: string; status?: number; error?: string; ms?: number; purpose: string; turbo?: boolean }
const TABS = ['Activity', 'Requests', 'Findings', 'Screenshots'] as const
/** The usage event only updates the counters, so it never counts as activity. */
const GROUPS: Record<string, { label: string; types: string[] | null }> = {
  all: { label: 'Everything', types: null },
  talk: { label: 'Messages', types: ['message', 'reasoning', 'steer', 'continued', 'summary', 'question', 'mode'] },
  traffic: { label: 'Requests and pages', types: ['request', 'browser', 'blocked', 'approval', 'decision'] },
  results: { label: 'Results', types: ['finding', 'verdict', 'summary', 'memory', 'helpers_done'] },
}

function doing(events: HuntEvent[]): string {
  for (const e of events.slice(-12).reverse()) {
    const d = JSON.parse(e.data)
    if (e.type === 'request') return d.purpose
    if (e.type === 'browser') return `Browser: ${d.action} ${d.url}`
    if (e.type === 'tool') return `Used ${d.tool}`
    if (e.type === 'skill') return `Reading the skill ${d.name}`
    if (e.type === 'helpers') return 'Waiting for its helper agents'
  }
  return 'Thinking'
}

export function HuntView({ initial, program }: { initial: Snapshot; program: string }) {
  const [{ hunt, events, approval }, setState] = useState(initial)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<number>()
  const [, tick] = useState(0)
  const [mounted, setMounted] = useState(false)
  const [tab, setTab] = useState<(typeof TABS)[number]>('Activity')
  const [group, setGroup] = useState('all')
  const [q, setQ] = useState('')
  const [behind, setBehind] = useState(false)
  const [sending, setSending] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const active = ['queued', 'running', 'waiting'].includes(hunt.status)

  useEffect(() => {
    setMounted(true)
    const far = () => window.innerHeight + window.scrollY < document.body.scrollHeight - 400
    const look = () => setBehind(far())
    window.addEventListener('scroll', look, { passive: true })
    look()
    return () => window.removeEventListener('scroll', look)
  }, [])

  useEffect(() => {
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
  /** These answer with the hunt. One that starts again then opens a new stream, which brings the missing events. */
  const change = async (path: string, body: unknown) => {
    setSending(true)
    try {
      const next = await api<Hunt>(`/api/hunts/${hunt.id}/${path}`, 'POST', body)
      setError('')
      setState((s) => ({ ...s, hunt: next }))
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setSending(false)
    }
  }
  const plan: { text: string; status: keyof typeof PLAN_ICON }[] = JSON.parse(hunt.plan)
  const findings = events.flatMap((e) => e.type === 'finding' ? [JSON.parse(e.data)] : e.type === 'helpers_done' ? JSON.parse(e.data).agents.flatMap((a: { findings: unknown[] }) => a.findings) : [])
  const requests: RequestEvent[] = events.flatMap((e) => (e.type === 'request' ? [JSON.parse(e.data)] : []))
  const shots: { shot: number; url: string; action: string }[] = events.flatMap((e) => { const d = e.type === 'browser' ? JSON.parse(e.data) : null; return d?.shot ? [d] : [] })
  const count = { Activity: 0, Requests: requests.length, Findings: findings.length, Screenshots: shots.length }
  const turbo = hunt.approval_mode === 'turbo'
  const needle = q.trim().toLowerCase()
  const shown = events.filter((e) => (GROUPS[group].types?.includes(e.type) ?? true) && (!needle || e.data.toLowerCase().includes(needle)))
  const step = plan.find((p) => p.status === 'active')?.text

  return (
    <>
      <div className="head">
        <div><h1 className="break">{hunt.target}</h1><span className="muted small">Hunt #{hunt.id} · <Link href={`/programs/${hunt.program_id}`}>{program}</Link>{hunt.kind === 'verify' && <> · <Link href={`/findings/${hunt.finding_id}`}>Check of finding #{hunt.finding_id}</Link></>}{hunt.kind === 'sub' && <> · <Link href={`/hunts/${hunt.parent_id}`}>Helper of hunt #{hunt.parent_id}</Link>: {hunt.role}</>}</span></div>
        <div className="actions"><StatusTag status={hunt.status} />
          {hunt.kind !== 'sub' && (active || hunt.kind === 'hunt') && <button className="switch" role="switch" aria-checked={turbo} disabled={sending} title={turbo ? 'Ask me again before changes' : 'Send in-scope requests without asking me, including changes, sign-ups and sign-ins'} onClick={() => change('mode', { mode: turbo ? 'writes' : 'turbo' })}><Zap />Turbo<i /></button>}
          {hunt.kind === 'hunt' && !active && <Link className="btn" href={`/hunts/new?from=${hunt.id}`}><Copy />Copy to a new hunt</Link>}
          {active && <button className="btn danger" onClick={() => act(`/api/hunts/${hunt.id}/stop`)}><OctagonX />Stop</button>}</div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {active && <div className={`now${hunt.status === 'waiting' ? ' wait' : ''}`}><i className="pulse" /><div><b className="break">{hunt.status === 'waiting' ? (approval ? 'Waiting for your approval' : 'The agent asked you a question') : hunt.status === 'queued' ? 'Waiting for a free slot' : step ?? 'Working'}</b>{hunt.status === 'running' && <div className="muted small cut">{doing(events)}</div>}</div><span className="num muted" suppressHydrationWarning>{duration(hunt.started_at, null)}</span></div>}
      {hunt.reason && <section className="card" role="status">{hunt.reason}</section>}
      <div className="hunt">
        <section className="card">
          <div className="tabs" role="tablist" style={{ marginBottom: 14 }}>{TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setQ('') }}>{t}{t !== 'Activity' && <span className="num">{count[t]}</span>}</button>)}</div>
          {(tab === 'Activity' || tab === 'Requests') && <div className="filters">
            <input type="search" aria-label="Search" placeholder={tab === 'Activity' ? 'Search the activity' : 'Search by URL, method, status or purpose'} value={q} onChange={(e) => setQ(e.target.value)} />
            {tab === 'Activity' && Object.entries(GROUPS).map(([k, g]) => <button key={k} className="chip" aria-pressed={group === k} onClick={() => setGroup(k)}>{g.label}</button>)}
          </div>}
          {tab === 'Activity' && <div className="log">{shown.map((e) => <Event key={e.id} e={e} time={mounted} onOpen={setOpen} />)}{!shown.length && <p className="empty">{events.length ? 'Nothing matches.' : 'Nothing has happened yet.'}</p>}</div>}
          {tab === 'Requests' && <Requests rows={requests} q={needle} onOpen={setOpen} />}
          {tab === 'Findings' && (findings.length ? <div className="todo">{findings.map((f) => <Link key={f.id} href={`/findings/${f.id}`}><span style={{ width: 110 }}><SeverityTag severity={f.severity} /></span><span className="break">{f.title}</span></Link>)}</div> : <p className="empty">No findings so far.</p>)}
          {tab === 'Screenshots' && (shots.length ? <div className="shots">{shots.map((x) => <a key={x.shot} href={`/api/shots/${x.shot}`} target="_blank"><img src={`/api/shots/${x.shot}`} alt={`Page at ${x.url}`} loading="lazy" /><span className="muted small cut">{x.url}</span></a>)}</div> : <p className="empty">The agent has not opened a page in the browser.</p>)}
          {approval && <Ask key={approval.id} a={approval} act={act} />}
          {(active || hunt.kind === 'hunt') && (
            <div className="composer">
              {behind && tab === 'Activity' && <button className="btn" style={{ position: 'absolute', right: 0, top: -48 }} onClick={() => bottom.current?.scrollIntoView({ block: 'end' })}><ArrowDown />Latest</button>}
              <form onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; change('steer', Object.fromEntries(new FormData(f))).then((ok) => { if (ok) f.reset() }) }}>
                {!active && <p className="muted small">This hunt has ended. Send a message to continue it. The agent gets a record of the earlier work and the same limits again.</p>}
                <div className="steer">
                  <input name="text" aria-label="Message to the agent" placeholder={!active ? 'New information, or what to do next' : hunt.status === 'waiting' && !approval ? 'Answer the agent' : 'Steer the agent. It reads this at its next step.'} autoComplete="off" maxLength={4000} />
                  <button className={`btn${active ? '' : ' primary'}`} disabled={sending}>{active ? 'Send' : 'Continue hunt'}</button>
                </div>
                <details><summary className="muted small">{active ? 'Add to the scope' : 'Add to the scope or change the target'}</summary>
                  <label className="field" style={{ marginTop: 10 }}><span>New in-scope rules</span><textarea name="scope" className="mono" style={{ minHeight: 60 }} placeholder="https://new.example.com" />
                    <small>One per line. They are saved in the program and hold for all its hunts. Add only assets the policy covers and you are authorized to test.</small></label>
                  {!active && <label className="field" style={{ marginTop: 10 }}><span>New target URL</span><input name="target" type="url" placeholder={hunt.target} /><small>Leave empty to keep the current one.</small></label>}
                </details>
              </form>
            </div>
          )}
          <div ref={bottom} />
        </section>
        <aside className="aside">
          <section className="card"><h2>Plan</h2>
            {plan.length ? <ul className="plan">{plan.map((p, i) => { const Icon = PLAN_ICON[p.status]; return <li key={i} className={p.status}><Icon aria-label={p.status} /><span>{p.text}</span></li> })}</ul> : <p className="muted">The agent has not written one yet.</p>}
          </section>
          <section className="card" style={{ display: 'grid', gap: 12 }}><h2 style={{ margin: 0 }}>Limits</h2>
            <Meter label="Requests" used={hunt.requests} max={hunt.max_requests} />
            <Meter label="Steps" used={hunt.steps} max={hunt.max_steps} />
            <Meter label="Tokens" used={hunt.tokens_in + hunt.tokens_out} max={hunt.max_tokens} text={`${compact(hunt.tokens_in + hunt.tokens_out)} of ${compact(hunt.max_tokens)}`} />
            <dl className="kv">
              <dt>Time</dt><dd suppressHydrationWarning>{duration(hunt.started_at, hunt.ended_at)}, limit {hunt.max_minutes}m</dd>
              <dt>Blocked</dt><dd>{hunt.blocked}</dd>
              <dt>Cost</dt><dd>{hunt.provider === 'claude-code' ? 'Uses your plan' : hunt.cost === null ? 'No price set' : `≈ $${hunt.cost.toFixed(3)}`}</dd>
              <dt>Model</dt><dd className="break">{hunt.model}</dd>
            </dl>
          </section>
          <section className="card"><h2>Objective</h2><p className="pre small">{hunt.objective}</p></section>
        </aside>
      </div>
      {open !== undefined && <Exchange id={open} onClose={() => setOpen(undefined)} />}
    </>
  )
}

function Requests({ rows, q, onOpen }: { rows: RequestEvent[]; q: string; onOpen: (id: number) => void }) {
  const list = rows.filter((r) => !q || `${r.id} ${r.method} ${r.url} ${r.status ?? 'failed'} ${r.purpose}`.toLowerCase().includes(q))
  if (!list.length) return <p className="empty">{rows.length ? 'No request matches.' : 'No requests yet.'}</p>
  return (
    <div className="scroll"><table className="reqs"><thead><tr><th>Id</th><th>Request</th><th>Status</th><th>Time</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.id}><td className="num muted">{r.id}</td><td><button className="mono" onClick={() => onOpen(r.id)}>{r.method} {r.url}</button><div className="muted small break">{r.purpose}</div></td>
        <td className="num">{r.error ? <span className="error">Failed</span> : r.status}</td><td className="num muted">{r.ms === undefined ? '' : `${r.ms} ms`}</td></tr>)}</tbody></table></div>
  )
}

function Event({ e, time, onOpen }: { e: HuntEvent; time: boolean; onOpen: (id: number) => void }) {
  const d = JSON.parse(e.data)
  const body = (() => {
    switch (e.type) {
      case 'message': return <p className="pre">{d.text}</p>
      case 'reasoning': return <details className="muted"><summary>Reasoning</summary><p className="pre small">{d.text}</p></details>
      case 'steer': return <p className="pre said"><b>You:</b> {d.text}</p>
      case 'mode': return <p className="said">{d.mode === 'turbo' ? 'You turned Turbo on. In-scope requests are sent without asking.' : 'You turned Turbo off. Changes wait for your approval again.'}</p>
      case 'continued': return <div className="said"><p className="pre"><b>You continued the hunt.</b> {d.text}</p>{d.scope.length > 0 && <p className="muted break">Added to the scope: <span className="mono">{d.scope.join(', ')}</span></p>}{d.target && <p className="muted break">New target: <span className="mono">{d.target}</span></p>}</div>
      case 'summary': return <><b>Summary</b><p className="pre">{d.text}</p></>
      case 'request': return (
        <button className="req" onClick={() => onOpen(d.id)}>
          <span className="line mono"><span>{d.method}</span><span className="break">{d.url}</span><span className={d.error ? 'error' : ''}>{d.error ? 'Failed' : d.status}</span>{d.ms !== undefined && <span className="muted">{d.ms} ms</span>}</span>
          <span className="muted small break">{d.error ?? d.purpose}{d.auto && ' · Sent without asking, because it uses a saved test account'}{d.turbo && ' · Sent by Turbo without asking'}</span>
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
  const [copied, setCopied] = useState(false)
  const quote = (v: string) => `'${v.replaceAll("'", "'\\''")}'`
  const curl = (r: HttpLog) => ['curl', '--path-as-is', '-i', ...(r.method === 'HEAD' ? ['-I'] : ['-X', r.method]), quote(r.url), ...Object.entries(JSON.parse(r.req_headers)).flatMap(([k, v]) => ['-H', quote(`${k}: ${v}`)]), ...(r.req_body ? ['--data-raw', quote(r.req_body)] : [])].join(' ')
  return (
    <dialog ref={ref} className="wide" onClose={onClose} aria-label={`Request ${id}`}>
      <div className="head"><h2>Request {id}</h2><div className="actions">
        {row && <button className="btn" title="Includes its cookies and tokens" onClick={() => navigator.clipboard.writeText(curl(row)).then(() => setCopied(true), (e) => setError(e.message))}>{copied ? 'Copied' : 'Copy as cURL'}</button>}
        <Link className="btn" href={`/repeater?from=${id}`}>Open in Repeater</Link><button className="btn" onClick={() => ref.current?.close()}>Close</button></div></div>
      {error && <p className="error">{error}</p>}
      {row && <div className="pair" style={{ marginTop: 14 }}><div><h3 className="muted small">Request</h3><pre>{`${row.method} ${row.url}\n${lines(row.req_headers)}`}{row.req_body && `\n\n${row.req_body}`}</pre></div>
        <div><h3 className="muted small">Response{row.duration_ms !== null && ` in ${row.duration_ms} ms`}</h3><pre>{row.error ? row.error : `${row.status}\n${lines(row.res_headers)}\n\n${row.res_body}`}</pre></div></div>}
    </dialog>
  )
}
