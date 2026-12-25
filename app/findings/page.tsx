import { all } from '@/lib/db.ts'
import { Board, type Row } from './board.tsx'

export const metadata = { title: 'Findings' }
export default function Findings() {
  const rows = all<Row>(`SELECT f.id, f.title, f.severity, f.cvss, f.verdict, f.status, f.hunt_id, f.endpoint, f.weakness, f.created_at, p.name AS program FROM findings f JOIN programs p ON p.id = f.program_id ORDER BY f.cvss DESC, f.id DESC`)
  return (
    <>
      <h1>Findings</h1>
      {rows.length ? <Board rows={rows} /> : <section className="card empty"><p>Nothing recorded yet. Findings from hunts appear here for your review.</p></section>}
    </>
  )
}
