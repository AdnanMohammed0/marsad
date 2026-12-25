import Link from 'next/link'
import { all } from '@/lib/db.ts'
import type { NewHunt } from '@/lib/engine.ts'
import type { Program, Schedule } from '@/lib/types.ts'
import { ScheduleActions, LocalTime } from './actions.tsx'

export const metadata = { title: 'Schedules' }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export default function Schedules() {
  const rows = all<Schedule>('SELECT * FROM schedules ORDER BY enabled DESC, next_run')
  const programs = all<Program>('SELECT id, name FROM programs')
  return (
    <>
      <div className="head"><div><h1>Schedules</h1><p className="muted">Hunts start at these times only while Marsad is open. Requests that can change data still wait for your approval.</p></div><Link className="btn" href="/hunts/new?schedule=1">Add a schedule</Link></div>
      <section className="card">
        {!rows.length ? <div className="empty"><p>No schedules yet.</p></div> : (
          <div className="scroll"><table><thead><tr><th>Name</th><th>Target</th><th>Repeats</th><th>Next start</th><th>Last hunt</th><th></th></tr></thead>
            <tbody>{rows.map((s) => {
              const h = JSON.parse(s.hunt) as NewHunt
              return (
                <tr key={s.id}>
                  <td className="break">{s.name}</td>
                  <td className="break">{h.target}<div className="muted small">{programs.find((p) => p.id === h.program_id)?.name ?? 'Program deleted'}</div></td>
                  <td className="num">{s.weekday === null ? 'Every day' : `Every ${DAYS[s.weekday]}`}, {s.time}</td>
                  <td className="num">{s.enabled ? <LocalTime at={s.next_run} /> : <span className="muted">Off</span>}</td>
                  <td>{s.last_hunt_id ? <Link href={`/hunts/${s.last_hunt_id}`}>#{s.last_hunt_id}</Link> : <span className="muted">None</span>}{s.last_note && <div className="muted small break">{s.last_note}</div>}</td>
                  <td><ScheduleActions id={s.id} name={s.name} enabled={Boolean(s.enabled)} /></td>
                </tr>
              )
            })}</tbody></table></div>)}
      </section>
    </>
  )
}
