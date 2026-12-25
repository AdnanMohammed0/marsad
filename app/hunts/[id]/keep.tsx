'use client'
import { useState } from 'react'
import { Infinity as Loop } from 'lucide-react'
import type { Hunt } from '@/lib/types.ts'

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Shown on a lead hunt: turns on new rounds, or says what they are waiting for. */
export function KeepGoing({ hunt, active, busy, change }: { hunt: Hunt; active: boolean; busy: boolean; change: (path: string, body: unknown) => Promise<boolean> }) {
  const [open, setOpen] = useState(false)
  if (hunt.keep_until) return (
    <section className="card" role="status">
      <div className="actions" style={{ justifyContent: 'space-between' }}>
        <div><b>Keeps going until <span suppressHydrationWarning>{when(hunt.keep_until)}</span></b>
          <div className="muted small" suppressHydrationWarning>{active ? `Round ${hunt.keep_round || 1} is running${hunt.keep_note ? `: ${hunt.keep_note}` : ''}.` : hunt.keep_next ? `${hunt.keep_note ? `${hunt.keep_note}. ` : ''}The next round starts ${when(hunt.keep_next)}.` : 'The next round is about to start.'}{hunt.keep_per_day ? ` At most ${hunt.keep_per_day} rounds a day.` : ''}</div></div>
        <button className="btn" disabled={busy} onClick={() => change('keep', { off: true })}>Turn off</button>
      </div>
      {active && hunt.approval_mode !== 'turbo' && <p className="hint" style={{ marginTop: 10 }}>Turbo is off, so a round stops and waits when a request needs your approval.</p>}
    </section>)
  return (
    <section className="card">
      <div className="actions" style={{ justifyContent: 'space-between' }}>
        <div><b>Keep going</b><div className="muted small">{hunt.keep_note ? `Ended: ${hunt.keep_note}.` : 'Starts new rounds by itself for hours or days. Each one works on the biggest gap in the coverage table.'}</div></div>
        <button className="btn" aria-expanded={open} onClick={() => setOpen(!open)}><Loop />{open ? 'Cancel' : 'Set up'}</button>
      </div>
      {open && <form style={{ marginTop: 14, display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); void change('keep', Object.fromEntries(new FormData(e.currentTarget))).then((ok) => { if (ok) setOpen(false) }) }}>
        <div className="row">
          <label className="field"><span>For</span><select name="hours" defaultValue="72"><option value="6">6 hours</option><option value="24">1 day</option><option value="72">3 days</option><option value="168">1 week</option><option value="336">2 weeks</option></select></label>
          <label className="field"><span>Rounds a day, at most</span><select name="per_day" defaultValue="0"><option value="0">No limit</option><option value="4">4</option><option value="8">8</option><option value="12">12</option><option value="24">24</option></select></label>
        </div>
        <p className="hint">Each round gets the limits of this hunt again and uses your AI plan. Rounds follow each other directly. After six in a row that cover nothing new, they start once an hour. Stop ends it at once. The app and the computer have to stay on; after a restart it goes on when you open Marsad.</p>
        <div className="actions"><button className="btn primary" disabled={busy}>Keep going</button></div>
      </form>}
    </section>)
}
