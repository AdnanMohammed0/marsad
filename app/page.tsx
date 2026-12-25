import Link from 'next/link'
import { all, get } from '@/lib/db.ts'
import { buildMap } from '@/lib/map.ts'
import { starsOf } from '@/lib/stars.ts'
import { SEVERITIES, type Finding, type Hunt, type Program, type Severity } from '@/lib/types.ts'
import { HuntTable } from '@/components/hunt-table.tsx'
import { PickProgram } from '@/components/pick-program.tsx'
import { Sky } from '@/components/sky.tsx'
import { compact, SeverityTag } from '@/components/ui.tsx'

const DAYS = 14

export default async function Home({ searchParams }: PageProps<'/'>) {
  const programs = all<Pick<Program, 'id' | 'name'>>('SELECT id, name FROM programs ORDER BY name')
  const wanted = Number((await searchParams).program)
  const latest = get<Hunt>('SELECT program_id FROM hunts ORDER BY id DESC LIMIT 1')?.program_id
  const program = programs.find((p) => p.id === wanted) ?? programs.find((p) => p.id === latest) ?? programs[0]
  const stars = program ? starsOf(buildMap(program.id)) : []
  const since = new Date(Date.now() - 30 * 864e5).toISOString()
  const t = get<{ hunts: number; findings: number; review: number; tokens: number; requests: number }>(`SELECT
    (SELECT COUNT(*) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS hunts,
    (SELECT COUNT(*) FROM findings WHERE created_at > ?1 AND status != 'dismissed') AS findings,
    (SELECT COUNT(*) FROM findings WHERE status = 'unverified') AS review,
    (SELECT COUNT(*) FROM http_log WHERE created_at > ?1) AS requests,
    (SELECT COALESCE(SUM(tokens_in + tokens_out), 0) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS tokens`, since)!
  const waiting = all<Pick<Hunt, 'id' | 'target'>>(`SELECT id, target FROM hunts WHERE status = 'waiting' ORDER BY id`)
  const review = all<Finding>(`SELECT * FROM findings WHERE status = 'unverified' ORDER BY cvss DESC, id DESC LIMIT 4`)
  const severities = all<{ severity: Severity; n: number }>(`SELECT severity, COUNT(*) AS n FROM findings WHERE created_at > ? AND status != 'dismissed' GROUP BY 1`, since)
  const most = Math.max(1, ...severities.map((s) => s.n))
  const byDay = new Map(all<{ day: string; n: number }>('SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM http_log WHERE created_at > ? GROUP BY 1', since).map((r) => [r.day, r.n]))
  const days = Array.from({ length: DAYS }, (_, i) => new Date(Date.now() - (DAYS - 1 - i) * 864e5).toISOString().slice(0, 10)).map((day) => ({ day, n: byDay.get(day) ?? 0 }))
  const peak = Math.max(...days.map((d) => d.n))
  const name = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return (
    <>
      <div className="home">
        <section>
          <div className="head" style={{ marginBottom: 10 }}><h1>{program ? `The sky over ${program.name}` : 'Nothing in the sky yet'}</h1>{programs.length > 1 && <PickProgram id={program.id} programs={programs} base="/" />}</div>
          {stars.length ? <Sky stars={stars} /> : (
            <div className="empty"><p>{program ? 'Every page a hunt finds appears here as a star. Start one to see the first.' : 'Add a program with its scope. The pages your hunts find then appear here as stars.'}</p>
              <Link className="btn primary" href={program ? `/hunts/new?program=${program.id}` : '/programs/new'}>{program ? 'Start a hunt' : 'Add a program'}</Link></div>)}
        </section>
        <div className="stack">
          <section>
            <h2 style={{ marginBottom: 6 }}>Next for you</h2>
            {!waiting.length && !review.length && <p className="muted">Nothing is waiting. </p>}
            <div className="todo">
              {waiting.map((h) => <Link key={h.id} href="/inbox"><span className="tag" style={{ width: 92, '--c': 'var(--high)' } as React.CSSProperties}><i />Answer</span><span className="grow break">Hunt #{h.id} is waiting on {h.target.replace(/^https?:\/\//, '')}</span></Link>)}
              {review.map((f) => <Link key={f.id} href={`/findings/${f.id}`}><span style={{ width: 92 }}><SeverityTag severity={f.severity} /></span><span className="grow break">{f.title}</span></Link>)}
            </div>
            {t.review > review.length && <Link href="/findings" className="muted small">{t.review} findings to review in total</Link>}
          </section>
          <section>
            <h2 style={{ marginBottom: 14 }}>Last 30 days</h2>
            <div className="ledger">
              <div><b>{t.hunts}</b><span className="muted">hunts</span></div><div><b>{t.findings}</b><span className="muted">findings</span></div>
              <div><b>{compact(t.requests)}</b><span className="muted">requests</span></div><div><b>{compact(t.tokens)}</b><span className="muted">AI tokens</span></div>
            </div>
          </section>
          <section>
            <h2 style={{ marginBottom: 6 }}>Findings by severity</h2>
            {SEVERITIES.map((s) => {
              const n = severities.find((x) => x.severity === s.id)?.n ?? 0
              return <div key={s.id} className="sev" style={{ '--c': `var(--${s.id})` } as React.CSSProperties}><span className="tag"><i />{s.label}</span><span className="bar"><i style={{ width: `${(n / most) * 100}%` }} /></span><b>{n}</b></div>
            })}
          </section>
          <section>
            <div className="head" style={{ marginBottom: 12 }}><h2>Requests per day</h2><span className="muted small num">Highest: {peak}</span></div>
            <div className="days" role="group" aria-label={`Requests per day, last ${DAYS} days`}>{days.map((d) => (
              <div key={d.day} className="day" tabIndex={0} aria-label={`${name(d.day)}: ${d.n}`}><i style={{ height: d.n ? `${Math.max(3, (d.n / peak) * 100)}%` : 0 }} /><span><b>{d.n}</b> {name(d.day)}</span></div>))}</div>
            <div className="axis muted small"><span>{name(days[0].day)}</span><span>{name(days.at(-1)!.day)}</span></div>
          </section>
        </div>
      </div>
      <section>
        <div className="head" style={{ marginBottom: 14 }}><h2>Recent hunts</h2><Link href="/hunts" className="muted small">All hunts</Link></div>
        <HuntTable limit={6} />
      </section>
    </>
  )
}
