import Link from 'next/link'
import { CircleCheck, CircleDashed, CircleDot, ShieldAlert } from 'lucide-react'
import { all } from '@/lib/db.ts'
import { CHECK_IDS, CHECKS, coverageTable } from '@/lib/coverage.ts'
import { buildMap, type Endpoint, type State } from '@/lib/map.ts'
import type { Memory, Program } from '@/lib/types.ts'
import { starsOf } from '@/lib/stars.ts'
import { PickProgram } from '@/components/pick-program.tsx'
import { Sky } from '@/components/sky.tsx'
import { Forget } from './controls.tsx'

export const metadata = { title: 'Map' }
const STATE: Record<State, { label: string; icon: typeof CircleDot; color: string }> = {
  finding: { label: 'Has a finding', icon: ShieldAlert, color: 'var(--high)' },
  tested: { label: 'Tested', icon: CircleCheck, color: 'var(--ice)' },
  visited: { label: 'Requested, not tested', icon: CircleDot, color: 'var(--info)' },
  seen: { label: 'Linked, never requested', icon: CircleDashed, color: 'var(--muted)' },
}
const KIND = { fact: 'Fact', tested: 'Tested', lead: 'To try' }
export default async function MapPage({ searchParams }: PageProps<'/map'>) {
  const programs = all<Program>('SELECT * FROM programs ORDER BY name')
  const wanted = Number((await searchParams).program)
  const latest = all<{ program_id: number }>('SELECT program_id FROM hunts ORDER BY id DESC LIMIT 1')[0]?.program_id
  const p = programs.find((x) => x.id === wanted) ?? programs.find((x) => x.id === latest) ?? programs[0]
  if (!p) return <><h1>Map</h1><section className="card empty"><p>Add a program and run a hunt to see its map.</p><Link className="btn" href="/programs/new">Add a program</Link></section></>
  const list = buildMap(p.id)
  const notes = all<Memory>('SELECT * FROM memories WHERE program_id = ? ORDER BY created_at DESC, id DESC', p.id)
  const table = coverageTable(p.id).sort((a, b) => b.endpoints - a.endpoints)
  const coverage = table.length > 0 && (
    <section><h2>Coverage</h2><p className="hint" style={{ marginBottom: 12 }}>Endpoints with a result, out of those the check applies to. Hunts that keep going work on the biggest gaps. Tests from before this table existed are only in the notes.</p>
      <div className="scroll"><table><thead><tr><th>Host</th><th>Endpoints</th>{CHECK_IDS.map((c) => <th key={c}>{CHECKS[c].label}</th>)}</tr></thead>
        <tbody>{table.map((r) => <tr key={r.origin}><td className="mono break">{r.origin.replace(/^https:\/\//, '')}</td><td className="num">{r.endpoints || <span className="muted">Not visited</span>}</td>
          {CHECK_IDS.map((c) => { const x = r.cells[c]; return <td key={c} className="num">{x.total ? <><b>{x.done}</b> <span className="muted">of {x.total}</span></> : <span className="muted">–</span>}</td> })}</tr>)}</tbody></table></div>
    </section>)
  const memory = (
    <section><h2>Memory</h2><p className="hint">Notes agents left for later hunts of this program. They can be wrong. Delete any that are.</p>
      {!notes.length ? <p className="muted" style={{ marginTop: 10 }}>No notes yet.</p> : <div className="scroll"><table><thead><tr><th>Kind</th><th>Note</th><th>Hunt</th><th></th></tr></thead>
        <tbody>{notes.map((n) => <tr key={n.id}><td>{KIND[n.kind]}</td><td className="break"><b>{n.subject}</b><div>{n.text}</div></td><td><Link href={`/hunts/${n.hunt_id}`}>#{n.hunt_id}</Link></td><td><Forget id={n.id} /></td></tr>)}</tbody></table></div>}
    </section>)
  return (
    <>
      <div className="head"><div><h1>Map</h1><p className="muted">What the hunts of this program reached, and what nobody has tested yet.</p></div><PickProgram base="/map" id={p.id} programs={programs.map(({ id, name }) => ({ id, name }))} /></div>
      <div className="stats">{(Object.keys(STATE) as State[]).map((k) => { const s = STATE[k]; return <div className="stat" key={k}><span className="muted tagged"><s.icon size={15} color={s.color} />{s.label}</span><b>{list.filter((e) => e.state === k).length}</b></div> })}</div>
      {!list.length ? <><section className="card empty"><p>No in-scope page has been requested yet.</p></section>{coverage}{memory}</> : <>
        <div className="home"><Sky stars={starsOf(list)} />{memory}</div>
        {coverage}
        <section><h2 style={{ marginBottom: 12 }}>Endpoints</h2><div className="scroll"><table><thead><tr><th>Endpoint</th><th>State</th><th>Parameters</th><th>Answers</th><th></th></tr></thead>
          <tbody>{list.map((e) => { const s = STATE[e.state]; return (
            <tr key={e.origin + e.path}><td className="mono break">{e.methods.join('/')} {e.origin}{e.path}{e.notes.map((n, i) => <div key={i} className="muted small">{n}</div>)}</td>
              <td><span className="tagged"><s.icon size={15} color={s.color} />{s.label}</span>{e.findings.map((f) => <div key={f.id} className="small"><Link href={`/findings/${f.id}`}>#{f.id} {f.title}</Link></div>)}</td>
              <td className="mono break">{e.params.join(', ')}</td><td className="num">{e.statuses.join(', ')}</td>
              <td>{e.lastRequest && <Link className="small" href={`/repeater?from=${e.lastRequest}`}>Repeater</Link>}</td></tr>) })}</tbody></table></div></section>
      </>}
    </>
  )
}
