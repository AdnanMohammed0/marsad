import Link from 'next/link'
import { notFound } from 'next/navigation'
import { get } from '@/lib/db.ts'
import { evidenceOf, headerLines } from '@/lib/report.ts'
import { readyProviders } from '@/lib/providers.ts'
import type { Finding, Hunt } from '@/lib/types.ts'
import { REVIEW, SeverityTag, VerdictTag } from '@/components/ui.tsx'
import { Review } from './review.tsx'

export const metadata = { title: 'Finding' }
export default async function Page({ params }: PageProps<'/findings/[id]'>) {
  const id = Number((await params).id)
  const f = Number.isInteger(id) ? get<Finding>('SELECT * FROM findings WHERE id = ?', id) : undefined
  if (!f) notFound()
  const checking = get<Hunt>(`SELECT id FROM hunts WHERE finding_id = ? AND status IN ('queued', 'running', 'waiting')`, id)
  return (
    <>
      <div className="head"><h1 className="break">{f.title}</h1><a className="btn" href={`/api/findings/${f.id}/export`}>Download report</a></div>
      <section className="card">
        <dl className="kv" style={{ marginBottom: 16 }}>
          <dt>Severity</dt><dd><SeverityTag severity={f.severity} /> · CVSS {f.cvss.toFixed(1)}</dd>
          <dt>Weakness</dt><dd className="break">{f.weakness}</dd>
          <dt>Affected</dt><dd className="mono break">{f.endpoint}</dd>
          <dt>Hunt</dt><dd><Link href={`/hunts/${f.hunt_id}`}>#{f.hunt_id}</Link></dd>
          <dt>Second agent</dt><dd>{checking ? <Link href={`/hunts/${checking.id}`}>Checking now</Link> : f.verdict ? <Link href={`/hunts/${f.verdict_hunt_id}`}><VerdictTag verdict={f.verdict} /></Link> : 'Not checked'}</dd>
          <dt>Review</dt><dd>{REVIEW[f.status]}</dd>
        </dl>
        <Review finding={f} checking={Boolean(checking)} providers={readyProviders()} />
        <p className="hint" style={{ marginTop: 10 }}>Written by an AI model. Repeat the steps yourself before you confirm or submit it.</p>
      </section>
      {f.verdict_note && <section className="card"><p className="hint">These notes are not part of the downloaded report. If they correct something, edit the report first.</p><h2>What the second agent found</h2><p className="pre">{f.verdict_note}</p></section>}
      <section className="card prose">
        <section><h2>Description</h2><p className="pre">{f.description}</p></section>
        <section><h2>Impact</h2><p className="pre">{f.impact}</p></section>
        <section><h2>Steps to reproduce</h2><p className="pre">{f.reproduction}</p></section>
      </section>
      <section className="card">
        <h2>Evidence</h2>
        <p className="hint" style={{ marginBottom: 12 }}>Cookies and authorization headers are hidden. Bodies are not, so check them for personal data before you share the report.</p>
        {evidenceOf(f).map((r) => (
          <details key={r.id} open style={{ marginBottom: 16 }}>
            <summary className="mono break">#{r.id} {r.method} {r.url} → {r.status}</summary>
            <Link className="small muted" href={`/repeater?from=${r.id}`}>Open in Repeater</Link>
            <pre>{`${r.method} ${r.url}\n${headerLines(r.req_headers)}`}{r.req_body && `\n\n${r.req_body}`}</pre>
            <pre>{`${r.status}\n${headerLines(r.res_headers)}\n\n${(r.res_body ?? '').slice(0, 20000)}`}</pre>
          </details>))}
      </section>
    </>
  )
}
