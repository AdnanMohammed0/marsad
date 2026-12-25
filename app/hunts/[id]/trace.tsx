'use client'
import { useState } from 'react'
import type { HuntEvent } from '@/lib/types.ts'

type Mark = { h: number; color: string; label: string; flag?: string }

/** Height is how much the event matters, colour is what kind it is. The label says it in words. */
function read(e: HuntEvent): Mark | null {
  const d = JSON.parse(e.data)
  switch (e.type) {
    case 'request': return d.error ? { h: 26, color: 'var(--critical)', label: `Failed: ${d.method} ${d.url}` } : { h: ['GET', 'HEAD', 'OPTIONS'].includes(d.method) ? 18 : 30, color: 'var(--ice)', label: `${d.method} ${d.url}, ${d.status}` }
    case 'browser': return { h: 18, color: 'var(--ice)', label: `Browser: ${d.action} ${d.url}` }
    case 'blocked': return { h: 26, color: 'var(--critical)', label: `Blocked: ${d.method} ${d.url}` }
    case 'finding': return { h: 44, color: `var(--${d.severity})`, label: `Finding: ${d.title}`, flag: `var(--${d.severity})` }
    case 'approval': case 'question': return { h: 36, color: 'var(--high)', label: e.type === 'question' ? 'The agent asked you' : `Waited for approval: ${d.label}` }
    case 'steer': case 'continued': case 'mode': return { h: 36, color: 'var(--text)', label: e.type === 'mode' ? 'You switched Turbo' : e.type === 'continued' ? (d.auto ? `Round ${d.round}` : 'You continued the hunt') : 'Your message' }
    case 'message': case 'summary': case 'verdict': return { h: 10, color: 'var(--muted)', label: e.type === 'message' ? 'Message from the agent' : e.type === 'verdict' ? 'Verdict' : 'Summary' }
    case 'reasoning': case 'tool': case 'mcp': case 'skill': case 'memory': case 'coverage': case 'session': case 'change': case 'helpers': case 'helpers_done': return { h: 10, color: 'var(--muted)', label: e.type === 'tool' ? `Used ${d.tool}` : e.type.replace('_', ' ') }
    default: return null
  }
}

/** The whole hunt on one line, in the order things happened. */
export function Trace({ events, onJump }: { events: HuntEvent[]; onJump: (id: number) => void }) {
  const [at, setAt] = useState<number>()
  const marks = events.flatMap((e) => { const m = read(e); return m ? [{ ...m, id: e.id }] : [] })
  if (marks.length < 3) return null
  const spot = (e: React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(); return Math.min(marks.length - 1, Math.max(0, Math.floor(((e.clientX - b.left) / b.width) * marks.length))) }
  const on = at === undefined ? undefined : marks[at]
  const left = (i: number) => ((i + 0.5) / marks.length) * 100
  return (
    <div className="trace">
      <svg viewBox={`0 0 ${marks.length} 46`} preserveAspectRatio="none" role="img" aria-label={`Course of the hunt in ${marks.length} events. The activity list below has the same data.`} onMouseMove={(e) => setAt(spot(e))} onMouseLeave={() => setAt(undefined)} onClick={(e) => onJump(marks[spot(e)].id)}>
        <rect width={marks.length} height="46" fill="transparent" />
        {marks.map((m, i) => <rect key={m.id} x={i + 0.15} y={46 - m.h} width="0.7" height={m.h} fill={m.color} opacity={at === undefined || at === i ? 1 : 0.45} />)}
      </svg>
      {marks.map((m, i) => m.flag && <span key={m.id} className="flag" style={{ left: `${left(i)}%`, '--c': m.flag } as React.CSSProperties}><svg width="14" height="14" viewBox="-14 -14 28 28" style={{ width: 14, height: 14, border: 0 }} aria-hidden><path d="M0-14 3.500-3.500 14 0 3.500 3.500 0 14-3.500 3.500-14 0-3.500-3.500Z" fill="currentColor" /></svg></span>)}
      {on && <div className="tip" style={{ left: `${Math.min(84, Math.max(16, left(at!)))}%` }}>{on.label}</div>}
    </div>
  )
}
