import Link from 'next/link'
import { all, get } from '@/lib/db.ts'
import { SEVERITIES, type Finding, type Hunt, type Severity } from '@/lib/types.ts'
import { HuntTable } from '@/components/hunt-table.tsx'
import { compact, Meter, SeverityTag, StatusTag } from '@/components/ui.tsx'

const DAYS = 14

export default function Overview() {
  const since = new Date(Date.now() - 30 * 864e5).toISOString()
  const t = get<{ hunts: number; findings: number; review: number; confirmed: number; targets: number; tokens: number; cost: number | null }>(`SELECT
    (SELECT COUNT(*) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS hunts,
    (SELECT COUNT(*) FROM findings WHERE created_at > ?1 AND status != 'dismissed') AS findings,
    (SELECT COUNT(*) FROM findings WHERE status = 'unverified') AS review,
    (SELECT COUNT(*) FROM findings WHERE created_at > ?1 AND status = 'confirmed') AS confirmed,
    (SELECT COUNT(DISTINCT target) FROM hunts WHERE created_at > ?1) AS targets,
    (SELECT COALESCE(SUM(tokens_in + tokens_out), 0) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS tokens,
    (SELECT SUM(cost) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS cost`, since)!
  const live = all<Hunt & { program: string }>(`SELECT h.*, p.name AS program FROM hunts h JOIN programs p ON p.id = h.program_id WHERE h.status IN ('queued', 'running', 'waiting') AND h.kind != 'sub' ORDER BY h.status = 'waiting' DESC, h.id`)
  const review = all<Finding>(`SELECT * FROM findings WHERE status = 'unverified' ORDER BY cvss DESC, id DESC LIMIT 5`)
  const severities = all<{ severity: Severity; n: number }>(`SELECT severity, COUNT(*) AS n FROM findings WHERE created_at > ? AND status != 'dismissed' GROUP BY 1`, since)
  const most = Math.max(1, ...severities.map((s) => s.n))
  const byDay = new Map(all<{ day: string; n: number }>('SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM http_log WHERE created_at > ? GROUP BY 1', since).map((r) => [r.day, r.n]))
  const days = Array.from({ length: DAYS }, (_, i) => new Date(Date.now() - (DAYS - 1 - i) * 864e5).toISOString().slice(0, 10)).map((day) => ({ day, n: byDay.get(day) ?? 0 }))
  const peak = Math.max(1, ...days.map((d) => d.n))
  const name = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return (
    <>
      <div className="head"><h1>Overview</h1><span className="muted small">Last 30 days</span></div>
      {live.length > 0 && <div className="live">{live.map((h) => {
        const step = (JSON.parse(h.plan) as { text: string; status: string }[]).find((s) => s.status === 'active')
        return (
          <Link key={h.id} className="livecard" href={`/hunts/${h.id}`}>
            <div className="head"><StatusTag status={h.status} /><span className="muted small">#{h.id} · {h.program}</span></div>
            <div><b className="break">{h.target}</b><div className="muted small">{step?.text ?? (h.status === 'queued' ? 'Waits for a free slot' : 'Getting started')}</div></div>
            <Meter label="Requests" used={h.requests} max={h.max_requests} />
          </Link>)
      })}</div>}
      <div className="stats">
        <div className="stat"><span className="muted">Hunts</span><b>{t.hunts}</b><span className="muted small">{t.targets} {t.targets === 1 ? 'target' : 'targets'}</span></div>
        <div className="stat"><span className="muted">Findings</span><b>{t.findings}</b><span className="muted small">{t.confirmed} confirmed by you</span></div>
        <div className="stat"><span className="muted">AI tokens</span><b>{compact(t.tokens)}</b><span className="muted small">Input and output</span></div>
        <div className="stat"><span className="muted">AI cost</span><b>{t.cost === null ? '–' : `$${t.cost.toFixed(2)}`}</b><span className="muted small">{t.cost === null ? 'Set prices in Settings' : 'Estimate'}</span></div>
      </div>
      <div className="two">
        <section className="card">
          <div className="head" style={{ marginBottom: 14 }}><h2>Requests per day</h2><span className="muted small">Highest: {peak === 1 && !days.some((d) => d.n) ? 0 : peak}</span></div>
          <div className="days" role="group" aria-label={`Requests per day, last ${DAYS} days`}>{days.map((d) => (
            <div key={d.day} className="day" tabIndex={0} aria-label={`${name(d.day)}: ${d.n}`}><i style={{ height: d.n ? `${Math.max(3, (d.n / peak) * 100)}%` : 0 }} /><span><b>{d.n}</b> {name(d.day)}</span></div>))}</div>
          <div className="axis muted small"><span>{name(days[0].day)}</span><span>{name(days.at(-1)!.day)}</span></div>
        </section>
        <section className="card">
          <div className="head" style={{ marginBottom: 10 }}><h2>Findings by severity</h2><Link href="/findings" className="muted small">All findings</Link></div>
          {SEVERITIES.map((s) => {
            const n = severities.find((x) => x.severity === s.id)?.n ?? 0
            return <div key={s.id} className="sev" style={{ '--c': `var(--${s.id})`, gridTemplateColumns: '110px 1fr 34px' } as React.CSSProperties}><span className="tag"><i />{s.label}</span><span className="bar"><i style={{ width: `${(n / most) * 100}%` }} /></span><b>{n}</b></div>
          })}
        </section>
      </div>
      {review.length > 0 && <section className="card">
        <div className="head" style={{ marginBottom: 14 }}><h2>Waiting for your review</h2><Link href="/findings" className="muted small">{t.review} in total</Link></div>
        <div className="todo">{review.map((f) => <Link key={f.id} href={`/findings/${f.id}`}><span style={{ width: 110 }}><SeverityTag severity={f.severity} /></span><span className="break">{f.title}</span></Link>)}</div>
      </section>}
      <section className="card">
        <div className="head" style={{ marginBottom: 14 }}><h2>Recent hunts</h2><Link href="/hunts" className="muted small">All hunts</Link></div>
        <HuntTable limit={6} />
      </section>
    </>
  )
}
