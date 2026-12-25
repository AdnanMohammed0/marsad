import Link from 'next/link'
import { CircleCheck, CircleDashed, CircleDot, ShieldAlert } from 'lucide-react'
import { all } from '@/lib/db.ts'
import { buildMap, type Endpoint, type State } from '@/lib/map.ts'
import type { Memory, Program } from '@/lib/types.ts'
import { Forget, PickProgram } from './controls.tsx'

export const metadata = { title: 'Map' }
const STATE: Record<State, { label: string; icon: typeof CircleDot; color: string }> = {
  finding: { label: 'Has a finding', icon: ShieldAlert, color: 'var(--high)' },
  tested: { label: 'Tested', icon: CircleCheck, color: 'var(--green-hi)' },
  visited: { label: 'Requested, not tested', icon: CircleDot, color: 'var(--info)' },
  seen: { label: 'Linked, never requested', icon: CircleDashed, color: 'var(--muted)' },
}
const KIND = { fact: 'Fact', tested: 'Tested', lead: 'To try' }
const ROW = 30
const DRAWN = 40

function Graph({ list }: { list: Endpoint[] }) {
  const origins = [...new Set(list.map((e) => e.origin))]
  const y = (i: number) => 20 + i * ROW
  return (
    <div className="scroll"><svg className="map" viewBox={`0 0 1000 ${list.length * ROW + 12}`} role="img" aria-label="Hosts and their endpoints. The table below has the same data.">
      {origins.map((o) => {
        const mine = list.flatMap((e, i) => (e.origin === o ? [i] : []))
        const mid = (y(mine[0]) + y(mine.at(-1)!)) / 2
        const name = o.replace(/^https?:\/\//, '')
        return (
          <g key={o}>
            {mine.map((i) => <path key={i} d={`M330 ${mid} C 400 ${mid}, 390 ${y(i)}, 452 ${y(i)}`} fill="none" stroke="var(--line)" strokeWidth="1.5" />)}
            <rect x="8" y={mid - 14} width="322" height="28" rx="6" fill="var(--raised)" stroke="var(--line)" /><text x="20" y={mid + 4.5}>{name.length > 40 ? `${name.slice(0, 39)}…` : name}<title>{o}</title></text>
          </g>
        )
      })}
      {list.map((e, i) => {
        const s = STATE[e.state]
        const label = `${e.methods.join('/')} ${e.path}`.trim()
        const node = <g><s.icon x={454} y={y(i) - 8} width={16} height={16} color={s.color} /><text x="480" y={y(i) + 4.5}>{label.length > 64 ? `${label.slice(0, 63)}…` : label}</text><title>{`${label}: ${s.label}`}</title></g>
        return e.findings[0] ? <a key={i} href={`/findings/${e.findings[0].id}`}>{node}</a> : <g key={i}>{node}</g>
      })}
    </svg></div>
  )
}

export default async function MapPage({ searchParams }: PageProps<'/map'>) {
  const programs = all<Program>('SELECT * FROM programs ORDER BY name')
  const wanted = Number((await searchParams).program)
  const latest = all<{ program_id: number }>('SELECT program_id FROM hunts ORDER BY id DESC LIMIT 1')[0]?.program_id
  const p = programs.find((x) => x.id === wanted) ?? programs.find((x) => x.id === latest) ?? programs[0]
  if (!p) return <><h1>Map</h1><section className="card empty"><p>Add a program and run a hunt to see its map.</p><Link className="btn" href="/programs/new">Add a program</Link></section></>
  const list = buildMap(p.id)
  const notes = all<Memory>('SELECT * FROM memories WHERE program_id = ? ORDER BY created_at DESC, id DESC', p.id)
  return (
    <>
      <div className="head"><div><h1>Map</h1><p className="muted">What the hunts of this program reached, and what nobody has tested yet.</p></div><PickProgram id={p.id} programs={programs.map(({ id, name }) => ({ id, name }))} /></div>
      <div className="stats">{(Object.keys(STATE) as State[]).map((k) => { const s = STATE[k]; return <div className="stat" key={k}><span className="muted tagged"><s.icon size={15} color={s.color} />{s.label}</span><b>{list.filter((e) => e.state === k).length}</b></div> })}</div>
      {!list.length ? <section className="card empty"><p>No in-scope page has been requested yet.</p></section> : <>
        <section className="card"><h2>Endpoints</h2><Graph list={list.slice(0, DRAWN)} />{list.length > DRAWN && <p className="hint">The first {DRAWN} of {list.length} are drawn. The table has all of them.</p>}</section>
        <section className="card"><details><summary>Show as a table</summary><div className="scroll"><table><thead><tr><th>Endpoint</th><th>State</th><th>Parameters</th><th>Answers</th><th></th></tr></thead>
          <tbody>{list.map((e) => { const s = STATE[e.state]; return (
            <tr key={e.origin + e.path}><td className="mono break">{e.methods.join('/')} {e.origin}{e.path}{e.notes.map((n, i) => <div key={i} className="muted small">{n}</div>)}</td>
              <td><span className="tagged"><s.icon size={15} color={s.color} />{s.label}</span>{e.findings.map((f) => <div key={f.id} className="small"><Link href={`/findings/${f.id}`}>#{f.id} {f.title}</Link></div>)}</td>
              <td className="mono break">{e.params.join(', ')}</td><td className="num">{e.statuses.join(', ')}</td>
              <td>{e.lastRequest && <Link className="small" href={`/repeater?from=${e.lastRequest}`}>Repeater</Link>}</td></tr>) })}</tbody></table></div></details></section>
      </>}
      <section className="card"><h2>Memory</h2><p className="hint">Notes agents left for later hunts of this program. They can be wrong. Delete any that are.</p>
        {!notes.length ? <p className="muted" style={{ marginTop: 10 }}>No notes yet.</p> : <div className="scroll"><table><thead><tr><th>Kind</th><th>Note</th><th>Hunt</th><th></th></tr></thead>
          <tbody>{notes.map((n) => <tr key={n.id}><td>{KIND[n.kind]}</td><td className="break"><b>{n.subject}</b><div>{n.text}</div></td><td><Link href={`/hunts/${n.hunt_id}`}>#{n.hunt_id}</Link></td><td><Forget id={n.id} /></td></tr>)}</tbody></table></div>}
      </section>
    </>
  )
}
