'use client'
import { useEffect, useState } from 'react'
import { Download, Image as Picture } from 'lucide-react'

type Item = { id: number; label: string; note?: string }

function save(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
}

/** Pictures for a report: each cited request drawn from the log, and what the agent's browser showed around that time. */
export function Images({ finding, requests, shots }: { finding: number; requests: Item[]; shots: Item[] }) {
  const [on, setOn] = useState(false)
  const [done, setDone] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  useEffect(() => {
    if (!on) return
    const made: string[] = []
    let stale = false
    void (async () => {
      for (const r of requests) {
        const res = await fetch(`/api/http/${r.id}/image`).catch(() => null)
        if (stale) return
        if (!res?.ok) { setError(res ? await res.text() : 'Marsad could not be reached'); return }
        const url = URL.createObjectURL(await res.blob())
        made.push(url)
        setDone((d) => ({ ...d, [r.id]: url }))
      }
    })()
    return () => { stale = true; made.forEach((u) => URL.revokeObjectURL(u)) }
  }, [on]) // eslint-disable-line
  const name = (i: number, r: Item) => `finding-${finding}-${String(i + 1).padStart(2, '0')}-request-${r.id}.png`
  const ready = requests.every((r) => done[r.id])
  return (
    <section>
      <div className="head" style={{ marginBottom: 10 }}><h2>Images for the report</h2>
        {on ? <button className="btn" disabled={!ready} onClick={() => requests.forEach((r, i) => setTimeout(() => save(done[r.id], name(i, r)), i * 300))}><Download />{ready ? 'Download all requests' : error ? 'Not complete' : 'Making images'}</button>
          : <button className="btn" onClick={() => setOn(true)}><Picture />Make images</button>}</div>
      <p className="hint" style={{ marginBottom: 12 }}>Request images are drawn from the recorded traffic, with tokens, cookies and saved passwords hidden. Look at each one before you share it, because names, emails and other data stay visible.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {on && <div className="shots">{requests.map((r, i) => <a key={r.id} href={done[r.id]} download={name(i, r)}>{done[r.id] ? <img src={done[r.id]} alt={r.label} /> : <span className="empty">Making</span>}<span className="muted small cut">{r.label}</span></a>)}</div>}
      {on && shots.length > 0 && <><h2 style={{ margin: '22px 0 6px' }}>Browser screenshots from around that time</h2><p className="hint" style={{ marginBottom: 12 }}>Nothing is hidden in these. Pick the ones that show the issue.</p>
        <div className="shots">{shots.map((s) => <a key={s.id} href={`/api/shots/${s.id}`} download={`finding-${finding}-page-${s.id}.jpg`}><img src={`/api/shots/${s.id}`} alt={s.label} loading="lazy" /><span className="muted small cut">{s.note} {s.label}</span></a>)}</div></>}
    </section>)
}
