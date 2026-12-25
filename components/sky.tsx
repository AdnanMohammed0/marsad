'use client'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import type { Endpoint, State } from '@/lib/map.ts'

export type Star = Pick<Endpoint, 'origin' | 'path' | 'methods' | 'state' | 'lastRequest'> & { finding: number | null }
const SHOWN = 160
const RANK: Record<State, number> = { finding: 0, tested: 1, visited: 2, seen: 3 }
const LABEL: Record<State, string> = { finding: 'Has a finding', tested: 'Tested', visited: 'Requested, not tested', seen: 'Linked, never requested' }

/** Shape and colour both carry the state. */
export function Glyph({ state, x = 0, y = 0 }: { state: State; x?: number; y?: number }) {
  if (state === 'finding') return <path className="glyph" transform={`translate(${x} ${y})`} d="M0-14 3.500-3.500 14 0 3.500 3.500 0 14-3.500 3.500-14 0-3.500-3.500Z" fill="var(--high)" />
  if (state === 'tested') return <circle className="glyph" cx={x} cy={y} r="5.500" fill="var(--ice)" />
  if (state === 'visited') return <circle className="glyph" cx={x} cy={y} r="4.500" fill="var(--bg)" stroke="var(--text)" strokeWidth="1.600" />
  return <circle className="glyph" cx={x} cy={y} r="2.600" fill="var(--muted)" />
}

const C = 400
const depth = (path: string) => Math.min(5, path.split('/').filter(Boolean).length)
const radius = (d: number) => 70 + d * 58
// Rounded, because the server and the browser differ in the last digits of sin and cos.
const round = (n: number) => Math.round(n * 10) / 10
const point = (angle: number, r: number) => ({ x: round(C + Math.cos(angle) * r), y: round(C + Math.sin(angle) * r) })
/** Moves a star a little off its ring, always the same way for the same address. */
const drift = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 27) - 13 }

function layout(stars: Star[]) {
  const list = [...stars].sort((a, b) => RANK[a.state] - RANK[b.state]).slice(0, SHOWN)
  const origins = [...new Set(list.map((s) => s.origin))].map((origin) => ({ origin, mine: list.filter((s) => s.origin === origin).sort((a, b) => (a.path < b.path ? -1 : 1)) })).sort((a, b) => b.mine.length - a.mine.length)
  const share = origins.reduce((n, o) => n + o.mine.length + 3, 0)
  let turn = -Math.PI / 2
  const nodes: (Star & { x: number; y: number })[] = []
  const edges: { x1: number; y1: number; x2: number; y2: number }[] = []
  const hosts: { origin: string; x: number; y: number; side: number }[] = []
  for (const { origin, mine } of origins) {
    const width = ((mine.length + 3) / share) * Math.PI * 2
    const mid = turn + width / 2
    const home = origins.length === 1 ? { x: C, y: C } : point(mid, 44)
    const placed = new Map<string, { x: number; y: number }>()
    mine.forEach((s, i) => {
      const d = depth(s.path)
      placed.set(s.path, d === 0 ? home : point(turn + ((i + 1) / (mine.length + 1)) * width, radius(d) + drift(origin + s.path)))
    })
    for (const s of mine) {
      const at = placed.get(s.path)!
      nodes.push({ ...s, ...at })
      // A line leads to the nearest known parent path, or to the host.
      const parts = s.path.split('/').filter(Boolean)
      let from = home
      for (let n = parts.length - 1; n > 0; n--) { const up = placed.get('/' + parts.slice(0, n).join('/')); if (up) { from = up; break } }
      if (parts.length) edges.push({ x1: from.x, y1: from.y, x2: at.x, y2: at.y })
    }
    const rim = origins.length === 1 ? { x: C, y: 792 } : point(mid, 382)
    hosts.push({ origin, ...rim, side: origins.length === 1 ? 0 : Math.cos(mid) })
    turn += width
  }
  return { nodes, edges, hosts }
}

export function Sky({ stars }: { stars: Star[] }) {
  const { nodes, edges, hosts } = useMemo(() => layout(stars), [stars])
  const [on, setOn] = useState<(typeof nodes)[number]>()
  const short = (o: string) => { const n = o.replace(/^https?:\/\//, ''); return n.length > 34 ? `${n.slice(0, 33)}…` : n }
  return (
    <figure className="sky" style={{ margin: 0 }}>
      <svg viewBox="0 0 800 800" role="group" aria-label={`Chart of ${stars.length} known endpoints. The Map page has the same data as a table.`}>
        {[1, 2, 3, 4, 5].map((d) => <circle key={d} className="ring" cx={C} cy={C} r={radius(d)} />)}
        <g stroke="var(--line)">{Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; const p = point(a, 366); const q = point(a, i % 6 ? 372 : 380); return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} /> })}</g>
        {edges.map((e, i) => <line key={i} className="edge" {...e} />)}
        {nodes.map((s) => {
          const label = `${s.methods.join('/')} ${s.path}: ${LABEL[s.state]}`.trim()
          const over = { onMouseEnter: () => setOn(s), onMouseLeave: () => setOn(undefined), onFocus: () => setOn(s), onBlur: () => setOn(undefined) }
          const mark = <><circle cx={s.x} cy={s.y} r="15" fill="transparent" /><Glyph state={s.state} x={s.x} y={s.y} /></>
          const href = s.finding ? `/findings/${s.finding}` : s.lastRequest ? `/repeater?from=${s.lastRequest}` : null
          return href ? <Link key={s.origin + s.path} className="star" href={href} tabIndex={s.finding ? 0 : -1} aria-label={label} {...over}>{mark}</Link> : <g key={s.origin + s.path} className="star" {...over}>{mark}</g>
        })}
        {hosts.map((h) => <text key={h.origin} x={Math.min(790, Math.max(10, h.x))} y={h.y} textAnchor={h.side > 0.3 ? 'end' : h.side < -0.3 ? 'start' : 'middle'} stroke="var(--bg)" strokeWidth="5" paintOrder="stroke">{short(h.origin)}<title>{h.origin}</title></text>)}
      </svg>
      {on && <div className="tip" style={{ left: `${Math.min(80, Math.max(20, on.x / 8))}%`, top: `${on.y / 8}%` }}><b className="mono">{on.methods.join('/')} {on.path}</b><div className="muted">{LABEL[on.state]}{on.finding ? '. Click to open it' : on.lastRequest ? '. Click to open in Repeater' : ''}</div></div>}
      <figcaption className="key muted small" style={{ marginTop: 14 }}>
        {(Object.keys(LABEL) as State[]).map((k) => <span key={k}><svg width="22" height="22" viewBox="-15 -15 30 30" style={{ width: 20 }} aria-hidden><Glyph state={k} /></svg>{LABEL[k]} <b className="num">{stars.filter((s) => s.state === k).length}</b></span>)}
        {stars.length > SHOWN && <span>Shows {SHOWN} of {stars.length}, the most important first.</span>}
      </figcaption>
    </figure>
  )
}
