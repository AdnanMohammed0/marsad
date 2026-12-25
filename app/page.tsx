import Link from 'next/link'
import { all, get } from '@/lib/db.ts'
import { SEVERITIES, type HuntStatus, type Severity } from '@/lib/types.ts'
import { HuntTable } from '@/components/hunt-table.tsx'
import { STATUS } from '@/components/ui.tsx'

const DAYS = 14

export default function Overview() {
  const since = new Date(Date.now() - 30 * 864e5).toISOString()
  const t = get<{ hunts: number; findings: number; review: number; targets: number; tokens: number; cost: number | null }>(`SELECT
    (SELECT COUNT(*) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS hunts,
    (SELECT COUNT(*) FROM findings WHERE created_at > ?1 AND status != 'dismissed') AS findings,
    (SELECT COUNT(*) FROM findings WHERE status = 'unverified') AS review,
    (SELECT COUNT(DISTINCT target) FROM hunts WHERE created_at > ?1) AS targets,
    (SELECT COALESCE(SUM(tokens_in + tokens_out), 0) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS tokens,
    (SELECT SUM(cost) FROM hunts WHERE created_at > ?1 AND kind != 'sub') AS cost`, since)!
  const findings = all<{ severity: Severity; day: string }>(`SELECT severity, substr(created_at, 1, 10) AS day FROM findings WHERE created_at > ? AND status != 'dismissed'`, since)
  const days = Array.from({ length: DAYS }, (_, i) => new Date(Date.now() - (DAYS - 1 - i) * 864e5).toISOString().slice(0, 10))
  const statuses = all<{ status: HuntStatus; n: number }>(`SELECT status, COUNT(*) AS n FROM hunts WHERE created_at > ? AND kind != 'sub' GROUP BY status`, since)
  const total = statuses.reduce((a, s) => a + s.n, 0)
  const R = 46
  const C = 2 * Math.PI * R
  const slices = (Object.keys(STATUS) as HuntStatus[]).map((s) => ({ s, n: statuses.find((x) => x.status === s)?.n ?? 0 })).filter((x) => x.n)
  let turned = 0
  return (
    <>
      <div className="head"><h1>Overview</h1><span className="muted small">Last 30 days</span></div>
      <div className="stats">
        <div className="stat"><span className="muted">Hunts</span><b>{t.hunts}</b><span className="muted small">{t.targets} {t.targets === 1 ? 'target' : 'targets'}</span></div>
        <div className="stat"><span className="muted">Findings</span><b>{t.findings}</b><span className="muted small">{t.review} to review</span></div>
        <div className="stat"><span className="muted">AI tokens</span><b>{Intl.NumberFormat('en', { notation: 'compact' }).format(t.tokens)}</b><span className="muted small">Input and output</span></div>
        <div className="stat"><span className="muted">AI cost</span><b>{t.cost === null ? '–' : `$${t.cost.toFixed(2)}`}</b><span className="muted small">{t.cost === null ? 'Set prices in Settings' : 'Estimate'}</span></div>
      </div>
      <div className="two">
        <section className="card">
          <div className="head" style={{ marginBottom: 10 }}><h2>Findings by severity</h2><Link href="/findings" className="muted small">All findings</Link></div>
          {SEVERITIES.map((s) => {
            const mine = findings.filter((f) => f.severity === s.id)
            const counts = days.map((d) => mine.filter((f) => f.day === d).length)
            const max = Math.max(1, ...counts)
            return (
              <div key={s.id} className="sev" style={{ '--c': `var(--${s.id})` } as React.CSSProperties}>
                <span className="tag"><i />{s.label}</span>
                <span className="muted small range">{s.range}</span>
                <span className="spark" role="img" aria-label={`${s.label}, last ${DAYS} days: ${counts.join(', ')}`}>
                  {counts.map((n, i) => <span key={days[i]} title={`${days[i]}: ${n}`} className={n ? '' : 'zero'} style={{ height: n ? `${Math.max(20, (n / max) * 100)}%` : 1 }} />)}
                </span>
                <b>{mine.length}</b>
              </div>
            )
          })}
        </section>
        <section className="card">
          <h2>Hunt status</h2>
          {total ? (
            <div className="donut">
              <svg width="124" height="124" viewBox="0 0 124 124" role="img" aria-label="Hunts by status">
                {slices.map(({ s, n }) => {
                  const len = (n / total) * C
                  const at = turned
                  turned += len
                  return <circle key={s} cx="62" cy="62" r={R} fill="none" stroke={STATUS[s].color} strokeWidth="11"
                    strokeDasharray={`${Math.max(1, len - (slices.length > 1 ? 3 : 0))} ${C}`} strokeDashoffset={-at} transform="rotate(-90 62 62)"><title>{`${STATUS[s].label}: ${n}`}</title></circle>
                })}
                <text x="62" y="70" textAnchor="middle" fill="var(--text)" fontSize="24" fontWeight="600">{total}</text>
              </svg>
              <div className="legend">{slices.map(({ s, n }) => <div key={s}><span className="tag" style={{ '--c': STATUS[s].color } as React.CSSProperties}><i />{STATUS[s].label}</span><b className="num">{n}</b></div>)}</div>
            </div>
          ) : <p className="muted">Nothing to show yet.</p>}
        </section>
      </div>
      <section className="card">
        <div className="head" style={{ marginBottom: 14 }}><h2>Recent hunts</h2><Link href="/hunts" className="muted small">All hunts</Link></div>
        <HuntTable limit={6} />
      </section>
    </>
  )
}
