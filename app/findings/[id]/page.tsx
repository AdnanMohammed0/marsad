import Link from 'next/link'
import { notFound } from 'next/navigation'
import { all, get } from '@/lib/db.ts'
import { evidenceOf, headerLines } from '@/lib/report.ts'
import { readyProviders } from '@/lib/providers.ts'
import { SEVERITIES, type Finding, type Hunt } from '@/lib/types.ts'
import { REVIEW, VerdictTag } from '@/components/ui.tsx'
import { Images } from './images.tsx'
import { CopyReport, Review } from './review.tsx'

export const metadata = { title: 'Finding' }
export default async function Page({ params }: PageProps<'/findings/[id]'>) {
  const id = Number((await params).id)
  const f = Number.isInteger(id) ? get<Finding>('SELECT * FROM findings WHERE id = ?', id) : undefined
  if (!f) notFound()
  const checking = get<Hunt>(`SELECT id FROM hunts WHERE finding_id = ? AND status IN ('queued', 'running', 'waiting')`, id)
  const evidence = evidenceOf(f)
  const near = (at: string, ms: number) => new Date(Date.parse(at) + ms).toISOString()
  // From a little before the first cited request until a little after the last one.
  const shots = evidence.length ? all<{ id: number; url: string; created_at: string }>('SELECT id, url, created_at FROM shots WHERE hunt_id = ? AND created_at BETWEEN ? AND ? ORDER BY id LIMIT 40', f.hunt_id, near(evidence[0].created_at, -120_000), near(evidence.at(-1)!.created_at, 120_000)) : []
  const arc = 2 * Math.PI * 80 * 0.75
  const aside = (
    <aside className="aside">
      <div className="dial"><svg viewBox="0 0 200 172" role="img" aria-label={`CVSS ${f.cvss.toFixed(1)}`}>
        <g fill="none" strokeWidth="10" transform="rotate(135 100 100)"><circle cx="100" cy="100" r="80" stroke="var(--line)" strokeDasharray={`${arc} 999`} /><circle cx="100" cy="100" r="80" stroke={`var(--${f.severity})`} strokeDasharray={`${(arc * f.cvss) / 10} 999`} /></g>
        <text x="100" y="112" textAnchor="middle">{f.cvss.toFixed(1)}</text></svg><b>{SEVERITIES.find((s) => s.id === f.severity)!.label}</b></div>
      <dl className="kv">
          <dt>Hunt</dt><dd><Link href={`/hunts/${f.hunt_id}`}>#{f.hunt_id}</Link></dd>
          <dt>Second agent</dt><dd>{checking ? <Link href={`/hunts/${checking.id}`}>Checking now</Link> : f.verdict ? <Link href={`/hunts/${f.verdict_hunt_id}`}><VerdictTag verdict={f.verdict} /></Link> : 'Not checked'}</dd>
          <dt>Review</dt><dd>{REVIEW[f.status]}</dd>
      </dl>
      <div><h2>Weakness</h2><p className="break">{f.weakness}</p></div>
      <div><h2>Affected</h2><p className="mono break">{f.endpoint}</p></div>
    </aside>)
  return (
    <>
      <div className="head"><h1 className="break" style={{ maxWidth: '30ch', flex: '1 1 420px' }}>{f.title}</h1><div className="actions"><CopyReport id={f.id} /><a className="btn" href={`/api/findings/${f.id}/export`}>Download report</a></div></div>
      <section>
        <Review finding={f} checking={Boolean(checking)} providers={readyProviders()} />
        <p className="hint" style={{ marginTop: 10 }}>Written by an AI model. Repeat the steps yourself before you confirm or submit it.</p>
      </section>
      <div className="report"><div className="stack">
      {f.verdict_note && <section className="card"><p className="hint">These notes are not part of the downloaded report. If they correct something, edit the report first.</p><h2>What the second agent found</h2><p className="pre">{f.verdict_note}</p></section>}
      <section className="prose">
        <section><h2>Description</h2><p className="pre">{f.description}</p></section>
        <section><h2>Impact</h2><p className="pre">{f.impact}</p></section>
        <section><h2>Steps to reproduce</h2><p className="pre">{f.reproduction}</p></section>
      </section>
      {evidence.length > 0 && <Images finding={f.id} requests={evidence.map((r) => ({ id: r.id, label: `#${r.id} ${r.method} ${new URL(r.url).pathname} → ${r.status}` }))} shots={shots.map((s) => ({ id: s.id, label: s.url, note: s.created_at.slice(11, 19) }))} />}
      <section>
        <h2>Evidence</h2>
        <p className="hint" style={{ marginBottom: 12 }}>Cookies and authorization headers are hidden. Bodies are not, so check them for personal data before you share the report.</p>
        {evidence.map((r) => (
          <details key={r.id} open style={{ marginBottom: 16 }}>
            <summary className="mono break">#{r.id} {r.method} {r.url} → {r.status}</summary>
            <Link className="small muted" href={`/repeater?from=${r.id}`}>Open in Repeater</Link>
            <pre>{`${r.method} ${r.url}\n${headerLines(r.req_headers)}`}{r.req_body && `\n\n${r.req_body}`}</pre>
            <pre>{`${r.status}\n${headerLines(r.res_headers)}\n\n${(r.res_body ?? '').slice(0, 20000)}`}</pre>
          </details>))}
      </section>
      </div>{aside}</div>
    </>
  )
}
